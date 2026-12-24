// Where everything is, and how to start the MCP servers of Fizzy and Writebook. Reading and writing are separate
// sign-ins in separate homes, so the half the AI talks to couldn't write even if it asked.

export const PORT = 4300 // The bot's

export const ADDRESSES = {
  campfire: "http://campfire.localhost:4301",
  fizzy: "http://fizzy.localhost:4302",
  writebook: "http://localhost:4303"
}

// The same address for a program: Windows leaves the names under .localhost to the browser.
export const numeric = (address) => address.replace(/\/\/[^:]+/, "//127.0.0.1")

export const cli = (home, ...command) => [ "docker", "exec", "-i", "-e", `HOME=/home/${home}`, "flint-cli", ...command ]

export const SERVERS = {
  fizzy: { read: cli("reader", "fizzy", "mcp"), write: cli("writer", "fizzy", "mcp", "--writes") },
  writebook: { read: cli("reader", "writebook", "mcp", "--read-only"), write: cli("writer", "writebook", "mcp") }
}
