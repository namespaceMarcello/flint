// Hears who talks to the bot. Campfire tells a bot only about the messages that mention it from the menu, and in a ping
// about all of them, but people just say a name, and answer a question without one. So the bot looks for what is new in
// its rooms every second. What Campfire sends only says where to look first, and it's how the bot learns of a new room.

import { setTimeout } from "node:timers/promises"

// Every look starts a few messages back: two written in the same instant can appear in the wrong order.
const BACK = 5

// Campfire's Reply puts what it answers first, then who said that with a link to it. The last one counts, because what it
// answers may be a reply too.
const REPLY = /^<cite>([^<]*) <a [^>]*href="[^"]*\/@(\d+)"[^>]*>#<\/a><\/cite>/

export function createEars({ name, campfire, receive, log = () => {}, pause = 1_000 }) {
  const rooms = new Map()
  // The name as a word, and not as a part of an address or of the name of a file.
  const NAME = new RegExp(`(?<![\\p{L}\\p{N}_/@-])@?${name}(?![\\p{L}\\p{N}_]|[./@-][\\p{L}\\p{N}])`, "giu")

  // The rooms the bot is already in. What was said there before it started isn't for it any more.
  const watch = (list) => Promise.all(list.map(async ({ id, name }) => {
    const seen = (await campfire.messages(id)).map(({ id }) => id).slice(-BACK)
    if (!rooms.has(id)) rooms.set(id, { id, name, seen })
  }))

  function ring({ room: { id, name }, message }) {
    const room = Object.assign(rooms.get(id) ?? { id, seen: [ message.id - 1 ] }, { name })
    rooms.set(id, room)
    return listen(room)
  }

  // One look at a time in each room, or two would hear the same message. What can't be heard now is still new at the
  // next look.
  function listen(room) {
    return room.turn = Promise.resolve(room.turn).then(() => look(room)).then(() => { room.isDeaf = false }, ({ message, status }) => {
      if (status === 404) rooms.delete(room.id) // The bot isn't in it any more
      if (!room.isDeaf) log({ what: "not heard", room: room.id, error: message })
      room.isDeaf = true
    })
  }

  async function look(room) {
    const { seen } = room
    const { messages, ids } = await latest(room.id, seen[0])

    for (const message of messages) {
      if (message.id < seen[0] || seen.includes(message.id)) continue
      const event = message.creator.role !== "bot" && await hear(room, message, ids[ids.indexOf(message.id) - 1])
      seen.push(message.id)
      if (event) receive(event)
    }
    room.seen = ids.slice(-BACK)
  }

  // The message to start from may have been deleted. The last page has what came after it too.
  async function latest(room, from) {
    try {
      const messages = await campfire.messages(room, from)
      return { messages, ids: [ from, ...messages.map(({ id }) => id) ] }
    } catch (error) {
      if (error.status !== 404) throw error
      const messages = await campfire.messages(room)
      return { messages, ids: messages.map(({ id }) => id) }
    }
  }

  // What the rest of the bot has to know of a message. `said` is what its author wrote, without what they answer to and
  // without the bot's name, and `follows` is the message right above it.
  async function hear(room, { id, creator, body: { plain_text: plain, html } }, follows) {
    const [ , author, quotes ] = html.slice(html.lastIndexOf("<cite>")).match(REPLY) ?? []
    const own = quotes ? plain.split(`${author} #`).at(-1) : plain
    const calls = own.match(NAME) ?? []
    const isSure = author === name || calls.some((call) => call.startsWith("@")) || await isAlone(room)

    return {
      user: { id: creator.id, name: creator.name },
      room: { id: room.id, name: room.name },
      message: { id, plain, said: own.replace(NAME, " "), quotes: quotes && Number(quotes), path: `/rooms/${room.id}/@${id}` },
      follows,
      isSure, // It can't be for anyone else
      isCalled: isSure || calls.length > 0
    }
  }

  // A ping has no name. With only one person in it, everything there is for the bot.
  async function isAlone({ id, name }) {
    if (name) return false
    const people = (await campfire.messages(id)).filter(({ creator }) => creator.role !== "bot")
    return new Set(people.map(({ creator }) => creator.id)).size < 2
  }

  async function keepListening() {
    for (;;) {
      await setTimeout(pause, undefined, { ref: false })
      await Promise.all([ ...rooms.values() ].map(listen))
    }
  }
  keepListening()

  return { watch, ring }
}
