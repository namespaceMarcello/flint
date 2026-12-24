// Turns on the three apps and the bot, and opens the apps already signed in. Closing the window turns everything off.
//   node start.mjs [name]                 the name is only for the first time: it's the person you'll be
//   node start.mjs [name] --start-over    deletes everything in the three apps, and makes a new shop

import { spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { connect, createServer } from "node:net"
import { setTimeout } from "node:timers/promises"
import { ADDRESSES, PORT } from "./bot/apps.mjs"
import { hasData, isClaudeReady, isDockerOn, rails, setUp, turnOn } from "./setup.mjs"

// The chat comes last, so it's the one left in front.
const PEOPLE = { fizzy: "Identity", writebook: "User", campfire: "User" }

const startsOver = process.argv.includes("--start-over")
const name = process.argv.slice(2).find((word) => !word.startsWith("--")) ?? "Anna"

process.chdir(import.meta.dirname)

// Closing the window of a second bot would turn off the apps of the first. The bot takes its own port only when
// everything is on, which can be minutes from now, so another port is taken at once and kept.
await once(createServer().listen(PORT + 9, "127.0.0.1"), "listening")
  .catch(() => giveUp("Flint is already on, or starting, in another window."))
if (await isTaken(PORT)) giveUp(`Another program is using port ${PORT}, which Flint needs.`)
console.log("Checking that Docker and Claude Code are ready…")
if (!await isDockerOn()) giveUp("Docker is off. Start it, wait until it's ready and try again.")
// Not when starting over: what is set here would win over the new keys.
if (!startsOver && existsSync(".env")) process.loadEnvFile(".env")
if (!await isClaudeReady()) {
  giveUp("Flint thinks with Claude Code, and it isn't installed here, or isn't signed in. Get it with its own installer from " +
    "https://claude.com/claude-code, run claude once to sign in, and try again.")
}

// The keys to what is in the apps are in .env. Without them it can't be used, but deleting it is for whoever owns it to say,
// unless it was left half made, as when the PC goes off during the preparation.
if (!startsOver && !existsSync(".env") && !existsSync(".preparing") && await hasData()) {
  giveUp("The three apps already have data, but .env, the file with their keys, is missing. Put it back, or delete " +
    "everything and start over with: node start.mjs --start-over")
}

for (const signal of [ "SIGINT", "SIGTERM", "SIGHUP" ]) process.once(signal, () => turnOff())

try {
  if (startsOver || !existsSync(".env")) {
    console.log("Setting up Campfire, Fizzy and Writebook from scratch. It takes a couple of minutes…")
    await setUp(name)
    process.loadEnvFile(".env")
  } else {
    console.log("Starting Campfire, Fizzy and Writebook…")
    await turnOn()
  }

  const { watch } = await import("./bot/server.mjs")
  const [ links ] = await Promise.all([ Promise.all(Object.keys(PEOPLE).map(signInLink)), botRooms().then(watch) ])
  for (const link of links) {
    open(link)
    await setTimeout(1_000)
  }
  console.log("Everything is on. To turn it off, close this window.")
} catch ({ message }) {
  console.log(`Something didn't start: ${message}\n\nTry again. If it keeps happening, restart Docker.`)
  turnOff(1)
}

async function signInLink(app) {
  const id = await rails(app, `puts ${PEOPLE[app]}.first.transfer_id`)
  return `${ADDRESSES[app]}/session/transfers/${encodeURIComponent(id.split(/\r?\n/).at(-1))}`
}

// Campfire doesn't tell a bot which rooms it's in. The pings aren't here, because it sends everything said there.
async function botRooms() {
  const rooms = await rails("campfire", 'puts User.active_bots.find_by!(name: "Flint").rooms.without_directs.select(:id, :name).to_json')
  return JSON.parse(rooms.split(/\r?\n/).at(-1))
}

// The link signs in whoever opens it, so it's shown only when nothing here can open it.
function open(url) {
  const [ command, ...args ] = { win32: [ "rundll32", "url.dll,FileProtocolHandler" ], darwin: [ "open" ] }[process.platform] ?? [ "xdg-open" ]
  spawn(command, [ ...args, url ], { detached: true, stdio: "ignore" }).on("error", () => console.log(`Open ${url}`)).unref()
}

function isTaken(port) {
  return new Promise((resolve) => {
    connect(port, "127.0.0.1").on("connect", () => resolve(true)).on("error", () => resolve(false))
  })
}

function giveUp(why) {
  console.log(why)
  process.exit(1)
}

// The preparation writes .env when it's done. One that stops before leaves nothing behind, so the next starts clean.
function turnOff(code) {
  const how = existsSync(".env") ? [ "stop" ] : [ "down", "--volumes" ]
  spawn("docker", [ "compose", ...how ], { detached: true, stdio: "ignore", windowsHide: true }).unref()
  process.exit(code)
}
