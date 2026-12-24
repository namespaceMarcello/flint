// The only three things the bot can write: a new card, a new page, something at the end of a page. Nothing here
// deletes, and nothing changes text that is already there. No AI runs here: it proposes, a person says yes, and
// `write` writes what they saw.

import { html, lines, link, markdown } from "./text.mjs"

const LONGEST = { title: 200, body: 20_000 }

export function createHands({ fizzy, writebook }) {
  const kinds = {
    create_card: {
      fields: [ "board_id", "title", "body" ],

      place: ({ board_id }) => fizzy.read(async (call) => {
        const board = await call("fizzy_boards", { action: "get_board", params: { board_id } })
        // A board with many open cards comes a page at a time, inside `data`.
        return { board: (board.data ?? board).name }
      }),

      write: ({ board_id, title, body, source }) => fizzy.write(async (call) => {
        const description = html(body) + `<p>${link(source.url, source.label)}</p>`
        const card = await call("fizzy_cards", { action: "create_card", params: { board_id, title, description } })
        return { title, url: card.url }
      })
    },

    create_page: {
      fields: [ "book_id", "title", "body" ],

      place: ({ book_id }) => writebook.read(async (call) => {
        const book = await call("book_contents", { book_id })
        return { book: book.title }
      }),

      write: ({ book_id, title, body, source }) => writebook.write(async (call) => {
        // Whoever reads a page sees only its text, so the title goes there too.
        const text = lines(body)[0] === `# ${title}` ? body : `# ${title}\n\n${body}`
        const page = await call("create_page", { book_id, title, markdown: signed(text, source) })
        // The page is there by now, so failing to find its address isn't failing to write it.
        const book = await call("book_contents", { book_id }).catch(() => undefined)
        return { title, url: book?.leaves.find(({ id }) => id === page.id)?.url }
      })
    },

    append_to_page: {
      fields: [ "book_id", "page_id", "body" ],

      place: ({ book_id, page_id }) => writebook.read(async (call) => {
        const book = await call("book_contents", { book_id })
        const page = book.leaves.find(({ id, type }) => id === page_id && type === "page")
        if (!page) throw new Error(`There is no page ${page_id} in ${book.title}`)
        return { book: book.title, page: page.title, url: page.url }
      }),

      // Writebook refuses the change when the page isn't the one just read, so nobody's edit is lost. The title goes
      // back with it: a page updated without one becomes “Untitled”.
      write: ({ book_id, page_id, body, url, source }) => writebook.write(async (call) => {
        const { title, markdown, fingerprint } = await call("read_page", { book_id, page_id })
        const gap = !markdown ? "" : markdown.endsWith("\n") ? "\n" : "\n\n"
        await call("update_page", { book_id, page_id, fingerprint, title, markdown: markdown + gap + signed(body, source) })
        return { title, url }
      })
    }
  }

  return {
    // Turns what the AI proposed into what will be written: only the known fields, and the names of the board, book
    // and page as the apps give them, so the person confirms the real destination and not what the AI calls it.
    async check(proposal) {
      const kind = Object.hasOwn(kinds, proposal.kind) && kinds[proposal.kind]
      if (!kind) throw new Error(`Unknown proposal: ${proposal.kind}`)

      const checked = { kind: proposal.kind }
      for (const field of kind.fields) {
        const given = proposal[field]
        const value = typeof given === "string" ? lines(given).join(field === "title" ? " " : "\n").trim() : given
        if (!value) throw new Error(`The proposal has no ${field}`)
        if (value.length > LONGEST[field]) throw new Error(`The ${field} is too long`)
        checked[field] = value
      }

      const place = await kind.place(checked)
      if (!Object.values(place).every(Boolean)) throw new Error("The place to write in has no name")
      return { ...checked, ...place }
    },

    write: (proposal) => kinds[proposal.kind].write(proposal)
  }
}

const signed = (body, { url, label }) => `${markdown(body)}\n\n[${label.replace(/[[\]\\<>]/g, "").replace(/\s+/g, " ")}](${url})\n`
