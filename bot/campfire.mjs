// Campfire's bot API: https://github.com/basecamp/once-campfire (Messages::ByBotsController)

import { setTimeout } from "node:timers/promises"

export function createCampfire({ api, address = api, key, timeout = 15_000, pause = 2_000 }) {
  async function request(method, path, body) {
    const response = await fetch(new URL(path, api), {
      method, body, redirect: "manual", signal: AbortSignal.timeout(timeout),
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json", "Content-Type": "text/html; charset=utf-8" }
    })
    const { ok, status } = response
    if (!ok) throw Object.assign(new Error(`Campfire answered ${status} to ${method} ${path}`), { status, final: status < 500 })
    return response
  }

  // An answer is worth insisting on: by then someone is waiting for it, or something has been written. The worst that
  // can happen is that the room reads it twice.
  async function insist(work, wait = pause) {
    try {
      return await work()
    } catch (error) {
      if (error.final || wait > pause * 8) throw error
      await setTimeout(wait)
      return insist(work, wait * 2)
    }
  }

  return {
    // The last page of a room, or the first one after a message.
    messages: async (room, after) => (await request("GET", `/rooms/${room}/bot/messages${after ? `?after=${after}` : ""}`)).json(),

    // Gives the number of the new message.
    async post(room, html) {
      const response = await insist(() => request("POST", `/rooms/${room}/bot/messages`, html))
      return Number(response.headers.get("location").match(/\d+$/))
    },

    // Gives the number of the boost, which is what it takes to remove it.
    boost: async (room, message, content) => (await (await request("POST", `/rooms/${room}/bot/messages/${message}/boosts`, content)).json()).id,
    unboost: (room, message, boost) => request("DELETE", `/rooms/${room}/bot/messages/${message}/boosts/${boost}`),

    // Where people open it, which isn't always where the bot reaches it.
    url: (path) => new URL(path, address).href
  }
}
