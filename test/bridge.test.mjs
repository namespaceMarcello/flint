import { test } from "node:test"
import assert from "node:assert/strict"
import { createBridge } from "../bot/bridge.mjs"

const ANNA = { id: 1, name: "Anna" }, BRUNO = { id: 2, name: "Bruno" }
const CARD = { kind: "create_card", board_id: "b1", title: "Title", body: "Text" }
const PAGE = { title: "Refunds", url: "http://localhost:4303/4/book/11/page" }
const said = (reply, links = []) => ({ is_for_you: true, reply, links, proposal: null })
const proposed = (proposal = CARD, reply = "") => ({ is_for_you: true, reply, links: [], proposal })
const NOT_FOR_IT = { is_for_you: false, reply: "", links: [], proposal: null }
const revised = (proposal) => proposed({ ...proposal, is_revision: true })

// A bridge with everything around it made up: what the AI answers, in order, and what the room and the apps saw.
function bridge({ answers = [], write = async () => ({ title: "Title", url: "http://f.test/1" }), post = () => {}, boost = () => {}, later = () => [] } = {}) {
  const seen = { posts: [], boosts: [], closed: [], questions: [], written: [], log: [], now: 0 }
  let id = 100

  const { receive } = createBridge({
    addresses: [ "http://localhost:4303" ],
    now: () => seen.now,
    log: (entry) => seen.log.push(entry),
    campfire: {
      messages: async (room, after) => after ? later(after) : [ { room } ],
      post: async (room, html) => { await post(html); seen.posts.push(html); return ++id },
      boost: async (...boosted) => { await boost(); return seen.boosts.push(boosted) },
      unboost: async (...closed) => { await boost(); seen.closed.push(closed) },
      url: (path) => "http://c.test" + path
    },
    brain: async (question) => {
      seen.questions.push(question)
      const answer = await answers.shift()
      if (answer instanceof Error) throw answer
      return answer
    },
    hands: {
      check: async (proposal) => {
        if (proposal.board_id === "b9") throw new Error("404")
        return { ...proposal, board: "Website <1>" }
      },
      write: async (proposal) => { seen.written.push(proposal); return write(proposal) }
    }
  })

  const say = (said, user = ANNA, room = 7, { quotes, ...how } = {}) => receive({
    user, room: { id: room, name: "Room" }, message: { id: ++id, plain: said, said, quotes, path: `/rooms/${room}/@${id}` },
    isSure: true, isCalled: true, ...how
  })

  return { ...seen, seen, say }
}

test("a question gets an answer with its links, and the room sees it arrived", async () => {
  const { say, posts, boosts, questions, written } = bridge({ answers: [ said("Within <14> days.", [ PAGE ]) ] })
  await say(" how long for a refund? ")

  assert.deepEqual(posts, [ '<p>Within &lt;14&gt; days.</p><p><a href="http://localhost:4303/4/book/11/page">Refunds</a></p>' ])
  assert.deepEqual(boosts, [ [ 7, 101, "👀" ] ])
  assert.deepEqual(questions, [ { room: "Room", messages: [ { room: 7 } ], proposal: undefined, asker: "Anna", request: "how long for a refund?", isSure: true } ])
  assert.deepEqual(written, [])
})

test("links go only to the three apps", async () => {
  const elsewhere = [ "http://evil.test/?secret", "http://localhost:4303.evil.test/", "http://localhost:43030/", "here" ]
  const { say, posts } = bridge({ answers: [ said("Here.", elsewhere.map((url) => ({ title: "Refunds", url }))) ] })
  await say("where does it say so?")
  assert.deepEqual(posts, [ "<p>Here.</p>" ])
})

