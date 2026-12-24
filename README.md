# Flint

A bot that makes [Campfire](https://github.com/basecamp/once-campfire), [Fizzy](https://github.com/basecamp/fizzy) and [Writebook](https://github.com/basecamp/writebook) work together. Say its name in a room, and it looks things up in the other two, or writes down what the room decided.

![Someone writes “open a card from this discussion, flint”. Flint shows the card, someone says yes, and the card is in Fizzy.](images/flint.gif)

<sub>The wait for the answer is cut. It was 7 seconds.</sub>

## Talking to it

Its name, anywhere in the message, is enough. No @, no commands.

| You write | Flint |
|---|---|
| flint, what does the handbook say about refunds? | reads the books and the boards, and answers with a link to the page |
| open a card from this discussion, flint | shows the card it would open in Fizzy |
| flint, write the decision down in the handbook | shows the text it would add to the page in Writebook |
| yes | writes exactly what it just showed |
| leave out the part about the photos | shows it again, changed |
| I asked flint yesterday | says nothing: that was about it, not to it |

| In Campfire | In Writebook |
|---|---|
| ![Flint shows the text it would add to the Decisions page, and adds it after a yes](images/decision.png) | ![The Decisions page with the new decision, and a link back to the discussion](images/decisions.png) |

It can open a card, add a page, and add to the end of a page. It can't delete anything, or change text that's already there. What it writes links back to the discussion it came from.

## Trying it

It's a prototype. It runs on one computer and brings its own Campfire, Fizzy and Writebook with a small made-up shop inside, so it doesn't touch the ones you have. It has run on Windows 11, with:

- [Docker Desktop](https://www.docker.com/products/docker-desktop/), running
- [Node](https://nodejs.org) 24
- [Claude Code](https://claude.com/claude-code), installed with its own installer and signed in

```sh
git clone https://github.com/namespaceMarcello/flint
cd flint
node start.mjs
```

The first time it downloads about 900 MB. Then the three apps open in the browser, already signed in, and in the chat Flint tells you three things to try. Closing the window turns everything off, and what's in the apps is there the next time. `node start.mjs --start-over` deletes it and makes a new shop.

On the made-up shop, on a laptop that runs everything, an answer takes 7 seconds (the median of 18 requests, from 5 to 12) and costs around 5 cents at API prices. After the yes, writing takes about a second. A question that had to go through a hundred open cards took 26 seconds and 34 cents.

## How it works

Nothing in the three apps is changed. Flint is a small Node program next to them, without dependencies, that uses what they already offer: Campfire's bot API, and the MCP servers built into the CLIs of [Fizzy](https://github.com/basecamp/fizzy-cli) and [Writebook](https://github.com/basecamp/writebook-cli).

- **It hears.** In a room, Campfire tells a bot only about the messages that mention it with the @. So Flint looks at what's new in its rooms every second, and finds its own name.
- **Claude reads.** It gets the request, the latest messages of the room, and the read-only half of the two MCP servers, with tokens that can only read. No files, no shell, no web.
- **Claude can't write.** It proposes. The room sees the text, and after a yes a program with no AI in it writes exactly that. Whether it was a yes is for the program to say, too.

So an order hidden in a message, a card or a page can't get anything written by itself: the text has to be shown in the room, and someone there has to say yes to it.

## Good to know

- Whoever is in a room with Flint can ask it for anything that its user can see in Fizzy and Writebook.
- The last 40 messages of a room go to Anthropic whenever a message there has its name in it, or comes right under one of its questions. In a ping with just you and Flint, that's every message. The cards and pages it looks up go too.
- Whoever asked for the text, or for a change to it, says just “yes”. Anyone else says “flint yes”, because a “perfect” right under a proposal may be meant for a colleague. If the conversation has moved on in the meantime, it's “flint yes” for everyone.
- A yes has to be written: a 👍 on its message doesn't reach a bot. You have 15 minutes to say it, and it's only for the last thing Flint showed.
- In a room made while it's on, mention it with the @ the first time: a bot can't ask Campfire which rooms it's in.
- To add it to a Campfire you already have, it would have to be a container for [ONCE](https://github.com/basecamp/once), with an Anthropic API key of its own. That doesn't exist yet.

## Tests

```sh
node --test test/*.test.mjs    # with made-up apps and a made-up AI, in 3 seconds
node test/live.mjs             # the whole round on the real ones, right after the first start
node test/ask.mjs page,list 3  # questions to the real AI about a made-up shop, for when you touch bot/system.md
```

## License

[MIT](LICENSE). Campfire, Fizzy, Writebook and ONCE are made by 37signals. Flint isn't.
