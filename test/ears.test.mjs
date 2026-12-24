import { test } from "node:test"
import assert from "node:assert/strict"
import { setTimeout } from "node:timers/promises"
import { createBridge } from "../bot/bridge.mjs"
import { createEars } from "../bot/ears.mjs"

const ANNA = { id: 1, name: "Anna", role: "administrator" }, BRUNO = { id: 2, name: "Bruno", role: "member" }, FLINT = { id: 3, name: "Flint", role: "bot" }
const PAGE = 40

// A Campfire with one room, 7, that answers as the real one does: a page at a time, and 404 for what isn't there.
function campfire({ name = "Room", pause = 1e9 } = {}) {
  const room = { said: [], asked: 0, broken: false, breaks: 0, gone: false }, heard = [], log = []
  let id = 100
  const missing = () => Object.assign(new Error("404"), { status: 404 })

  const messages = async (_, after) => {
    room.asked++
    if (room.broken || --room.breaks === 0) throw new Error("502")
    if (room.gone) throw missing()
    if (!after) return room.said.slice(-PAGE)
    const from = room.said.findIndex(({ id }) => id === after)
    if (from < 0) throw missing()
    return room.said.slice(from + 1).slice(0, PAGE)
  }
  const ears = createEars({ name: "Flint", campfire: { messages }, receive: (event) => heard.push(event), log: (entry) => log.push(entry), pause })

  // Writes in the room. A reply starts with what it answers, as Campfire writes it.
  const write = (said, creator = ANNA, { to, number = ++id } = {}) => {
    const html = `<div class="lexxy-content">${to ? `<blockquote><p>${to.body.plain_text}</p>${to.html ?? ""}</blockquote><cite>${to.creator.name} <a href="http://c.test/rooms/7/@${to.id}" target="_top">#</a></cite>` : ""}<p>${said}</p></div>`
    const plain_text = to ? `“${to.body.plain_text}”\n\n${to.creator.name} #${said}` : said
    room.said.push({ id: number, creator, body: { plain_text, html } })
    return room.said.at(-1)
  }
  const ring = () => ears.ring({ room: { id: 7, name }, message: room.said.at(-1) })
  const watch = () => ears.watch([ { id: 7, name } ])
  return { room, heard, log, write, ring, watch, messages }
}

// What the bot heard of one message in a room where others talk too.
async function hears(said, more) {
  const { heard, write, ring, watch } = campfire()
  write("Good morning", BRUNO)
  await watch()
  write(said, ANNA, more)
  await ring()
  assert.equal(heard.length, 1)
  return heard[0]
}

test("its name calls the bot, wherever it is in the message", async () => {
  for (const said of [ "flint tell me what the handbook says", "what do you think? flint", "What do you think, FLINT?", "hey Flint!", "flint: open a card", "“flint” are you there", "and you, flint, any idea?",
    "ask flint.", "flint…", "flint\n\nopen a card", "(flint)", "flint's turn", "thanks.Flint, open a card", "flint- tell me" ]) {
    const { isCalled, isSure } = await hears(said)
    assert.deepEqual([ isCalled, isSure ], [ true, false ], said)
  }
  for (const said of [ "@Flint what does the handbook say?", "are you there @flint?" ]) assert.equal((await hears(said)).isSure, true, said)

  for (const said of [ "good morning", "flintstones", "look at flint.it", "write to info@flint.it", "it's in C:/flint/bot", "https://flint.test/x", "the file flint-name", "flint_2", "flint.mjs", "@flintstone", "superflint",
    "it's in bot/flint", "info@flint", "the non-flint", "2flint", "a_flint" ]) {
    assert.equal((await hears(said)).isCalled, false, said)
  }
})

test("what was said comes without the name, and whole besides", async () => {
  const { user, room, message } = await hears("Flint yes, @flint")
  assert.deepEqual([ user, room ], [ { id: 1, name: "Anna" }, { id: 7, name: "Room" } ])
  assert.deepEqual([ message.plain, message.said.trim(), message.path, message.quotes ], [ "Flint yes, @flint", "yes,", "/rooms/7/@102", undefined ])
})