test("a card is shown first, and a yes writes exactly what was shown", async () => {
  const { say, posts, questions, written } = bridge({ answers: [ proposed(CARD, "The date is missing.") ] })

  await say("open a card from this discussion")
  assert.deepEqual(written, [])
  assert.match(posts[0], /^<p>The date is missing\.<\/p><p>Open this card on the <strong>Website &lt;1&gt;<\/strong> board\?<\/p><blockquote><p><strong>Title<\/strong><\/p><p>Text<\/p><\/blockquote><p>Reply “yes” and I'll do it/)

  await say("Yes!")
  assert.deepEqual(written, [ { ...CARD, board: "Website <1>",
    source: { url: "http://c.test/rooms/7/@101", label: "From a discussion in Campfire, requested by Anna" } } ])
  assert.equal(posts[1], '<p>Done: <a href="http://f.test/1">Title</a></p>')
  assert.equal(questions.length, 1)
})

test("what goes on a page is shown the same way", async () => {
  const page = { kind: "append_to_page", book_id: 4, page_id: 11, body: "**Today**", book: "Ways & means", page: "Refunds", url: PAGE.url }
  const { say, posts } = bridge({ answers: [ proposed(page), proposed({ ...page, kind: "create_page", title: "One < two" }) ] })
  await say("write it in the handbook")
  await say("on a new page")

  assert.match(posts[0], /^<p>Add this at the end of <strong><a href="http:\/\/localhost:4303\/4\/book\/11\/page">Refunds<\/a><\/strong>, in the book <strong>Ways &amp; means<\/strong>\?<\/p><blockquote><p><strong>Today<\/strong><\/p><\/blockquote>/)
  assert.match(posts[1], /^<p>Add this page to the book <strong>Ways &amp; means<\/strong>\?<\/p><blockquote><p><strong>One &lt; two<\/strong><\/p>/)
})

test("something written without a known address is still said to be written", async () => {
  const { say, posts } = bridge({ answers: [ proposed() ], write: async () => ({ title: "One < two", url: undefined }) })
  await say("open a card")
  await say("yes")
  assert.equal(posts[1], "<p>Done: One &lt; two</p>")
})

test("what counts as a yes, and what goes back to the AI", async () => {
  for (const yes of [ "yes", "y", "YES", "Yes!", "yep", "yeah", "yup", "ok", "okay.", "Yes, thanks", "ok go ahead", "confirm", "perfect, do it!",
    "sure", "Confirmed", "agreed", "looks good", "yes, open it", "write it please", "ok thank you so much", "👍", "👍🏽",
    ", yes", ": ok", "“yes”", "“ yes ”", "yesss!!", "yes, do", "ok then", "yes, please", "do it", "go for it", "of course", "sounds good", "okk", "yes :)", "yes 😊",
    "ok 🙏🏻", "👍\u{fe0f}", "👌🏻", "yes please", "ok, thanks", "absolutely", "go ahead", "certainly", "great", "exactly", "correct", "lgtm", "please do", "✅",
    "yea", "sure thing", "alright", "fine by me", "definitely", "approved", "please go ahead", "do that", "ship it", "looks good to me", "that sounds great", "that's perfect",
    "that works", "yes, that works for me", "yes, write it down", "yes, open the card", "yes, go ahead and open it" ]) {
    const { say, written } = bridge({ answers: [ proposed() ] })
    await say("open a card")
    await say(yes)
    assert.equal(written.length, 1, yes)
  }

  for (const other of [ "yes but change the title", "thanks", "sure?", "ok?", "that's not ok", "of course not", "open it in App", "then", "please", "",
    "ok but…", "yes though", "meh", "right…", "no ok", "yes no", "ok, see you later", "yes, tomorrow", "go on without me", "now", "ok :(", "ok ):", "yes 🤔", "ok 👎", "ok\n\nactually no", "he said yes", "thanks, looks good", "do it yourself", "ok Bruno",
    "yes…", "sure...", "ok..", "definitely not", "fine, but not now", "that's ok, thanks", "that's fine, thanks", "all good, thanks", "fine", "yes and", "ok, and", "works", "add this", "do it later", "open the card on Shop", "cool" ]) {
    const { say, written, questions } = bridge({ answers: [ proposed(), said("…") ] })
    await say("open a card")
    await say(other)
    assert.deepEqual([ written.length, questions.length, questions[1]?.proposal.title ], [ 0, 2, "Title" ], other)
  }
})

test("what counts as a no, and only when something waits", async () => {
  for (const no of [ "no", "No!", "cancel", "never mind", "forget it, thanks", "drop it", ", no", "“no”", "nooo", "no :)", "no thanks", "nope", "nah", "n", "don't", "👎🏻",
    "please don't", "don't do it", "do not", "not now", "cancel it", "stop", "skip it", "leave it" ]) {
    const { say, posts } = bridge({ answers: [ proposed() ] })
    await say("open a card")
    await say(no)
    assert.match(posts[1], /won't write anything/, no)
  }

  const { say, posts } = bridge({ answers: [ said("Returns too?"), said("Then it's three.") ] })
  await say("how many cards are there?")
  await say("no")
  assert.equal(posts[1], "<p>Then it's three.</p>")
})

test("anyone in the room can say yes, once, and nobody can from another room", async () => {
  const { say, written, questions } = bridge({ answers: [ proposed(), said("To what?"), said("It's there already.") ] })
  await say("open a card")
  await say("yes", ANNA, 8)
  assert.deepEqual([ written.length, questions[1].proposal ], [ 0, undefined ])

  await say("yes", BRUNO)
  assert.equal(written.length, 1)
  await say("yes")
  assert.deepEqual([ written.length, questions.length, questions[2].proposal ], [ 1, 3, undefined ])
})

test("after a correction only the corrected version can be written, whoever says yes", async () => {
  const { say, written, questions } = bridge({ answers: [ proposed({ ...CARD, body: "It costs $600" }), revised({ ...CARD, body: "Paid in January" }) ] })
  await say("open a card")
  await say("leave out the price", BRUNO)
  assert.equal(questions[1].proposal.body, "It costs $600")

  await say("yes")
  assert.deepEqual(written.map(({ body }) => body), [ "Paid in January" ])
  assert.deepEqual(written[0].source, { url: "http://c.test/rooms/7/@101", label: "From a discussion in Campfire, requested by Anna" })
})

test("a yes sent before the proposal was in the room isn't about it", async () => {
  const { say, written, questions } = bridge({ answers: [ proposed(), proposed() ] })
  await Promise.all([ say("open a card"), say("yes", BRUNO) ])
  assert.deepEqual([ written.length, questions[1].proposal.title ], [ 0, "Title" ])

  await say("yes", BRUNO)
  assert.equal(written.length, 1)
})

test("a yes in a reply counts when what it answers is the proposal that waits", async () => {
  const { say, written } = bridge({ answers: [ proposed(), proposed(), proposed() ] })
  await say("open a card") // Shown in 102
  await say("yes", ANNA, 7, { quotes: 90 }) // Shown again in 104
  await say("yes, but change the title", ANNA, 7, { quotes: 104 }) // And in 106
  assert.equal(written.length, 0)

  await say(" yes", ANNA, 7, { quotes: 106 })
  assert.equal(written.length, 1)

  for (const [ quotes, heard ] of [ [ 102, /won't write anything/ ], [ 90, /Here I am/ ] ]) {
    const other = bridge({ answers: [ proposed(), said("Here I am.") ] })
    await other.say("open a card")
    await other.say("no", ANNA, 7, { quotes })
    assert.match(other.posts[1], heard)
  }
})

const unnamed = (follows) => ({ follows, isSure: false, isCalled: false })

test("right under a question of the bot nobody has to call it, for a quarter of an hour", async () => {
  for (const [ follows, wait, times ] of [ [ 102, 0, 1 ], [ 102, 15 * 60_000 - 1, 1 ], [ 102, 15 * 60_000, 0 ], [ 101, 0, 0 ], [ undefined, 0, 0 ] ]) {
    const { seen, say, written, boosts, questions } = bridge({ answers: [ proposed() ] })
    await say("open a card") // 101, and shown in 102
    seen.now = wait
    await say("yes", ANNA, 7, unnamed(follows))
    assert.deepEqual([ written.length, boosts.length, questions.length ], [ times, 1 + times, 1 ], JSON.stringify([ follows, wait ]))
  }
})

test("a bare yes or no from who hasn't talked with the bot may be for a colleague, so nothing happens until they name it", async () => {
  for (const last of [ [ "yes", ANNA, 7, unnamed(108) ], [ "yes", BRUNO ] ]) {
    const { say, posts, written, questions } = bridge({ answers: [ proposed() ] })
    await say("open a card") // Shown in 102, and every answer of the bot is two further
    for (const [ words, name, follows ] of [ [ "exactly", "yes", 102 ], [ "yes", "yes", 104 ], [ "no", "no", 106 ] ]) {
      await say(words, BRUNO, 7, unnamed(follows))
      assert.equal(posts.at(-1), `<p>Is that for me? If so, write “Flint ${name}”.</p>`)
    }
    assert.deepEqual([ written.length, questions.length ], [ 0, 1 ])

    await say(...last)
    assert.equal(written.length, 1)
  }
})

test("a long message can't keep the bot busy looking for a yes in it", async () => {
  const { say, questions } = bridge({ answers: [ proposed(), said("What?") ] }), started = Date.now()
  await say("open a card")
  await say("yes " + "please do it ".repeat(25) + "x")
  assert.equal(questions.length, 2)
  assert.ok(Date.now() - started < 1_000)
})

test("who asked and who corrected can both say just yes, and who asked for something before can't", async () => {
  for (const [ second, user, times ] of [ [ revised(CARD), ANNA, 1 ], [ revised(CARD), BRUNO, 1 ], [ proposed(), ANNA, 0 ], [ proposed(), BRUNO, 1 ] ]) {
    const { say, written } = bridge({ answers: [ proposed(), second ] })
    await say("open a card")
    await say("leave out the price", BRUNO) // Shown in 104
    await say("yes", user, 7, unnamed(104))
    assert.equal(written.length, times, JSON.stringify([ second.proposal.is_revision, user.name ]))
  }
})

test("when someone else talked while the bot was thinking, or nobody can tell, its question says to call it", async () => {
  const wrote = (...people) => () => people.map((creator) => ({ id: 102, creator })), down = () => { throw new Error("502") }
  for (const [ later, heard ] of [ [ wrote(), "<p>Reply “yes” and I'll do it" ], [ wrote(ANNA), "<p>Reply “yes” and I'll do it" ], [ wrote(ANNA, BRUNO), "<p>To confirm, write “Flint yes”" ], [ down, "“Flint yes”" ] ]) {
    const { say, posts } = bridge({ answers: [ proposed() ], later })
    await say("open a card")
    assert.ok(posts[0].includes(heard), posts[0])
  }
})

test("the answer to any question of the bot is for the bot, and what comes after an answer of its own isn't", async () => {
  for (const [ reply, times ] of [ [ "Which board, Website or Shop?", 2 ], [ "Which one?\n- Website\n- Shop", 2 ], [ "Within 14 days.", 1 ] ]) {
    const { say, questions } = bridge({ answers: [ said(reply), said("All right.") ] })
    await say("open a card")
    await say("Website", ANNA, 7, unnamed(102))
    assert.deepEqual([ questions.length, questions[1]?.isSure ], [ times, times > 1 ? false : undefined ], reply)
  }
})

test("a message that isn't for the bot gets no answer, the eyes go away and the proposal still waits", async () => {
  const { say, posts, boosts, closed, written, questions, log } = bridge({ answers: [ proposed(), NOT_FOR_IT ] })
  await say("open a card")
  await say("I asked flint", BRUNO, 7, { isSure: false })
  assert.deepEqual([ posts.length, boosts[1], closed, questions[1].proposal.title ], [ 1, [ 7, 103, "👀" ], [ [ 7, 103, 2 ] ], "Title" ])
  assert.equal(log.at(-1).what, "not for it")

  await say("yes")
  assert.equal(written.length, 1)
})

test("a proposal that lapsed isn't back because of a message that isn't for the bot", async () => {
  const { seen, say, written } = bridge({ answers: [ proposed(), NOT_FOR_IT, said("To what?") ] })
  await say("open a card")
  seen.now = 15 * 60_000
  await say("I asked flint")
  await say("yes")
  assert.equal(written.length, 0)
})

const signatures = (written) => written.map(({ source }) => [ source.url.split("@")[1], source.label.split(" ").at(-1) ])

test("a corrected proposal comes from the first request, and another one from its own", async () => {
  const page = { kind: "append_to_page", book_id: 4, page_id: 12, body: "We use SQLite." }
  for (const first of [ CARD, page ]) {
    const { say, written } = bridge({ answers: [ proposed(first), revised({ ...first, title: "New", body: "All new" }), proposed(first), proposed(first) ] })
    await say("scrivilo") // 101
    await say("change everything", BRUNO)
    await say("yes")
    await say("scrivilo") // 107
    await say("write another one too, for returns", BRUNO) // 109
    await say("yes")
    assert.deepEqual(signatures(written), [ [ "101", "Anna" ], [ "109", "Bruno" ] ])
  }
})

test("a proposal that lapsed and comes back is still from the first request, until it's written or dropped", async () => {
  for (const [ decision, times ] of [ [ "yes", 2 ], [ "no", 1 ] ]) {
    const { seen, say, written, questions } = bridge({ answers: [ proposed(), said("At 9."), revised(CARD), revised(CARD) ] })
    await say("open a card") // 101
    await say("what time do we open?")
    seen.now = 15 * 60_000
    await say("yes", BRUNO)
    assert.deepEqual([ written.length, questions[2].proposal ], [ 0, undefined ])
    await say(decision)
    await say("open another one like it", BRUNO) // 109
    await say("yes")
    assert.deepEqual(signatures(written), [ [ "101", "Anna" ], [ "109", "Bruno" ] ].slice(-times))
  }
})

test("a no writes nothing, not even with a yes after it", async () => {
  const { say, written, posts } = bridge({ answers: [ proposed(), said("To what?") ] })
  await say("open a card")
  await say("No, thanks.")
  await say("yes")
  assert.deepEqual(written, [])
  assert.match(posts[1], /won't write anything/)
})

test("two yeses at once write once", async () => {
  const { say, written } = bridge({ answers: [ proposed(), said("It's there already.") ] })
  await say("open a card")
  await Promise.all([ say("yes"), say("yes") ])
  assert.equal(written.length, 1)
})

test("a yes means the last thing shown", async () => {
  const { say, written, questions } = bridge({ answers: [ proposed(), proposed({ ...CARD, title: "New" }) ] })
  await say("open a card")
  await say("change the title to New")
  assert.equal(questions[1].proposal.title, "Title")
  await say("yes")
  assert.deepEqual(written.map(({ title }) => title), [ "New" ])

  const other = bridge({ answers: [ proposed(), said("At 9."), said("To what?") ] })
  await other.say("open a card")
  await other.say("what time do we open?")
  await other.say("yes")
  assert.deepEqual(other.written, [])
})

test("a proposal expires after a quarter of an hour, and not before", async () => {
  for (const [ wait, times ] of [ [ 15 * 60_000 - 1, 1 ], [ 15 * 60_000, 0 ] ]) {
    const { seen, say, written } = bridge({ answers: [ proposed(), said("To what?") ] })
    await say("open a card")
    seen.now = wait
    await say("yes")
    assert.equal(written.length, times)
  }
})

test("what the room never saw can't be confirmed", async () => {
  const down = [ true ]
  const { say, written, seen } = bridge({ answers: [ proposed(), said("To what?") ], post: () => { if (down.pop()) throw new Error("502") } })
  await say("open a card")
  await say("yes")
  assert.deepEqual(written, [])
  assert.deepEqual(seen.log.map(({ what, error }) => [ what, error ]), [ [ "proposed", undefined ], [ "silent", "502" ], [ "answered", undefined ] ])
})

test("a failed write says why and isn't tried again by itself", async () => {
  const { say, written, posts } = bridge({ answers: [ proposed(), said("To what?") ], write: async () => { throw new Error("the page <has> changed") } })
  await say("open a card")
  await say("yes")
  await say("yes")
  assert.equal(written.length, 1)
  assert.match(posts[1], /I can't tell whether it worked: the page &lt;has&gt; changed.*check/)
})

test("when an app refused, nothing was written and the room hears why", async () => {
  const refusals = { "the server answered 403": /not allowed.*haven't written anything/, "page 11 changed since it was read, so nothing was changed": /changed the page.*haven't written anything/ }
  for (const [ message, heard ] of Object.entries(refusals)) {
    const { say, posts } = bridge({ answers: [ proposed() ], write: async () => { throw new Error(message) } })
    await say("open a card")
    await say("yes")
    assert.match(posts[1], heard)
    assert.doesNotMatch(posts[1], /server|since|controlla/)
  }
})

test("a question that takes too much reading says so, because trying again won't help", async () => {
  const { say, posts } = bridge({ answers: [ Object.assign(new Error("budget"), { tooMuch: true }) ] })
  await say("how many cards do we have?")
  assert.match(posts[0], /too much to read/)
  assert.doesNotMatch(posts[0], /Riprova/)
})

test("something written is never reported as failed, even when the room can't hear it", async () => {
  const { say, written, posts, seen } = bridge({ answers: [ proposed() ], post: (html) => { if (/Done/.test(html)) throw new Error("502") } })
  await say("open a card")
  await say("yes")
  assert.equal(written.length, 1)
  assert.equal(posts.length, 1)
  assert.deepEqual(seen.log.map(({ what }) => what), [ "proposed", "written", "silent" ])
})

test("what was written while the room couldn't hear is said as soon as it can, before anyone writes it twice", async () => {
  let down = false
  const { say, posts } = bridge({ answers: [ proposed(), said("At 9."), proposed(), said("At 6.") ], post: () => { if (down) throw new Error("502") } })
  await say("open a card")
  down = true
  await say("yes")
  await say("what time do we open?")
  down = false
  await say("open a card")
  assert.match(posts[1], /^<p>Done: <a href="http:\/\/f\.test\/1">Title<\/a><\/p><p>Open this card/)
  await say("what time do we close?")
  assert.deepEqual(posts.slice(2), [ "<p>At 6.</p>" ])
})

test("when the AI fails or invents a board, the room hears about it and the next request works", async () => {
  const { say, posts, seen } = bridge({ answers: [ new Error("secret"), proposed({ ...CARD, board_id: "b9" }), said("Here I am.") ] })
  for (const request of [ "one", "two", "three" ]) await say(request)

  assert.match(posts[0], /Something went wrong/)
  assert.doesNotMatch(posts[0], /secret/)
  assert.match(posts[1], /Something went wrong/)
  assert.equal(posts[2], "<p>Here I am.</p>")
  assert.deepEqual(seen.log.map(({ what, error }) => [ what, error ]), [ [ "failed", "secret" ], [ "failed", "404" ], [ "answered", undefined ] ])
})

test("an answer without the eyes is still an answer, and eyes that never opened don't have to close", async () => {
  const { say, posts, closed, seen } = bridge({ answers: [ said("Here I am."), NOT_FOR_IT ], boost: () => { throw new Error("500") } })
  await say("ci sei?")
  await say("I asked flint")
  assert.deepEqual([ posts, closed ], [ [ "<p>Here I am.</p>" ], [] ])
  assert.deepEqual(seen.log.filter(({ what }) => what === "no boost"), Array(2).fill({ what: "no boost", room: 7, error: "500" }))
})

test("one request at a time in a room, in order, without holding up the other rooms", { timeout: 2_000 }, async () => {
  const [ one, two ] = [ Promise.withResolvers(), Promise.withResolvers() ]
  const { say, posts, boosts } = bridge({ answers: [ one.promise, said("other room"), two.promise, said("third") ] })

  const first = say("one"), second = say("two", BRUNO), elsewhere = say("other", BRUNO, 8)
  await elsewhere
  assert.equal(boosts.length, 3)
  one.resolve(said("first"))
  await first

  const third = say("three")
  await new Promise(setImmediate)
  two.resolve(said("second"))
  await Promise.all([ second, third ])
  assert.deepEqual(posts, [ "<p>other room</p>", "<p>first</p>", "<p>second</p>", "<p>third</p>" ])
})
