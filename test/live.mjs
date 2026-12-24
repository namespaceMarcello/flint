// The whole round on the real apps, as a person in Campfire: ask the handbook, open a card, write a decision down, and
// talk about the bot without asking it anything. It asks the AI four questions and leaves a card and a paragraph behind,
// so it wants a shop that has just been set up: on the second round the bot notices that the card is there already.
// First node start.mjs, then this.

import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { ADDRESSES, SERVERS, numeric } from "../bot/apps.mjs"
import { mcpServer } from "../bot/mcp.mjs"
import { rails } from "../setup.mjs"

const CAMPFIRE = numeric(ADDRESSES.campfire)
const fizzy = mcpServer(SERVERS.fizzy.read), writebook = mcpServer(SERVERS.writebook.read)

const { transfer, mention, key, rooms } = JSON.parse(await rails("campfire", `
  person, bot = User.find_by!(email_address: "person@example.com"), User.active_bots.find_by!(name: "Flint")
  puts({ transfer: person.transfer_id, mention: bot.attachable_sgid, key: bot.bot_key, rooms: Room.opens.pluck(:name, :id).to_h }.to_json)
`))
const MENTION = `<action-text-attachment sgid="${mention}" content-type="application/vnd.campfire.mention"></action-text-attachment>`
let cookie = ""
cookie = await signIn()

const handbook = await ask("All Talk", "flint, what does the handbook say about refunds?")
assert.match(handbook, /14 days/)
assert.match(handbook, /http:\/\/localhost:4303\/\d+\/handbook\/\d+\/refunds/)

await say("All Talk", "I tried flint yesterday and I liked it")

const cardsBefore = await cards()
const card = await ask("Website", "open a card from this discussion, flint")
assert.match(card, /Open this card on the/)
assert.equal((await cards()).length, cardsBefore.length, "nothing is written before the yes")
assert.match(await ask("Website", "yes"), /Done: .*http:\/\/fizzy\.localhost:4302\/\d+\/cards\/\d+/s)
const created = (await cards()).find(({ id }) => !cardsBefore.some((before) => before.id === id))
assert.match(created.description_html, /From a discussion in Campfire/)

const pageBefore = await decisions()
assert.match(await ask("Shipping", `${MENTION} write the decision down in the handbook`), /at the end of .*Decisions/s)
assert.equal((await decisions()).markdown, pageBefore.markdown, "nothing is written before the yes")
assert.match(await ask("Shipping", "ok"), /Done: .*http:\/\/localhost:4303\/\d+\/handbook\/\d+\/decisions/s)
const { markdown } = await decisions()
assert.ok(markdown.startsWith(pageBefore.markdown), "what was there is still there")
assert.match(markdown.slice(pageBefore.markdown.length), /\$50[\s\S]*From a discussion in Campfire/)

const last = JSON.parse(await rails("campfire", `puts Room.find(${rooms["All Talk"]}).messages.last.then { [ _1.plain_text_body, _1.boosts.count ] }.to_json`))
assert.deepEqual(last, [ "I tried flint yesterday and I liked it", 0 ], "no answer to who only talks about it, and the eyes are gone")

console.log("\nAll good")

async function ask(room, words) {
  const before = Math.max(...(await messages(room)).map(({ id }) => id))
  const started = Date.now()
  await say(room, words)

  while (Date.now() - started < 150_000) {
    const reply = (await messages(room)).find(({ id, creator }) => id > before && creator.name === "Flint")
    if (reply) {
      console.log(`\n${room}: ${words.replace(MENTION, "@Flint")}  (${((Date.now() - started) / 1000).toFixed(1)} s)\n${reply.body.plain_text}`)
      return reply.body.html
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  throw new Error(`No reply to “${words}”`)
}

function say(room, words) {
  return request("POST", `/rooms/${rooms[room]}/messages`, { "message[body]": `<p>${words}</p>`, "message[client_message_id]": randomUUID() })
}

async function messages(room) {
  const response = await fetch(`${CAMPFIRE}/rooms/${rooms[room]}/bot/messages`, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json" } })
  return response.json()
}

async function signIn() {
  const response = await request("PUT", `/session/transfers/${encodeURIComponent(transfer)}`, {})
  return response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ")
}

async function request(method, path, fields) {
  const response = await fetch(CAMPFIRE + path, {
    method, body: new URLSearchParams(fields), redirect: "manual",
    headers: { "Sec-Fetch-Site": "same-origin", Accept: "text/vnd.turbo-stream.html, text/html", Cookie: cookie }
  })
  if (response.status >= 400) throw new Error(`Campfire answered ${response.status} to ${method} ${path}`)
  return response
}

async function cards() {
  const answer = await fizzy((call) => call("fizzy_cards", { action: "list_cards" }))
  return answer.data ?? answer
}

function decisions() {
  return writebook(async (call) => {
    const [ { id: book_id } ] = await call("list_books", {})
    const { leaves } = await call("book_contents", { book_id })
    return call("read_page", { book_id, page_id: leaves.find(({ title }) => title === "Decisions").id })
  })
}
