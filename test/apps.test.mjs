import { test } from "node:test"
import assert from "node:assert/strict"
import { ADDRESSES, SERVERS, numeric } from "../bot/apps.mjs"

test("the half that reads signs in as the reader, and asks for no tool that writes", () => {
  for (const { read, write } of Object.values(SERVERS)) {
    assert.ok(read.includes("HOME=/home/reader"))
    assert.ok(write.includes("HOME=/home/writer"))
    assert.ok(read.includes("-i") && write.includes("-i")) // Or docker lets them hear nothing
  }
  assert.ok(!SERVERS.fizzy.read.includes("--writes"))
  assert.ok(SERVERS.writebook.read.includes("--read-only"))
})

test("the half that writes can", () => {
  assert.ok(SERVERS.fizzy.write.includes("--writes"))
  assert.ok(!SERVERS.writebook.write.includes("--read-only"))
})

test("Writebook is on localhost, the only place its command line sends the token to without https", () => {
  assert.equal(new URL(ADDRESSES.writebook).hostname, "localhost")
})

test("a program goes by number", () => {
  assert.deepEqual(Object.values(ADDRESSES).map(numeric), [ "http://127.0.0.1:4301", "http://127.0.0.1:4302", "http://127.0.0.1:4303" ])
})
