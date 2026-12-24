// What happens when someone talks to the bot.

import * as phrases from "./phrases.mjs"

// The whole message has to be a yes, and start with one. “Yes, but change the title” isn't, and “that's ok, thanks” may be
// a no: they go to the AI, which proposes again. Nobody needs a hundred letters for a yes, and in a long message the search
// for one could take minutes.
const THANKS = "thanks|thank you|please|so much|a lot"
const only = (words, besides) => {
  const pattern = new RegExp(`^(${words})( *(${words}|${besides}))*$`, "iu")
  return (text) => text.length < 100 && pattern.test(text)
}
const saysYes = only("y|yes+|yep|yeah?|yup|ok+(ay)?|sure( thing)?|al(l )?right|fine by me|of course|certainly|definitely|absolutely|agreed|" +
  "perfect|great|exactly|correct|confirm(ed)?|approved|(please )?go (ahead|for it)|(please )?do( (it|that))?|lgtm|ship it|" +
  "((it|that) )?(looks|sounds) (good|great|fine)( to me)?|that['’]?s (great|perfect)|that works|(that )?works for me|" +
  "(open|create|write|add) (it|the (card|page))( down)?|[👍👌]\\p{Emoji_Modifier}?|✅", `${THANKS}|then|now|and (?=\\S)`)
const saysNo = only("n|no+|nope|nah|never ?mind|not now|(please )?(cancel|stop)( it)?|(please )?(forget|drop|leave|skip) it|" +
  "(please )?(don['’]?t|do not)( do (it|that))?|👎\\p{Emoji_Modifier}?|❌", THANKS)

