// The first time: makes the secrets, fills the three apps with a small shop, and signs the bot in to each.
// start.mjs runs it when there is nothing yet, or when asked to start over: whatever was in the apps is deleted.

import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { ADDRESSES, PORT, cli, numeric } from "./bot/apps.mjs"

export async function setUp(person) {
  const [ CAMPFIRE_SECRET, FIZZY_SECRET, WRITEBOOK_SECRET, WEBHOOK_SECRET ] = Array.from({ length: 4 }, () => randomBytes(32).toString("hex"))
  const settings = { CAMPFIRE_SECRET, FIZZY_SECRET, WRITEBOOK_SECRET, WEBHOOK_SECRET }
  Object.assign(process.env, settings)

  // Until .env is back, what is in the apps is half made and nobody's: a start that finds .preparing may delete it. The two
  // are never there together, so losing the keys later can't look like this.
  rmSync(".env", { force: true })
  writeFileSync(".preparing", "")
  await run([ "docker", "compose", "down", "--volumes" ])
  await turnOn()

  const webhook = `http://host.docker.internal:${PORT}/campfire/${WEBHOOK_SECRET}`
  const [ key ] = await seed("campfire", 1, { PERSON: person, WEBHOOK_URL: webhook })
  const [ fizzyReads, fizzyWrites ] = await seed("fizzy", 2, { PERSON: person })
  const [ writebookReads ] = await seed("writebook", 1, { PERSON: person })

  await run([ "docker", "exec", "-u", "0", "flint-cli", "install", "-d", "-o", "1000", "-m", "700", "/home/reader", "/home/writer" ])
  await signInToFizzy("reader", fizzyReads)
  await signInToFizzy("writer", fizzyWrites)
  await run(cli("reader", "writebook", "instance", "add", ADDRESSES.writebook, "--api-token"), { input: writebookReads })
  await signInToWriteInWritebook()

  settings.CAMPFIRE_KEY = key
  rmSync(".preparing")
  writeFileSync(".env", Object.entries(settings).map(([ name, value ]) => `${name}=${value}\n`).join(""))
}

export const isDockerOn = () => run([ "docker", "info" ]).then(() => true, () => false)

// Installed, and signed in.
export const isClaudeReady = () => run([ process.env.CLAUDE ?? "claude", "auth", "status" ]).then(() => true, () => false)

export const hasData = async () =>
  await run([ "docker", "volume", "ls", "--quiet", "--filter", "label=com.docker.compose.project=flint" ]) !== ""

// What a window just closed is turning off has to finish first, or it stays off. Stopping everything also brings back the
// command lines: they live in Writebook's network, and lose it if Writebook alone starts again.
export async function turnOn() {
  await run([ "docker", "compose", "stop" ])
  await run([ "docker", "compose", "up", "--detach", "--quiet-pull" ])
  await Promise.all(Object.values(ADDRESSES).map(answers))
}

export const rails = async (app, code, env = {}) =>
  run([ "docker", "exec", "-i", ...Object.entries(env).flatMap((pair) => [ "-e", pair.join("=") ]), `flint-${app}`, "bin/rails", "runner", "-" ], { input: code })

// Seeds print what the bot needs on their last lines.
async function seed(app, lines, env) {
  return (await rails(app, readFileSync(`seeds/${app}.rb`), env)).split(/\r?\n/).slice(-lines)
}

const signInToFizzy = (home, token) =>
  run(cli(home, "fizzy", "auth", "login", token, "--profile", "flint", "--account", "1", "--api-url", ADDRESSES.fizzy))

// Only a person can let a program write in Writebook, by opening a link signed in as the bot and approving a code.
// Here the apps are ours and just born, so the approval is given from inside.
async function signInToWriteInWritebook() {
  const add = cli("writer", "writebook", "instance", "add", ADDRESSES.writebook)
  const [ code ] = (await run(add)).match(/\b[A-Z2-9]{4}-[A-Z2-9]{4}\b/)
  const approval = await rails("writebook", `
    grant = Oauth::DeviceGrant.find_pending_by_user_code("${code}")
    grant.approve! User.find_by!(name: "Flint")
    puts grant.formatted_approval_code
  `)
  await run([ ...add, "--code", approval ])
}

async function answers(address) {
  for (const deadline = Date.now() + 180_000; Date.now() < deadline;) {
    const response = await fetch(`${numeric(address)}/up`).catch(() => undefined)
    if (response?.ok) return
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }

  throw new Error(`${address} doesn't answer`)
}

function run([ command, ...args ], { input = "" } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: [ "pipe", "pipe", "pipe" ], windowsHide: true })
    let output = "", errors = ""

    child.stdout.on("data", (chunk) => output += chunk)
    child.stderr.on("data", (chunk) => errors += chunk)
    child.stdin.on("error", () => {})
    child.on("error", reject)
    // The arguments may hold a token, so only the errors are told.
    child.on("close", (code) => code ? reject(new Error(errors.trim() || `${command} stopped (${code})`)) : resolve(output.trim()))
    child.stdin.end(input)
  })
}