test("in a reply only what its author wrote counts, and who they answer to", async () => {
  const question = { id: 57, creator: FLINT, body: { plain_text: "Open this card?\n\n“Title #1”" } }
  const answer = await hears("yes, the #3", { to: question })
  assert.deepEqual([ answer.message.said, answer.message.quotes, answer.isSure, answer.isCalled ], [ "yes, the #3", 57, true, true ])

  const other = { id: 58, creator: BRUNO, body: { plain_text: "flint tell me the hours" } }
  assert.equal((await hears("he's “right”, see #3", { to: other })).isCalled, false)
  assert.deepEqual([ (await hears("flint is he “right” about #3?", { to: other })).message.said.trim(), (await hears("flint?", { to: other })).isSure ], [ "is he “right” about #3?", false ])

  // A reply to a reply has both inside.
  const html = '<blockquote><p>flint?</p></blockquote><cite>Bruno <a href="http://c.test/rooms/7/@58" target="_top">#</a></cite><p>Here I am.</p>'
  const inner = await hears("yes", { to: { id: 59, creator: FLINT, html, body: { plain_text: "“flint?”\n\nBruno #Here I am." } } })
  assert.deepEqual([ inner.message.said, inner.message.quotes ], [ "yes", 59 ])
  assert.equal((await hears("what do you say?", { to: { id: 60, creator: BRUNO, body: { plain_text: "“hi”\n\nBruno #flint?" } } })).isCalled, false)
  assert.equal((await hears("flint?", { to: { id: 60, creator: BRUNO, body: { plain_text: "“hi”\n\nBruno #hi" } } })).isCalled, true)
})

test("in a ping with one person everything is for the bot, and with more only what calls it", async () => {
  const { heard, write, ring } = campfire({ name: null })
  write("Here I am", FLINT)
  write("ci sei?")
  await ring()
  assert.deepEqual([ heard[0].isSure, heard[0].isCalled, heard[0].room.name ], [ true, true, null ])

  write("I'm here too", BRUNO)
  write("perfect")
  write("flint?")
  await ring()
  assert.deepEqual(heard.slice(1).map(({ isCalled }) => isCalled), [ false, false, true ])
})

test("in a room the bot has to be called, even when only one person ever wrote there", async () => {
  const { heard, write, ring } = campfire()
  write("We close early tomorrow")
  await ring()
  assert.equal(heard[0].isCalled, false)
})

test("what was said before it came isn't for it, and nothing is heard twice", async () => {
  const { heard, write, ring, watch } = campfire()
  write("flint?")
  await watch()
  await ring()
  assert.equal(heard.length, 0)

  write("flint, ci sei?")
  await Promise.all([ ring(), ring() ])
  write("ok", FLINT)
  await ring()
  assert.deepEqual(heard.map(({ message }) => message.plain), [ "flint, ci sei?" ])
})

test("a room it never saw starts from the message that rang", async () => {
  const { heard, write, ring } = campfire()
  write("flint, this one is old")
  write("@Flint hi")
  await ring()
  write("flint?")
  await ring()
  assert.deepEqual(heard.map(({ message }) => message.plain), [ "@Flint hi", "flint?" ])
})

test("it hears by itself too, within a moment", { timeout: 5_000 }, async () => {
  const { heard, write, watch } = campfire({ pause: 5 })
  await watch() // An empty room
  write("flint, ci sei?")
  while (!heard.length) await setTimeout(5)
  await setTimeout(50)
  assert.equal(heard.length, 1)
})

test("a deleted message, or more than a page of them, hides nothing", async () => {
  const { room, heard, write, ring, watch } = campfire()
  for (let number = 1; number < 9; number++) write(`old ${number}`)
  await watch()
  room.said.splice(-5)
  for (let number = 1; number <= 30; number++) write(`new ${number}`)
  await ring()
  assert.deepEqual([ heard.length, heard[0].message.plain ], [ 30, "new 1" ])

  for (let number = 31; number <= 130; number++) write(`new ${number}`)
  for (let looks = 0; looks < 4; looks++) await ring()
  assert.deepEqual(heard.map(({ message }) => message.plain), Array.from({ length: 130 }, (_, index) => `new ${index + 1}`))
})

test("two messages written in the same instant are both heard, even when the first appears last", async () => {
  const { room, heard, write, ring, watch } = campfire()
  write("Good morning")
  await watch()
  write("secondo", BRUNO)
  await ring()
  const late = write("flint, primo")
  room.said.splice(-2, 2, late, room.said.at(-2))
  await ring()
  await ring()
  assert.deepEqual(heard.map(({ message }) => message.plain), [ "secondo", "flint, primo" ])
})

test("while Campfire is down it says so once, and then it hears what it missed", async () => {
  const { room, heard, log, write, ring, watch } = campfire()
  write("Good morning")
  await watch()
  for (const said of [ "flint, one", "flint, two" ]) {
    room.broken = true
    write(said)
    await ring()
    await ring()
    room.broken = false
    await ring()
  }
  assert.deepEqual(heard.map(({ message }) => message.plain), [ "flint, one", "flint, two" ])
  assert.deepEqual(log, Array(2).fill({ what: "not heard", room: 7, error: "502" }))
})

