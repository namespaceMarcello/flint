import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { createDoor } from "../bot/door.mjs"

const message = { user: { id: 1, name: "Anna" }, room: { id: 2, name: "Website" }, message: { id: 3, body: { plain: "hi" }, path: "/rooms/2/@3" } }
const rung = []
const door = createDoor({ secret: "right", ring: (event) => { rung.push(event); return new Promise(() => {}) } })
let address

before(() => new Promise((resolve) => door.listen(0, "127.0.0.1", () => { address = `http://127.0.0.1:${door.address().port}`; resolve() })))
after(() => door.close())

const knock = (path, body, method = "POST") => fetch(address + path, { method, body })

test("answers at once and posts nothing, while the work goes on", { timeout: 2_000 }, async () => {
  const response = await knock("/campfire/right", JSON.stringify(message))
  assert.deepEqual([ response.status, await response.text() ], [ 204, "" ])
  assert.deepEqual(rung.splice(0), [ message ])
})

test("without the secret nothing gets in", async () => {
  const body = JSON.stringify(message)
  const answers = await Promise.all([ knock("/campfire/wrong", body), knock("/campfire/righx", body), knock("/", body), knock("/campfire/right", undefined, "GET") ])
  assert.deepEqual(answers.map(({ status }) => status), [ 404, 404, 404, 404 ])
  assert.deepEqual(rung, [])
})

test("what isn't a message is refused, and the door stays open", async () => {
  const huge = JSON.stringify({ ...message, message: { ...message.message, body: { plain: "x".repeat(1_000_001) } } })
  const strange = JSON.stringify({ ...message, room: { id: { a: 1 } } })
  const answers = await Promise.all([ "", "{", "null", '{"room":{"id":1}}', huge, strange ].map((body) => knock("/campfire/right", body)))
  assert.deepEqual(answers.map(({ status }) => status), [ 400, 400, 400, 400, 400, 400 ])
  assert.deepEqual(rung, [])
})
