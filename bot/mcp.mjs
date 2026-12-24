// A small MCP client: starts a server that speaks over stdin and stdout, lets `work` call its tools, then stops it.

import { spawn } from "node:child_process"

const PROTOCOL = "2025-06-18"
const GRACE = 2_000

export function mcpServer([ command, ...args ], { timeout = 30_000 } = {}) {
  return async (work) => {
    const connection = connect(spawn(command, args, { windowsHide: true }), timeout)

    try {
      await connection.request("initialize", {
        protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "flint", version: "0.1.0" }
      })
      connection.notify("notifications/initialized")

      return await work(async (name, input) => read(await connection.request("tools/call", { name, arguments: input })))
    } finally {
      connection.close()
    }
  }
}

function read({ content = [], isError }) {
  const text = content.map((part) => part.text ?? "").join("")
  if (isError) throw new Error(text || "The tool failed without saying why")
  return JSON.parse(text)
}

function connect(child, timeout) {
  const waiting = new Map()
  let failure, errors = "", rest = "", lastId = 0

  setTimeout(() => {
    fail(new Error(`No answer in ${timeout / 1000} seconds`))
    child.kill()
  }, timeout).unref()

  child.on("error", fail)
  child.on("close", (code) => fail(new Error(`The server stopped (${code}): ${errors.trim().slice(-300)}`)))
  child.stdin.on("error", () => {})
  child.stderr.on("data", (chunk) => errors += chunk)

  // Not with readline, which also stops at the line separators that a page can have inside.
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    const lines = (rest + chunk).split("\n")
    rest = lines.pop()
    lines.forEach(receive)
  })

  function fail(error) {
    failure ??= error
    for (const { reject } of waiting.values()) reject(failure)
    waiting.clear()
  }

  function receive(line) {
    const { id, method, result, error } = parse(line)
    const call = method ? undefined : waiting.get(id)
    if (!call) return

    waiting.delete(id)
    if (error) call.reject(new Error(error.message))
    else call.resolve(result)
  }

  function send(message) {
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n")
  }

  return {
    notify: (method) => send({ method }),

    request: (method, params) => new Promise((resolve, reject) => {
      if (failure) return reject(failure)
      const id = ++lastId
      waiting.set(id, { resolve, reject })
      send({ id, method, params })
    }),

    // The end of its input is what stops a server inside a container; killing docker exec would leave it running.
    close() {
      child.stdin.end()
      setTimeout(() => child.kill(), GRACE).unref()
    }
  }
}

function parse(line) {
  try {
    return JSON.parse(line) ?? {}
  } catch {
    return {}
  }
}