test("when it's cut halfway it goes on from there, without skipping or repeating", async () => {
  const ping = campfire({ name: null })
  for (const said of [ "one", "two" ]) ping.write(said)
  await ping.watch()
  for (const said of [ "three", "four" ]) ping.write(said)
  ping.room.breaks = 3 // It has heard the first of the two
  await ping.ring()
  await ping.ring()
  assert.deepEqual(ping.heard.map(({ message }) => message.plain), [ "three", "four" ])

  const { room, heard, write, ring, watch } = campfire()
  write("Good morning")
  await watch()
  for (let number = 1; number <= 45; number++) write(`new ${number}`)
  room.breaks = 1
  for (let looks = 0; looks < 3; looks++) await ring()
  assert.equal(heard.length, 45)
})

test("a room the bot was taken out of isn't looked at any more", { timeout: 5_000 }, async () => {
  const { room, write, watch } = campfire({ pause: 5 })
  write("Good morning")
  await watch()
  room.gone = true
  while (room.asked < 3) await setTimeout(5)
  await setTimeout(50)
  const { asked } = room
  await setTimeout(50)
  assert.equal(room.asked, asked)
})

// The ears and the bridge together, in a room where the bot answers. The AI proposes the same card to everyone but who
// goes to lunch, and while it thinks someone may write something else.
async function talk(...lines) {
  const { room, heard, write, ring, watch, messages } = campfire()
  const written = []
  let meanwhile
  const { receive } = createBridge({
    addresses: [],
    campfire: { messages, post: async (_, html) => write(html, FLINT).id, boost: async () => 1, unboost: async () => {}, url: String },
    brain: async ({ request }) => {
      if (meanwhile) write(...meanwhile.toReversed())
      return { is_for_you: !/lunch/.test(request), reply: "", links: [], proposal: { kind: "create_card", board_id: "b1", title: "Title", body: "Text" } }
    },
    hands: { check: async (proposal) => ({ ...proposal, board: "Website" }), write: async (proposal) => { written.push(proposal); return { title: "Title" } } }
  })

  write("Good morning", BRUNO)
  await watch()
  for (const [ creator, said, then ] of lines) {
    meanwhile = then
    write(said, creator)
    await ring()
    while (heard.length) { await receive(heard.shift()); meanwhile = undefined; await ring() }
  }
  return [ written.length, room.said.filter(({ creator }) => creator === FLINT).map(({ body }) => /Reply “yes”|“Flint yes”|Done/.exec(body.plain_text)?.[0]) ]
}

test("a yes needs no name right under the question, and needs it when someone else talked", async () => {
  const LUNCH = [ BRUNO, "Anna, coming to lunch?" ], ASK = [ ANNA, "flint open a card" ], bare = "Reply “yes”", named = "“Flint yes”", done = "Done"
  assert.deepEqual(await talk(ASK, [ ANNA, "yes" ]), [ 1, [ bare, done ] ])
  assert.deepEqual(await talk([ ANNA, "open a card, flint" ], [ ANNA, "ok" ]), [ 1, [ bare, done ] ])
  assert.deepEqual(await talk(ASK, [ ANNA, "yes" ], [ BRUNO, "yes" ]), [ 1, [ bare, done ] ])

  // What someone else agrees with may be what a colleague said before the request
  assert.deepEqual(await talk(ASK, [ BRUNO, "exactly" ]), [ 0, [ bare, named ] ])
  assert.deepEqual(await talk(ASK, [ BRUNO, "exactly" ], [ BRUNO, "flint yes" ]), [ 1, [ bare, named, done ] ])
  assert.deepEqual(await talk(ASK, [ BRUNO, "exactly" ], [ ANNA, "yes" ]), [ 1, [ bare, named, done ] ])

  // After the question
  assert.deepEqual(await talk(ASK, LUNCH, [ ANNA, "yes" ]), [ 0, [ bare ] ])
  assert.deepEqual(await talk(ASK, LUNCH, [ ANNA, "yes" ], [ ANNA, "yes flint" ]), [ 1, [ bare, done ] ])

  // Before it, while the bot was thinking
  assert.deepEqual(await talk([ ...ASK, LUNCH ], [ ANNA, "yes" ]), [ 0, [ named ] ])
  assert.deepEqual(await talk([ ...ASK, LUNCH ], [ ANNA, "Flint yes" ]), [ 1, [ named, done ] ])
  assert.deepEqual(await talk([ ...ASK, [ ANNA, "yesterday's one" ] ], [ ANNA, "yes" ]), [ 1, [ bare, done ] ])

  // Two people ask at once, and the second is told after the first
  assert.deepEqual(await talk([ ...ASK, [ BRUNO, "flint open one for me too" ] ], [ ANNA, "yes" ]), [ 0, [ named, named ] ])
})