// “@Flint, yes.”, “yes :)” and a yes copied with its quotes are a yes. A “?”, a “…”, a “:(” or a 🤔 change it, so they stay.
const bare = (text) =>
  text.normalize().replace(/[:;]-?\)|(?<!\.)\.(?!\.)|[\s,:;!«»"“”\u{200b}\u{fe0f}]|[😊🙂🙏🎉]\p{Emoji_Modifier}?/gu, " ").trim()

const LIFETIME = 15 * 60_000

export function createBridge({ campfire, brain, hands, addresses, log = () => {}, now = Date.now }) {
  const proposals = new Map() // By room, the last one shown there
  const questions = new Map() // By room, the last thing the bot asked there, a proposal or not
  const untold = new Map() // By room, what became of a write while Campfire was down
  const queues = new Map()

  // One request at a time in each room, in the order people asked. The eyes tell the room that a request arrived, even
  // when it has to wait its turn, and go away if it turns out not to be one.
  function receive(event) {
    const { id } = event.room
    const eyes = event.isCalled ? open(event) : undefined
    const turn = (queues.get(id) ?? Promise.resolve()).then(async () => {
      if (event.isCalled || await isAnswer(event)) return handle(event, eyes ?? open(event))
    }).finally(() => {
      if (queues.get(id) === turn) queues.delete(id)
    })
    queues.set(id, turn)
    return turn
  }

  // Right under a question of the bot nobody has to call it. But when someone else talked while it was thinking, a
  // “perfect” may be for them.
  async function isAnswer({ room, follows }) {
    const { shown, to, expires } = questions.get(room.id) ?? {}
    return expires > now() && follows === shown && !await isCrowded(to, shown)
  }

  // Whether anyone but who asked wrote after the request, and before the answer if it's there already. The bot counts
  // too: what it told someone else in the meantime may be what the next message is about.
  const isCrowded = ({ room, user, message }, answer = Infinity) => campfire.messages(room.id, message.id)
    .then((later) => later.some(({ id, creator }) => id < answer && creator.id !== user.id), () => true)

  const open = ({ room, message }) => tryTo(room, () => campfire.boost(room.id, message.id, "👀"))
  const close = ({ room, message }, eyes) => tryTo(room, () => eyes && campfire.unboost(room.id, message.id, eyes))
  const tryTo = (room, work) => Promise.try(work).catch(({ message }) => { log({ what: "no boost", room: room.id, error: message }) })

  async function handle(event, eyes) {
    const { user, room } = event
    const started = now()
    const { html, proposed, people, asks, ...outcome } = await respond(event).catch(({ message, tooMuch }) => (
      { what: "failed", error: message, html: tooMuch ? phrases.tooMuch : phrases.failed }
    ))
    log({ ...outcome, room: room.id, user: user.id, ms: now() - started })
    if (!html) return close(event, await eyes)

    // Whoever never hears that something is written asks again, and gets it twice. So the next answer says it first.
    const said = (untold.get(room.id) ?? "") + html
    try {
      const shown = await campfire.post(room.id, said), expires = now() + LIFETIME
      untold.delete(room.id)
      if (proposed) proposals.set(room.id, { proposal: proposed, people, shown, expires })
      if (proposed || asks) questions.set(room.id, { shown, to: event, expires })
    } catch ({ message }) {
      if (outcome.what.endsWith("written")) untold.set(room.id, said)
      log({ what: "silent", room: room.id, user: user.id, error: message })
    }
  }

  async function respond({ user, room, message, isSure, isCalled }) {
    const last = proposals.get(room.id) ?? {}
    const { proposal, people, shown, expires } = last
    const isWaiting = expires > now()

    // A yes sent while the proposal was still on its way is about something else, and so is one in a reply to another
    // message. Messages are numbered in order.
    const decision = isWaiting && (message.quotes ?? shown) === shown ? bare(message.said) : ""
    const isYes = message.id > shown && saysYes(decision)
    const isNo = saysNo(decision)

    // An “exactly” from someone who hasn't talked with the bot about this may be for a colleague, who spoke before it did.
    if ((isYes || isNo) && !isCalled && !people.includes(user.id)) {
      return { what: "not sure", asks: true, html: phrases.isThatForMe(isYes ? "yes" : "no") }
    }

    if (isYes || isNo) proposals.delete(room.id)
    if (isYes) return write(proposal)
    if (isNo) return { what: "dropped", html: phrases.dropped }

    // A proposal waits only for the next thing someone in the room tells the bot. So a yes, whoever says it, can only
    // mean the last thing the room was shown, never what somebody has corrected since, and saying it twice writes once.
    last.expires = 0
    const messages = await campfire.messages(room.id)
    const request = message.plain.normalize().trim()
    const thought = await brain({ room: room.name, messages, proposal: isWaiting ? proposal : undefined, asker: user.name, request, isSure })
    const { reply, cost, turns } = thought

    if (!thought.is_for_you) {
      last.expires = expires
      return { what: "not for it", cost, turns }
    }
    if (!thought.proposal) {
      return { what: "answered", cost, turns, asks: reply.includes("?"), html: phrases.answer(reply, thought.links.filter(isInTheApps)) }
    }

    // A corrected proposal still comes from the first request, and so does one that lapsed and comes back.
    const checked = await hands.check(thought.proposal)
    const isSame = proposal && thought.proposal.is_revision
    const source = isSame ? proposal.source : { url: campfire.url(message.path), label: phrases.source(user.name) }
    const html = phrases.question(reply, checked, await isCrowded({ room, user, message }))
    return { what: "proposed", kind: checked.kind, cost, turns, html, proposed: { ...checked, source }, people: [ user.id, ...(isSame ? people : []) ] }
  }

  // When a write fails there is no telling, from here, whether it left something behind. So it isn't tried again
  // unless someone asks.
  async function write(proposal) {
    const { kind } = proposal

    try {
      const written = await hands.write(proposal)
      return { what: "written", kind, url: written.url, html: phrases.written(written) }
    } catch (error) {
      return { what: "not written", kind, error: error.message, html: phrases.notWritten(error) }
    }
  }

  // The AI links what it read. An address anywhere else can only come from something it was told on the way.
  const isInTheApps = ({ url }) => URL.canParse(url) && addresses.includes(new URL(url).origin)

  return { receive }
}
