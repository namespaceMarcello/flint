// A stand-in for `claude -p`: answers with what it was given, or with what the prompt asks for.

import { text } from "node:stream/consumers"

const input = await text(process.stdin)
const heard = { args: process.argv.slice(2), session: process.env.CLAUDECODE ?? process.env.CLAUDE_CODE_ENTRYPOINT ?? null, folder: process.cwd(), input }
const answer = (structured_output, more) => {
  if (more) process.exitCode = 1 // What it says still counts
  console.log(JSON.stringify({ structured_output: structured_output && { is_for_you: true, ...structured_output }, total_cost_usd: 0.01, num_turns: 2, ...more }))
}

if (/be silent/.test(input)) setTimeout(() => {}, 60_000)
else if (/propose/.test(input)) answer({ reply: "", links: [], proposal: { kind: "create_card" } })
else if (/not for you/.test(input)) answer({ is_for_you: false, reply: "", links: [], proposal: null })
else if (/say nothing/.test(input)) answer({ reply: " ", links: [], proposal: null })
else if (/break/.test(input)) answer(undefined, { is_error: true, result: "Out of budget" })
else if (/read too much/.test(input)) answer(undefined, { is_error: true, subtype: "error_max_budget_usd", errors: [ "Reached maximum budget ($0.5)" ] })
else if (/crash/.test(input)) { console.error("no login"); process.exitCode = 1 }
else answer({ reply: JSON.stringify(heard), links: [], proposal: null })
