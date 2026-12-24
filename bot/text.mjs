// What the AI writes reaches Campfire and Fizzy as HTML, and Writebook as Markdown. Both come from the same reading of
// it, so a page says what the room was shown. Only bold, headings, lists, also one inside another, and line breaks are
// recognized. The rest is escaped, so nothing the AI says, or read somewhere, becomes markup of its own.

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }

export const escape = (text) => String(text ?? "").replace(/[&<>"]/g, (character) => ENTITIES[character])

export const link = (url, title) =>
  /^https?:\/\//.test(url) ? `<a href="${escape(url)}">${escape(title)}</a>` : escape(title)

// Some of these are easy to miss: a page can hold them, and a line that ends with one looks whole.
export const lines = (text) => text.split(/\r\n?|[\n\p{Zl}\p{Zp}]/u)

export const html = (text) => read(text).map(asHtml).join("")
export const markdown = (text) => read(text).map(asMarkdown).join("\n\n")

function read(text) {
  const blocks = []
  let open = false // Whether the next line goes on with the paragraph

  for (const line of lines(text)) {
    const [, { length: indent } = "", marker, item] = line.match(/^(\s*)([-*•]|\d+[.)])\s+(.+)/) ?? []
    let level = blocks
    while (level.at(-1)?.items && indent > level.at(-1).indent + 1) level = level.at(-1).items.at(-1).inside
    const kind = /\d/.test(marker) ? "ol" : "ul"
    const goesOn = level.at(-1)?.kind === kind

    // Lists always count from 1, so a number that wouldn't stay the same is left as text.
    if (marker && (kind === "ul" || goesOn || parseInt(marker) === 1)) {
      if (!goesOn) level.push({ kind, indent, items: [] })
      level.at(-1).items.push({ text: item, inside: [] })
      open = false
    } else if (line.trim()) {
      if (!open) blocks.push({ lines: [] })
      blocks.at(-1).lines.push(line.trim())
      open = true
    } else open = false
  }

  return blocks
}

const BOLD = /\*\*(.+?)\*\*/g

function asHtml({ lines, kind, items }) {
  if (lines) return `<p>${lines.map(inHtml).join("<br>")}</p>`
  return `<${kind}>${items.map(({ text, inside }) => `<li>${inHtml(text)}${inside.map(asHtml).join("")}</li>`).join("")}</${kind}>`
}

const inHtml = (text) => escape(text)
  .replace(/^#{1,6}\s+(.+)/, (_, heading) => `**${heading.replaceAll("**", "")}**`)
  .replace(BOLD, "<strong>$1</strong>")

// Two spaces at the end of a line keep the next one apart.
function asMarkdown({ lines, kind, items }) {
  if (lines) return lines.map(inMarkdown).join("  \n")

  return items.map(({ text, inside }, index) => {
    const under = inside.map((list) => "\n" + asMarkdown(list).replace(/^(?=.)/gm, "    ")).join("\n")
    return `${kind === "ol" ? `${index + 1}.` : "-"} ${inMarkdown(text)}${under}`
  }).join("\n")
}

// Left alone, Writebook makes a heading of “#12”, a list of “+ 5 €” and a 1 of the first number of any list. It doesn't
// see a bold that starts right after an apostrophe, but it takes HTML.
function inMarkdown(text) {
  const [ heading ] = text.match(/^#{1,6}\s+(?=.)/) ?? []
  if (heading) return heading + literal(text.slice(heading.length).replaceAll("**", ""))

  return text.split(BOLD).map((part, index, parts) => {
    if (index % 2 === 0) return literal(part)
    return /(^|[\s(])$/.test(parts[index - 1]) && part === part.trim() ? `**${literal(part)}**` : `<strong>${literal(part)}</strong>`
  }).join("").replace(/^(?=[#>|:]|[-+=]([-+=\s]|$))|(?<=^\d+)(?=\.(\s|$))/, "\\")
}

// Everything that could be markup, but not inside an address, which would stop working.
const literal = (text) => text.replace(
  /https?:\/\/[^\s<>`]+|\\(?![\p{L}\p{N}\s])|[`[<]|&(?=#?\w+;)|(?<![\p{L}\p{N}])[*_](?=\S)|~~|==/gu,
  (found) => found.startsWith("http") ? found : found.replace(/./g, "\\$&")
)
