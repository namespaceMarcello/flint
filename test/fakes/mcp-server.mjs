// A stand-in for `fizzy mcp` and `writebook mcp`: same tools and same shapes, on a JSON file instead of an app.
//   node mcp-server.mjs fizzy|writebook state.json [--writes]

import { createInterface } from "node:readline"
import { readFileSync, writeFileSync } from "node:fs"

const [ app, file, ...flags ] = process.argv.slice(2)
const state = JSON.parse(readFileSync(file, "utf8"))
const save = () => writeFileSync(file, JSON.stringify(state, null, 2))
const mark = (page) => `${page.title}|${page.markdown}`.length + ":" + page.edits
const integer = { type: "integer" }, string = { type: "string" }

const book = (id) => state.books.find((book) => book.id === id) ?? fail(`there is no book ${JSON.stringify(id)}`)
const page = (input) => book(input.book_id).pages.find(({ id }) => id === input.page_id) ?? fail(`no page ${JSON.stringify(input.page_id)}`)
const url = (id, leaf) => `http://localhost:4303/${id}/book${leaf ? `/${leaf.id}/page` : ""}`
const fail = (message) => { throw new Error(message) }

const gateway = (actions) => ({
  schema: { type: "object", required: [ "action" ], properties: { action: { type: "string", enum: Object.keys(actions) }, params: { type: "object" } } },
  description: `Gateway tool: call with {"action": "...", "params": {...}}. Actions: ${Object.keys(actions).join(", ")}`,
  run: ({ action, params = {} }) => (actions[action] ?? fail(`unknown action ${action}`))(params)
})

const tools = {
  fizzy: {
    fizzy_boards: gateway({
      list_boards: () => state.boards,
      get_board({ board_id }) {
        const board = state.boards.find(({ id }) => id === board_id) ?? fail("fizzy returned 404 Not Found: board")
        return state.paged ? { data: board, next_page: 2 } : board // With more than fifteen open cards
      }
    }),
    fizzy_cards: gateway({
      list_cards: () => state.cards,
      get_card: ({ card_number }) => state.cards.find(({ number }) => String(number) === String(card_number)) ?? fail("fizzy returned 404 Not Found: card"),
      ...flags.includes("--writes") && {
        create_card({ board_id, title, description }) {
          const number = state.cards.length + 1
          const card = { number, title, description, board_id, url: `http://fizzy.localhost:4302/1/cards/${number}` }
          state.cards.push(card)
          save()
          return card
        }
      }
    })
  },
  writebook: {
    list_books: { description: "List the books you can read", schema: { type: "object", properties: {} },
      run: () => state.books.map(({ id, title }) => ({ id, title, author: "", url: url(id) })) },
    book_contents: { description: "List a book's pages, in order, with their ids", schema: { type: "object", required: [ "book_id" ], properties: { book_id: integer } },
      run: ({ book_id }) => state.lost ? fail("lost") : ({ title: book(book_id).title, url: url(book_id), leaves: book(book_id).pages.map((leaf) => ({ id: leaf.id, type: leaf.type ?? "page", title: leaf.title, url: url(book_id, leaf) })) }) },
    read_page: { description: "Read one page as Markdown", schema: { type: "object", required: [ "book_id", "page_id" ], properties: { book_id: integer, page_id: integer } },
      run: (input) => ({ id: page(input).id, type: "page", title: page(input).title, markdown: page(input).markdown, fingerprint: mark(page(input)) }) },
    search: { description: "Search every book you can read", schema: { type: "object", required: [ "query" ], properties: { query: string } },
      run: ({ query }) => state.books.flatMap((book) => book.pages.filter(({ title, markdown }) => query.toLowerCase().split(/\s+/).some((word) => `${title} ${markdown}`.toLowerCase().includes(word)))
        .map((leaf) => ({ book: book.title, title: leaf.title, url: url(book.id, leaf), snippet: leaf.markdown.slice(0, 120) }))) },
    ...flags.includes("--writes") && {
      create_page: { description: "Add a page to the end of a book", schema: { type: "object", required: [ "book_id", "title", "markdown" ], properties: { book_id: integer, title: string, markdown: string } },
        run({ book_id, title, markdown }) {
          const created = { id: 1000 + book(book_id).pages.length, title, markdown, edits: 0 }
          book(book_id).pages.push(created)
          save()
          return { id: created.id, fingerprint: mark(created) }
        } },
      update_page: { description: "Change a page", schema: { type: "object", required: [ "book_id", "page_id", "fingerprint" ], properties: { book_id: integer, page_id: integer, fingerprint: string, title: string, markdown: string } },
        run(input) {
          const changed = page(input)
          if (state.busy || input.fingerprint !== mark(changed)) fail(`page ${changed.id} changed since it was read, so nothing was changed`)
          Object.assign(changed, { title: input.title ?? "Untitled", markdown: input.markdown }) // As Writebook does
          changed.edits++
          save()
          return { id: changed.id, fingerprint: mark(changed) }
        } }
    }
  }
}[app]

const answers = {
  initialize: () => ({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: app, version: "0" } }),
  "tools/list": () => ({ tools: Object.entries(tools).map(([ name, { description, schema } ]) => ({ name, description, inputSchema: schema })) }),
  "tools/call": ({ name, arguments: input }) => {
    try {
      return { content: [ { type: "text", text: JSON.stringify((tools[name] ?? fail(`no tool ${name}`)).run(input ?? {})) } ] }
    } catch ({ message }) {
      return { content: [ { type: "text", text: message } ], isError: true }
    }
  }
}

let ready = false
console.error(`fake ${app} is up`)
console.log("Not every line is a message")
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line)
  console.log(JSON.stringify({ jsonrpc: "2.0", id, method: "ping" })) // A server may ask things too, with ids of its own
  ready ||= method === "notifications/initialized" // No tool before that, says the protocol
  if (method === "tools/call" && !(ready && tools[params.name])) return console.log(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32602, message: `no tool ${params.name}` } }))
  if (state.silent && method === "tools/call") return
  if (state.stops && method === "tools/call") process.exit(3)
  if (id !== undefined) console.log(JSON.stringify({ jsonrpc: "2.0", id, result: answers[method]?.(params) ?? {} }))
}).on("close", () => writeFileSync(`${file}.stopped`, ""))
