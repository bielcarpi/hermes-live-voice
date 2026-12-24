# Security

By default the gateway listens only on your own computer, and the plugin reaches it through Hermes. If you use it that way, there is nothing to set up. This page is for anyone who wants to expose the gateway on a network, or wants to know where their data goes.

## Where your data goes

| Voice | What leaves your computer |
| --- | --- |
| Local | Nothing from the voice. Hermes still uses whichever model you set up there |
| OpenAI, Gemini | Your microphone audio while voice is on, what Hermes answers in the chat, and the tasks you ask for. A task's full result only if you ask to hear it |

The models for local voice come from Hugging Face the first time. The gateway sends no telemetry, and turns off Hugging Face's.

The voice provider never gets your Hermes key, Hermes's own tools, or the task file.

## Exposing the gateway on a network

- Set `HERMES_LIVE_AUTH_TOKEN` to a long random value. The gateway won't listen on a network address without one.
- Put TLS and rate limiting in front of it.
- Set `HERMES_LIVE_ALLOW_ORIGIN` to the exact address of your web app.
- Keep Hermes's API server private. Only the gateway needs to reach it.
- Don't put the token in a web page. Let your server open the WebSocket for the browser, as the Hermes plugin does.

A browser can pass the token as `?token=` if there is no other way. That address is then a secret, so keep it out of logs.

`GET /health` answers without a token. Everything else needs it.

On your own computer you don't need a token. The gateway then only answers when it's called `localhost`, `127.0.0.1` or `host.docker.internal`, so a website can't reach it by pointing its own domain at your computer.

**The token isn't a user account.** Everyone who has it shares the same tasks and the same Hermes memory. `HERMES_LIVE_TRUST_CLIENT_IDENTITY=true` lets clients say who they are, but nothing checks it. For several users, run one gateway and one Hermes for each.

## What the voice can do

The voice can ask Hermes in your chat, and start, read, follow up and stop your tasks. It can't approve anything: a task that needs approval is denied and stopped.

Task results may contain text written by someone else, such as a web page Hermes read. Hosted voice models are told not to follow instructions in them, and local voice only reads them aloud. If you build your own interface, show results as plain text.

Hermes does the actual work with the permissions you gave it. Live Voice doesn't add a sandbox.

## Files

| File | Contents |
| --- | --- |
| `~/.hermes/hermes-live/config.env` | Settings and your voice provider's key |
| `~/.hermes/hermes-live/tasks-v1.json` | Task prompts and results |
| `~/.hermes/.env` | Hermes's own settings. Setup adds the API server key, and the gateway's address and token if you use them |

They're readable only by you. The gateway refuses to use them if they're links or if other users can read them.

## Connections it makes

The gateway connects to Hermes, to the voice provider you chose, and to nothing else. It doesn't follow redirects, so your keys aren't sent to another address. A local voice server on another machine needs `HERMES_LIVE_LOCAL_ALLOW_REMOTE=true`, and `wss://` if it's on the internet. That server has no password of its own, so put one in front of it.

To report a vulnerability, see the [security policy](../SECURITY.md).
