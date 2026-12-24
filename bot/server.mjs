// Puts the bot together and starts it. Its settings come from .env, written by setup.mjs.

import { mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ADDRESSES, PORT, SERVERS, numeric } from "./apps.mjs"
import { createBrain } from "./brain.mjs"
import { createBridge } from "./bridge.mjs"
import { createCampfire } from "./campfire.mjs"
import { createDoor } from "./door.mjs"
import { createEars } from "./ears.mjs"
import { createHands } from "./hands.mjs"
import { mcpServer } from "./mcp.mjs"
import { NAME } from "./phrases.mjs"

const { WEBHOOK_SECRET, CAMPFIRE_KEY, CLAUDE = "claude", MODEL = "claude-opus-5-6", EFFORT = "low" } = process.env
if (!WEBHOOK_SECRET || !CAMPFIRE_KEY) throw new Error("WEBHOOK_SECRET and CAMPFIRE_KEY are missing: see .env")

const app = ({ read, write }) => ({ read: mcpServer(read), write: mcpServer(write) })
const folder = join(tmpdir(), "flint")
mkdirSync(folder, { recursive: true })

const log = (entry) => console.log(JSON.stringify({ at: new Date().toISOString(), ...entry }))
const campfire = createCampfire({ api: numeric(ADDRESSES.campfire), address: ADDRESSES.campfire, key: CAMPFIRE_KEY })

const { receive } = createBridge({
  addresses: Object.values(ADDRESSES), campfire, log,
  hands: createHands({ fizzy: app(SERVERS.fizzy), writebook: app(SERVERS.writebook) }),
  brain: createBrain({
    command: [ CLAUDE ], model: MODEL, effort: EFFORT, folder, servers: SERVERS, system: join(import.meta.dirname, "system.md")
  })
})

const { ring, watch } = createEars({ name: NAME, campfire, receive, log })
export { watch } // The bot can't tell which rooms it's in, but who starts it can

createDoor({ secret: WEBHOOK_SECRET, ring })
  .listen(PORT, "127.0.0.1", () => console.log(`Flint is listening on port ${PORT}`))
