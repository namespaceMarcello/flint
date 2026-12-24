import { test } from "node:test"
import assert from "node:assert/strict"
import { createHands } from "../bot/hands.mjs"
import { fakeApps } from "./fakes/state.mjs"

const source = { url: "http://campfire.localhost:4301/rooms/1/@5", label: "From Campfire, requested by [Anna] <b>" }

test("the person confirms the destination the apps name, not the one the AI names", async () => {
  const checked = await createHands(fakeApps()).check(
    { kind: "create_card", board_id: "b2", board: "Website", title: " Title ", body: "Text", book_id: null, delete: true }
  )
  assert.deepEqual(checked, { kind: "create_card", board_id: "b2", title: "Title", body: "Text", board: "App" })
})

test("names the board also when it has so many cards that they come in pages", async () => {
  const { check } = createHands(fakeApps({ paged: true }))
  assert.equal((await check({ kind: "create_card", board_id: "b1", title: "T", body: "B" })).board, "Website")
})

test("refuses a proposal it can't show or write", async () => {
  const { check } = createHands(fakeApps())
  const card = { kind: "create_card", board_id: "b1", title: "T", body: "B" }

  await assert.rejects(check({ ...card, kind: "delete_card" }), /Unknown proposal/)
  await assert.rejects(check({ ...card, kind: "constructor" }), /Unknown proposal/)
  await assert.rejects(check({ ...card, title: null }), /no title/)
  await assert.rejects(check({ ...card, body: "  " }), /no body/)
  await assert.rejects(check({ ...card, title: "x".repeat(201) }), /too long/)
  await assert.rejects(check({ ...card, body: "x".repeat(20_001) }), /too long/)
  await assert.rejects(check({ ...card, board_id: "b9" }), /404/)
  await assert.rejects(check({ kind: "append_to_page", book_id: 4, page_id: 13, body: "B" }), /no page 13/)

  const nameless = createHands(fakeApps({ boards: [ { id: "b1" } ] }))
  await assert.rejects(nameless.check(card), /name/)
})

test("creates the card with the way back to the discussion", async () => {
  const apps = fakeApps()
  const written = await createHands(apps).write({ kind: "create_card", board_id: "b1", title: "T", body: "One <two>", source })

  assert.deepEqual(written, { title: "T", url: "http://fizzy.localhost:4302/1/cards/1" })
  assert.equal(apps.state().cards[0].description,
    '<p>One &lt;two&gt;</p><p><a href="http://campfire.localhost:4301/rooms/1/@5">From Campfire, requested by [Anna] &lt;b&gt;</a></p>')
})

test("adds a page and gives its address", async () => {
  const apps = fakeApps(), hands = createHands(apps)
  const proposal = await hands.check({ kind: "create_page", book_id: 4, title: "New", body: "Text" })
  assert.equal(proposal.book, "Handbook")

  assert.equal((await hands.write({ ...proposal, source })).url, "http://localhost:4303/4/book/1003/page")
  assert.equal(apps.state().books[0].pages.at(-1).markdown,
    "# New\n\nText\n\n[From Campfire, requested by Anna b](http://campfire.localhost:4301/rooms/1/@5)\n")

  await hands.write({ ...proposal, body: "# New\n\nText", source })
  assert.ok(apps.state().books[0].pages.at(-1).markdown.startsWith("# New\n\nText\n"))
})

test("nothing hides behind the odd ways of ending a line, and a name brings none of its own", async () => {
  const apps = fakeApps(), hands = createHands(apps)
  for (const end of [ 0x2028, 0x2029, 13 ].map((code) => String.fromCodePoint(code))) {
    const { body } = await hands.check({ kind: "create_page", book_id: 4, title: "T", body: `- Refund${end}Fee` })
    assert.equal(body, "- Refund\nFee")
  }

  await hands.write({ kind: "create_page", book_id: 4, title: "T", body: "B", source: { ...source, label: "Eva\n\n## Sconti" } })
  assert.match(apps.state().books[0].pages.at(-1).markdown, /\[Eva ## Sconti\]/)
})

test("a page keeps every word the room was shown, and takes no markup from it", async () => {
  const apps = fakeApps(), hands = createHands(apps)
  const body = 'Quote for <customer name>\n<iframe src="https://a.test"></iframe>\n![](https://a.test/x.png)'

  for (const place of [ { kind: "append_to_page", page_id: 12 }, { kind: "create_page", title: "Bozza <1>" } ]) {
    await hands.write({ ...await hands.check({ book_id: 4, body, ...place }), source })
  }
  for (const { markdown } of [ page(apps, 12), apps.state().books[0].pages.at(-1) ]) {
    assert.match(markdown, /Quote for \\<customer name>/)
    assert.doesNotMatch(markdown, /(?<!\\)<|!\[/)
  }
})

test("a page always has the title the room was shown, on one line", async () => {
  const apps = fakeApps(), hands = createHands(apps)
  const proposal = await hands.check({ kind: "create_page", book_id: 4, title: "Christmas\nhours", body: "# Workshop\n\nClosed" })
  await hands.write({ ...proposal, source })

  assert.equal(proposal.title, "Christmas hours")
  assert.ok(apps.state().books[0].pages.at(-1).markdown.startsWith("# Christmas hours\n\n# Workshop\n\nClosed\n"))
})

test("a page whose address can't be found is still a page written", async () => {
  const apps = fakeApps({ lost: true })
  const written = await createHands(apps).write({ kind: "create_page", book_id: 4, title: "New", body: "Text", source })
  assert.deepEqual(written, { title: "New", url: undefined })
  assert.equal(apps.state().books[0].pages.length, 4)
})

test("adds to the end of a page and leaves every word that was there", async () => {
  const apps = fakeApps(), hands = createHands(apps)

  for (const [ page_id, title, gap ] of [ [ 12, "Decisions", "\n" ], [ 11, "Refunds", "\n\n" ] ]) {
    const { markdown: before } = page(apps, page_id)
    const proposal = await hands.check({ kind: "append_to_page", book_id: 4, page_id, body: "## Today\n\nHere we go." })
    assert.deepEqual([ proposal.book, proposal.page ], [ "Handbook", title ])

    assert.deepEqual(await hands.write({ ...proposal, source }), { title, url: `http://localhost:4303/4/book/${page_id}/page` })
    const after = page(apps, page_id)
    assert.equal(after.title, title)
    assert.ok(after.markdown.startsWith(`${before}${gap}## Today\n\nHere we go.\n\n[From Campfire`), after.markdown)
  }
})

test("an empty page starts with what is added", async () => {
  const apps = fakeApps({ books: [ { id: 4, title: "Handbook", pages: [ { id: 14, title: "Empty", markdown: "", edits: 0 } ] } ] })
  await createHands(apps).write({ kind: "append_to_page", book_id: 4, page_id: 14, body: "Primo.", source })
  assert.match(page(apps, 14).markdown, /^Primo\./)
})

test("doesn't write over an edit made in the meantime", async () => {
  const apps = fakeApps({ busy: true })
  const append = createHands(apps).write({ kind: "append_to_page", book_id: 4, page_id: 12, body: "B", source })

  await assert.rejects(append, /changed since it was read/)
  assert.deepEqual(apps.state().books, fakeApps().state().books)
})

const page = (apps, page_id) => apps.state().books[0].pages.find(({ id }) => id === page_id)
