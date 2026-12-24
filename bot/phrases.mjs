// Everything the bot says by itself, as HTML. What the AI says comes in the language of the request.

import { escape, html, link } from "./text.mjs"

export const NAME = "Flint"

const QUESTIONS = {
  create_card: ({ board }) => `Open this card on the <strong>${escape(board)}</strong> board?`,
  create_page: ({ book }) => `Add this page to the book <strong>${escape(book)}</strong>?`,
  append_to_page: ({ book, page, url }) =>
    `Add this at the end of <strong>${link(url, page)}</strong>, in the book <strong>${escape(book)}</strong>?`
}

export const answer = (reply, links) =>
  html(reply) + (links.length ? `<p>${links.map(({ url, title }) => link(url, title)).join("<br>")}</p>` : "")

// With others talking a bare “yes” could be for them, so there the bot has to be called.
export const question = (reply, proposal, isCrowded) =>
  html(reply) +
  `<p>${QUESTIONS[proposal.kind](proposal)}</p>` +
  `<blockquote>${proposal.title ? `<p><strong>${escape(proposal.title)}</strong></p>` : ""}${html(proposal.body)}</blockquote>` +
  (isCrowded
    ? `<p>To confirm, write “${NAME} yes”. Write “${NAME} no” to drop it, or tell me what to change.</p>`
    : "<p>Reply “yes” and I'll do it, “no” and I'll drop it, or tell me what to change.</p>")

export const isThatForMe = (word) => `<p>Is that for me? If so, write “${NAME} ${word}”.</p>`

export const source = (name) => `From a discussion in Campfire, requested by ${name}`

export const written = ({ title, url }) => `<p>Done: ${link(url, title)}</p>`

export function notWritten({ message }) {
  if (/\b403\b/.test(message)) return "<p>I'm not allowed to write there: whoever manages that book or board can let me in. I haven't written anything.</p>"
  if (/changed since it was read/.test(message)) return "<p>Someone just changed the page, so I haven't written anything. Ask me again and I'll start from how it is now.</p>"
  return `<p>I can't tell whether it worked: ${escape(message)}</p><p>Before you ask me again, check that it isn't already there.</p>`
}

export const dropped = "<p>All right, I won't write anything.</p>"

export const tooMuch = "<p>That's too much to read for one answer. Ask me about one board, person or topic at a time.</p>"

export const failed = "<p>Something went wrong and I don't have an answer. Try again in a bit.</p>"
