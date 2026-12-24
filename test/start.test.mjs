import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// A docker that is on and has the data of the three apps, and stops at the first thing it's told to do with it. It's also
// a Claude Code, signed in or not.
const docker = `
  const [ command ] = process.argv.slice(1)
  if (command === "volume") console.log("flint_campfire")
  else if (command === "auth") process.exit(Number(process.env.SIGNED_OUT ?? 0))
  else if (command !== "info") { console.error("no"); process.exit(1) }`
const spy = `
  import child_process from "node:child_process"
  import { syncBuiltinESMExports } from "node:module"
  const { spawn } = child_process
  child_process.spawn = (command, args, options) => spawn(process.execPath, [ "-e", ${JSON.stringify(docker)}, ...args ], { ...options, cwd: ".." })
  syncBuiltinESMExports()`

// Starts a copy of Flint, on ports of its own, that finds these files. Tells what it said and which of the two it left.
function start(files, ...words) {
  const folder = mkdtempSync(join(tmpdir(), "flint-"))
  for (const name of [ "start.mjs", "setup.mjs" ]) cpSync(join(import.meta.dirname, "..", name), join(folder, name))
  mkdirSync(join(folder, "bot"))
  writeFileSync(join(folder, "bot", "apps.mjs"), "export const PORT = 4880, ADDRESSES = {}, cli = () => [], numeric = String")
  for (const name of files) writeFileSync(join(folder, name), "")

  const { stdout } = spawnSync(process.execPath,
    [ "--import", "data:text/javascript," + encodeURIComponent(spy), join(folder, "start.mjs"), ...words ], { encoding: "utf8" })
  const left = [ ".env", ".preparing" ].filter((name) => existsSync(join(folder, name)))
  rmSync(folder, { recursive: true, force: true })
  return [ stdout, left ]
}

test("without the keys, the data in the apps is left alone", () => {
  const [ said, left ] = start([])
  assert.match(said, /the file with their keys, is missing/)
  assert.deepEqual(left, [])
})

test("without Claude Code it stops before preparing or deleting anything", () => {
  process.env.SIGNED_OUT = 1
  const [ said, left ] = start([ ".env" ], "--start-over")
  delete process.env.SIGNED_OUT
  assert.match(said, /isn't signed in/)
  assert.deepEqual(left, [ ".env" ])
})

test("a preparation cut in the middle, as when the PC goes off, starts again by itself", () => {
  const [ said, left ] = start([ ".preparing" ])
  assert.match(said, /Setting up Campfire/)
  assert.deepEqual(left, [ ".preparing" ])
})

test("starting over can be cut too, and the keys to what is being deleted are gone", () => {
  assert.deepEqual(start([ ".env" ], "--start-over")[1], [ ".preparing" ])
})
