import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { text } from "node:stream/consumers"
import { createCampfire } from "../bot/campfire.mjs"

const calls = []
let broken = 0
const server = createServer(async (request, response) => {
  const { method, url, headers } = request
  calls.push([ method, url, headers.authorization, await text(request) ])
  if (url.includes("/8/")) return
  if (url.includes("/6/") && calls.length === 1) return request.socket.destroy()
  if (url.includes("/9/")) response.writeHead(302, { Location: "/session/new" }).end()
  else if (broken && broken--) response.writeHead(502).end()
  else if (url.endsWith("?after=404")) response.writeHead(404).end()
  else if (method === "GET") response.writeHead(200).end('[{"id":1}]')
  else if (method === "DELETE") response.writeHead(204).end()
  else if (url.endsWith("/boosts")) response.writeHead(201).end('{"id":9,"content":"👀"}')
  else response.writeHead(201, { Location: "http://campfire.localhost:4301/messages/57" }).end()
})
let campfire

before(() => new Promise((resolve) => server.listen(0, "127.0.0.1", () => {
  campfire = createCampfire({ api: `http://127.0.0.1:${server.address().port}`, address: "http://campfire.localhost:4301", key: "3-abc", timeout: 500, pause: 10 })
  resolve()
})))
after(() => server.close())

test("reads the room, answers and boosts as the bot", async () => {
  assert.deepEqual(await campfire.messages(7), [ { id: 1 } ])
  assert.deepEqual(await campfire.messages(7, 56), [ { id: 1 } ])
  assert.equal(await campfire.post(7, "<p>è</p>"), 57)
  assert.equal(await campfire.boost(7, 5, "👀"), 9)
  await campfire.unboost(7, 5, 9)

  assert.deepEqual(calls.splice(0), [
    [ "GET", "/rooms/7/bot/messages", "Bearer 3-abc", "" ],
    [ "GET", "/rooms/7/bot/messages?after=56", "Bearer 3-abc", "" ],
    [ "POST", "/rooms/7/bot/messages", "Bearer 3-abc", "<p>è</p>" ],
    [ "POST", "/rooms/7/bot/messages/5/boosts", "Bearer 3-abc", "👀" ],
    [ "DELETE", "/rooms/7/bot/messages/5/boosts/9", "Bearer 3-abc", "" ]
  ])
})

test("what isn't there says so with its number", async () => {
  await assert.rejects(campfire.messages(7, 404), { status: 404 })
  calls.splice(0)
})

test("insists when Campfire stumbles, because the answer is ready by then", async () => {
  broken = 4
  assert.equal(await campfire.post(7, "hi"), 57)
  assert.equal(calls.splice(0).length, 5)

  broken = 5
  await assert.rejects(campfire.post(7, "hi"), /502/)
  assert.equal(calls.splice(0).length, 5)
})

test("insists also when the connection drops, as when Campfire starts again", async () => {
  assert.equal(await campfire.post(6, "hi"), 57)
  assert.equal(calls.splice(0).length, 2)
})

test("being sent to the login page is a failure, and asking again wouldn't help", async () => {
  await assert.rejects(campfire.post(9, "hi"), /302/)
  assert.equal(calls.splice(0).length, 1)
})

test("a Campfire that never answers is a failure", { timeout: 5_000 }, async () => {
  await assert.rejects(campfire.post(8, "hi"), /timeout/)
})

test("links open where people open Campfire", () => {
  assert.equal(campfire.url("/rooms/7/@5"), "http://campfire.localhost:4301/rooms/7/@5")
})
