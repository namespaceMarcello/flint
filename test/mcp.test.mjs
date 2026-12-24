import { test } from "node:test"
import assert from "node:assert/strict"
import { setTimeout } from "node:timers/promises"
import { mcpServer } from "../bot/mcp.mjs"
import { fakeApps } from "./fakes/state.mjs"

const boards = (call) => call("fizzy_boards", { action: "list_boards" })

test("calls a tool and reads its answer", async () => {
  assert.deepEqual((await fakeApps().fizzy.read(boards)).map(({ name }) => name), [ "Website", "App" ])
})

test("reads an answer that has a line separator inside", async () => {
  const name = `Web${String.fromCodePoint(0x2028)}site`
  assert.equal((await fakeApps({ boards: [ { id: "b1", name } ] }, { timeout: 2_000 }).fizzy.read(boards))[0].name, name)
})

test("reads an answer that comes in pieces, and the letters they cut in two", async () => {
  const name = "€".repeat(100_000)
  const [ board ] = await fakeApps({ boards: [ { id: "b1", name } ] }, { timeout: 5_000 }).fizzy.read(boards)
  assert.ok(board.name === name)
})

test("a tool that isn't there is an error with the words of the server", async () => {
  await assert.rejects(fakeApps().fizzy.read((call) => call("fizzy_nothing", {})), /no tool fizzy_nothing/)
})

test("a tool that says it failed is an error with its words", async () => {
  await assert.rejects(fakeApps().fizzy.read((call) => call("fizzy_boards", { action: "get_board", params: { board_id: "no" } })), /404/)
})

test("a server that stops halfway is an error with what it said", async () => {
  await assert.rejects(fakeApps({ stops: true }).fizzy.read(boards), /stopped \(3\): fake fizzy is up/)
})

test("after that, asking it again fails without waiting", { timeout: 5_000 }, async () => {
  await assert.rejects(fakeApps({ stops: true }).fizzy.read((call) => boards(call).catch(() => boards(call))), /stopped \(3\)/)
})

test("a server is told to stop, and has the time to", { timeout: 5_000 }, async () => {
  const apps = fakeApps()
  await apps.fizzy.read(boards)
  while (!apps.stopped()) await setTimeout(50)
})

test("a server that never answers is an error too", async () => {
  await assert.rejects(fakeApps({ silent: true }, { timeout: 700 }).fizzy.read(boards), /No answer in 0.7 seconds/)
})

test("a command that isn't there fails without waiting", { timeout: 5_000 }, async () => {
  await assert.rejects(mcpServer([ "flint-nowhere" ])(boards), /ENOENT/)
})

test("a line that is only null is not a message", async () => {
  assert.equal(await server(`say("null\\n" + answer("ok"))`)(boards), "ok")
})

test("reads a very big answer that comes in halves, with another message in front", async () => {
  const work = server(`
    const bytes = Buffer.from('{"method":"ping"}\\n' + answer("è€".repeat(2_000_000)))
    say(bytes.subarray(0, 1_001)); setTimeout(() => say(bytes.subarray(1_001)), 100)`)
  assert.equal(await work(boards), "è€".repeat(2_000_000))
})

const server = (whenCalled) => mcpServer([ process.execPath, "-e", `
  const say = (bytes) => process.stdout.write(bytes)
  require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
    const { id, method } = JSON.parse(line)
    const answer = (content) => JSON.stringify({ id, result: { content: [ { type: "text", text: JSON.stringify(content) } ] } }) + "\\n"
    if (method === "initialize") say(answer({}))
    if (method === "tools/call") { ${whenCalled} }
  })` ], { timeout: 8_000 })
