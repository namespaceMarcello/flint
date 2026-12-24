// Where Campfire's webhook arrives. Campfire waits 7 seconds and then says in the room that the bot didn't respond, so
// the door answers at once, with nothing to post, and the work goes on behind it. It's only a bell: what was said is
// read in the room.

import { createServer } from "node:http"
import { timingSafeEqual } from "node:crypto"

const LARGEST = 1_000_000

export function createDoor({ secret, ring }) {
  return createServer(async (request, response) => {
    if (request.method !== "POST" || !same(request.url, `/campfire/${secret}`)) return response.writeHead(404).end()

    const event = await read(request).catch(() => undefined)
    if (!isMessage(event)) return response.writeHead(400).end()

    response.writeHead(204).end()
    ring(event)
  })
}

// Campfire doesn't sign its webhooks. The secret in the address is what tells it from anyone else.
function same(given, expected) {
  const [ a, b ] = [ given, expected ].map((text) => Buffer.from(text))
  return a.length === b.length && timingSafeEqual(a, b)
}

async function read(request) {
  const chunks = []
  let size = 0

  for await (const chunk of request) {
    size += chunk.length
    if (size > LARGEST) throw new Error("Too large")
    chunks.push(chunk)
  }

  return JSON.parse(Buffer.concat(chunks))
}

const isMessage = (event) => [ event?.room?.id, event?.message?.id ].every(Number.isInteger)
