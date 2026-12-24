import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

// Starts the bot with a door that says where it would open, and doesn't.
const spy = 'import { Server } from "node:net"; Server.prototype.listen = (...where) => console.log(JSON.stringify(where))'
const start = (settings) => spawnSync(process.execPath,
  [ "--import", "data:text/javascript," + encodeURIComponent(spy), fileURLToPath(new URL("../bot/server.mjs", import.meta.url)) ],
  { env: { ...process.env, WEBHOOK_SECRET: "", CAMPFIRE_KEY: "", ...settings }, encoding: "utf8" })

test("the bot listens only to this PC", () => {
  const [ port, address ] = JSON.parse(start({ WEBHOOK_SECRET: "right", CAMPFIRE_KEY: "3-abc" }).stdout)
  assert.deepEqual([ port, address ], [ 4300, "127.0.0.1" ])
})

test("without its settings the bot doesn't start", () => {
  assert.match(start({ CAMPFIRE_KEY: "3-abc" }).stderr, /WEBHOOK_SECRET and CAMPFIRE_KEY are missing/)
  assert.match(start({ WEBHOOK_SECRET: "right" }).stderr, /WEBHOOK_SECRET and CAMPFIRE_KEY are missing/)
})
