import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { mcpServer } from "../../bot/mcp.mjs"

const server = fileURLToPath(new URL("mcp-server.mjs", import.meta.url))

export const STATE = {
  boards: [ { id: "b1", name: "Website" }, { id: "b2", name: "App" } ],
  cards: [],
  books: [ { id: 4, title: "Handbook", pages: [
    { id: 11, title: "Refunds", markdown: "Refunds arrive within 14 days.", edits: 0 },
    { id: 12, title: "Decisions", markdown: "## December 3\n\nWe use SQLite.\n", edits: 0 },
    { id: 13, title: "Part one", type: "section", markdown: "", edits: 0 }
  ] } ]
}

const folders = []
process.on("exit", () => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })))

export function fakeApps(changes = {}, options) {
  const folder = mkdtempSync(join(tmpdir(), "flint-")), file = join(folder, "state.json")
  folders.push(folder)
  writeFileSync(file, JSON.stringify({ ...STATE, ...changes }))
  const app = (name, ...flags) => mcpServer([ process.execPath, server, name, file, ...flags ], options)

  return {
    state: () => JSON.parse(readFileSync(file, "utf8")),
    stopped: () => existsSync(`${file}.stopped`),
    fizzy: { read: app("fizzy"), write: app("fizzy", "--writes") },
    writebook: { read: app("writebook"), write: app("writebook", "--writes") }
  }
}
