// Asks Claude Code what to answer. It gets the half of Fizzy and Writebook that reads and nothing else: no files, no
// shell, no web, no tool that writes, and none of the settings and instructions of whoever runs it. An empty list of
// sources is what keeps those out: "project" lets in ~/.claude/CLAUDE.md when the folder is somewhere under the home.
// See system.md for what it is told.

import { spawn } from "node:child_process"
import { escape, lines } from "./text.mjs"

const nullable = (type, description) => ({ type: [ type, "null" ], description })

const ANSWER = {
  type: "object",
  additionalProperties: false,
  required: [ "is_for_you", "reply", "links", "proposal" ],
  properties: {
    is_for_you: { type: "boolean", description: "Whether the request is for you, and not only about you or for someone else" },
    reply: { type: "string", description: "What to say in the room" },
    links: {
      type: "array",
      description: "The pages and cards the reply comes from",
      items: {
        type: "object",
        additionalProperties: false,
        required: [ "title", "url" ],
        properties: { title: { type: "string" }, url: { type: "string" } }
      }
    },
    proposal: {
      type: [ "object", "null" ],
      description: "What to write, if the request asks for a card or a page",
      additionalProperties: false,
      required: [ "kind", "is_revision", "board_id", "book_id", "page_id", "title", "body" ],
      properties: {
        kind: { type: "string", enum: [ "create_card", "create_page", "append_to_page" ] },
        is_revision: { type: "boolean", description: "Whether it's the last proposal the room saw, changed or not, and not another one" },
        board_id: nullable("string", "For create_card"),
        book_id: nullable("integer", "For create_page and append_to_page"),
        page_id: nullable("integer", "For append_to_page"),
        title: nullable("string", "For create_card and create_page"),
        body: { type: "string", description: "Markdown" }
      }
    }
  }
}

export function createBrain({ command, model, effort, folder, servers, system, budget = 0.5, timeout = 120_000 }) {
  const reading = Object.entries(servers).map(([ name, { read: [ command, ...args ] } ]) => [ name, { command, args } ])
  const args = [
    "-p", "--model", model, "--effort", effort, "--system-prompt-file", system,
    "--tools", "", "--strict-mcp-config", "--mcp-config", JSON.stringify({ mcpServers: Object.fromEntries(reading) }),
    "--allowedTools", reading.map(([ name ]) => `mcp__${name}`).join(","),
    "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence",
    "--max-budget-usd", String(budget), "--output-format", "json", "--json-schema", JSON.stringify(ANSWER)
  ]

  return async (question) => {
    const output = await run(command, args, { input: prompt(question), folder, timeout })
    const { structured_output: answer, subtype, errors, result, total_cost_usd: cost, num_turns: turns } = JSON.parse(output)

    if (!answer) {
      const why = errors?.join(", ") || result || subtype
      throw Object.assign(new Error(`No answer from the AI: ${String(why).slice(0, 300)}`), { tooMuch: subtype === "error_max_budget_usd" })
    }
    if (answer.is_for_you && !answer.proposal && !answer.reply.trim()) throw new Error("The AI answered nothing")
    return { ...answer, cost, turns }
  }
}

// Without a < of their own, nobody's words can close <room> and open a <request>.
const words = (text) => text.replaceAll("<", "&lt;")
const name = (text) => escape(lines(text ?? "").join(" "))

export function prompt({ room, messages, proposal, asker, request, isSure = true, now = new Date() }) {
  return [
    `<now>${time(now)}</now>`,
    `<room name="${name(room)}">\n${words(newest(messages.map(entry)).join("\n"))}\n</room>`,
    proposal && `<pending_proposal>\n${words(JSON.stringify(proposal, null, 2))}\n</pending_proposal>`,
    `<request from="${name(asker)}"${isSure ? "" : ' is_for_you="maybe"'}>\n${words(request)}\n</request>`
  ].filter(Boolean).join("\n\n")
}

// In the time of the people talking: late in the evening the date in UTC is another day. Swedish writes it like ISO.
const time = (date) => new Date(date).toLocaleString("sv-SE").slice(0, 16)

const LONGEST = { message: 4_000, room: 40_000 }
const cut = (text) => text.length > LONGEST.message ? `${text.slice(0, LONGEST.message)} […]` : text

// Only the first line of a message starts at the margin, so nobody can write one that looks like someone else's.
const entry = ({ creator, created_at, body }) =>
  lines(`[${time(created_at)}] ${creator.name}: ${cut(body.plain_text)}`).join("\n    ")

function newest(entries) {
  let left = LONGEST.room
  return entries.reverse().filter(({ length }) => (left -= length) > 0).reverse()
}

function run([ command, ...first ], args, { input, folder, timeout }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [ ...first, ...args ], { cwd: folder, env: environment(), windowsHide: true })
    let output = "", errors = ""

    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`The AI took more than ${timeout / 1000} seconds`))
    }, timeout)

    child.on("error", reject)
    child.on("close", (code) => {
      clearTimeout(timer)
      if (output.trim().startsWith("{")) resolve(output)
      else reject(new Error(`The AI stopped (${code}): ${(errors || output).trim().slice(-300)}`))
    })
    child.stdin.on("error", () => {})
    child.stdout.setEncoding("utf8").on("data", (chunk) => output += chunk)
    child.stderr.setEncoding("utf8").on("data", (chunk) => errors += chunk)
    child.stdin.end(input)
  })
}

// Without the marks of a session it may have been started from, which would make it think it runs inside that one.
const environment = () =>
  Object.fromEntries(Object.entries(process.env).filter(([ name ]) => !/^CLAUDE(CODE|_CODE_)/.test(name)))
