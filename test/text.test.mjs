import { test } from "node:test"
import assert from "node:assert/strict"
import * as text from "../bot/text.mjs"

const { html, link } = text

test("what the AI writes can't become markup of its own", () => {
  assert.equal(html('<img src=x onerror="alert(1)"> & <b>'), "<p>&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &lt;b&gt;</p>")
})

test("paragraphs, lists, headings and bold", () => {
  assert.equal(
    html("## Why\nFirst line\nsecond **bold**\n\n- one\n- two\n1. first"),
    "<p><strong>Why</strong><br>First line<br>second <strong>bold</strong></p><ul><li>one</li><li>two</li></ul><ol><li>first</li></ol>"
  )
})

test("a list between two lines of text, and bold more than once", () => {
  assert.equal(html("Here:\n- one\nMore?"), "<p>Here:</p><ul><li>one</li></ul><p>More?</p>")
  assert.equal(html("# **Title**\n**one** and **two**"), "<p><strong>Title</strong><br><strong>one</strong> and <strong>two</strong></p>")
})

test("the numbers of a list survive a list inside it and empty lines", () => {
  assert.equal(
    html("1. One\n   - inside\n   - again\n2. Two\n\n3. Three\n   1. below"),
    "<ol><li>One<ul><li>inside</li><li>again</li></ul></li><li>Two</li><li>Three<ol><li>below</li></ol></li></ol>"
  )
  assert.equal(html("  - indented\n  - too"), "<ul><li>indented</li><li>too</li></ul>")
})

test("a number that doesn't follow the ones before it stays as it was written", () => {
  assert.equal(html("3. third\n4. fourth\n\n24. Dezember"), "<p>3. third<br>4. fourth</p><p>24. Dezember</p>")
  assert.equal(html("1. one\n\nmeanwhile\n\n2. two"), "<ol><li>one</li></ol><p>meanwhile</p><p>2. two</p>")
})

test("only web addresses become links", () => {
  assert.equal(link('http://a.test/"x', "<a>"), '<a href="http://a.test/&quot;x">&lt;a&gt;</a>')
  assert.equal(link("javascript:alert(1)", "here"), "here")
  assert.equal(link("javascript:alert(1)//http://a.test", "here"), "here")
})

test("a list inside a list inside a list keeps its place", () => {
  assert.equal(html("- a\n  - b\n    - c\n- d"), "<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>")
})

// How Writebook reads a page: Redcarpet with the options in its lib/rails_ext/action_text_markdown.rb.
test("a page says what the room was shown", () => {
  for (const [ body, page ] of [
    [ "**Who:** Anna\n**When:** today", "**Who:** Anna  \n**When:** today" ],          // Two lines, not one
    [ "To do:\n1) one\n2) two\nThat's all", "To do:\n\n1. one\n2. two\n\nThat's all" ],
    [ "• one\n• two", "- one\n- two" ],
    [ "## Return **in** **progress", "## Return in progress" ],
    [ "1. One\n- inside\n2. Two", "1. One\n\n- inside\n\n2\\. Two" ],                   // It would become 3
    [ "3. third\n4. fourth", "3\\. third  \n4\\. fourth" ],                            // And these 1 and 2
    [ "- a\n  1. b\n     - c\n- d", "- a\n    1. b\n        - c\n- d" ],
    [ "#12 price list\n+ 5 € shipping\n> 3 pieces\n---", "\\#12 price list  \n\\+ 5 € shipping  \n\\> 3 pieces  \n\\---" ],
    [ "rock'n'**roll** (**new**)", "rock'n'<strong>roll</strong> (**new**)" ],              // No bold after an apostrophe
    [ "For <customer name> <!-- urgent --> &copy; ![x](https://a.test/x_y)", "For \\<customer name> \\<!-- urgent --> \\&copy; !\\[x](https://a.test/x_y)" ],
    [ "[1]: https://a.test/_a_\n_a_ *b* ~~c~~ `d`", "\\[1]: https://a.test/_a_  \n\\_a_ \\*b* \\~\\~c\\~\\~ \\`d\\`" ],
    [ "| a | b |\n|---|---|", "\\| a | b |  \n\\|---|---|" ],
    [ "__init__.py, #_a_", "\\_\\_init_\\_.py, #\\_a_" ],
    [ "## Today\n\nprice_list_2026.pdf, 5 * 3 = 15 €, -5%, R&D, anna_b@a.test, C:\\Prices", undefined ]  // As it is
  ]) assert.equal(text.markdown(body), page ?? body)
})
