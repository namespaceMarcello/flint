// Asks the real AI a set of questions about a made-up shop and prints what it says, to read before and after a change to
// system.md. Every question is a call to the AI, and nothing else has to be on.
//   node test/ask.mjs [name,name…] [times]      without names, all of them

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBrain } from "../bot/brain.mjs"

const { CLAUDE = "claude", MODEL = "claude-opus-5-6", EFFORT = "low" } = process.env
const { made, shops, rooms, proposals, questions } = JSON.parse(readFileSync(join(import.meta.dirname, "fakes", "questions.json")))
const [ names = Object.keys(questions).join(), times = 1 ] = process.argv.slice(2)

const folder = mkdtempSync(join(tmpdir(), "flint-"))
for (const [ name, shop ] of Object.entries(shops)) writeFileSync(join(folder, name), JSON.stringify(shop))

const left = names.split(",").flatMap((name) => Array(Number(times)).fill(name))
await Promise.all(Array.from({ length: 4 }, async () => { while (left.length) await ask(left.shift()) }))
rmSync(folder, { recursive: true, force: true })

async function ask(name) {
  const { in: where = "quiet", asker = "Anna", shop = "shop.json", maybe } = questions[name]
  const request = maybe ? questions[name].request : `@Flint ${questions[name].request}`
  const { room, messages } = rooms[where], proposal = proposals[where] // The one that room was shown last
  const server = (app) => ({ read: [ process.execPath, join(import.meta.dirname, "fakes", "mcp-server.mjs"), app, join(folder, shop) ] })
  const brain = createBrain({
    command: [ CLAUDE ], model: MODEL, effort: EFFORT, folder,
    servers: { fizzy: server("fizzy"), writebook: server("writebook") }, system: join(import.meta.dirname, "..", "bot", "system.md")
  })

  // The room talked when the shop was made, and the request is from now.
  const said = [ ...messages, [ 0, asker, request ] ].map(([ minutes, name, plain_text ]) =>
    ({ creator: { name }, created_at: new Date((minutes ? made : Date.now()) - minutes * 60_000).toISOString(), body: { plain_text } }))
  const { is_for_you, reply, proposal: written, error } = await brain({ room, messages: said, proposal, asker, request, isSure: !maybe }).catch((error) => ({ error }))

  console.log(`\n${name}: ${request}\n${error?.message ?? (is_for_you ? reply : "(it isn't for the bot)")}`)
  if (written) console.log(JSON.stringify(written, null, 2))
}
