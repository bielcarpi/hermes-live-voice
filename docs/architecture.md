# Architecture

Hermes Live Voice has two parts: a gateway that runs on your computer, and a plugin that puts the button in Hermes.

```txt
Hermes Desktop, Webapp or Dashboard
  -> Live Voice plugin
  -> gateway (Node.js, localhost)
       -> voice provider: this Mac, OpenAI or Gemini
       -> your Hermes chat: Sessions API
       -> background tasks: Hermes Runs API
```

The gateway also accepts the terminal client and any app built with the [browser client](ui-integration.md).

## The plugin

`plugins/live-voice` adds the ⚡ button and the task list to Hermes Desktop and the Webapp, and the same controls to the older Dashboard. Its backend passes the browser's WebSocket on to the gateway and adds the gateway's token on the server, so the browser never sees it. It also adds a `hermes_live_status` tool and a `/live-voice` command.

## The gateway

**A voice session** (`src/application/live-gateway`) belongs to one client. It connects to the voice provider, keeps the conversation in the Hermes chat you started from, and tells you when a task finishes. Closing it ends the voice and nothing else.

**The task supervisor** (`src/application/task-supervisor`) belongs to the gateway. It starts Hermes runs, follows them, stops them, and keeps the list on disk. Tasks don't depend on any voice session. [Background tasks](background-tasks.md) has the details.

**The voice provider** (`src/adapters/outbound/realtime`) turns speech into requests. There are two kinds:

- OpenAI and Gemini hold the conversation themselves. They get seven tools: one to ask Hermes in your chat, five to start, list, read, follow up and stop background tasks, and one to pause the microphone.
- Local voice has no language model. It turns your speech into text, recognizes requests like "run the tests in the background" or "stop that task", and sends everything else to Hermes. It reads the answer sentence by sentence while Hermes is still writing.

No provider gets Hermes's own tools, your Hermes key, or a way to approve anything.

## What it needs from Hermes

The gateway uses Hermes's API server and checks for these features when it starts: `run_submission`, `run_status`, `run_events_sse`, `run_stop`, `run_approval_response`, and the session chat endpoints.

The chat and the tasks are separate. Chat turns go one after another into the Hermes chat you have open. Each task is its own Hermes run in its own session, which is why it can keep going after voice ends.

## Whose tasks are whose

The gateway builds one Hermes session key from three settings: `HERMES_LIVE_SESSION_PREFIX`, `HERMES_LIVE_PROFILE_ID` and `HERMES_LIVE_USER_LABEL`. Everyone who connects with the same settings shares one task list. A client can choose its own profile and label only if you set `HERMES_LIVE_TRUST_CLIENT_IDENTITY=true`.

## Code layout

| Folder | What's in it |
| --- | --- |
| `src/domain` | Message schemas and task states |
| `src/application` | Voice sessions and the task supervisor |
| `src/adapters/inbound/http` | HTTP and WebSocket server |
| `src/adapters/outbound` | Hermes, the voice providers, and the task file |
| `src/cli` | Setup, doctor, services and the terminal client |
| `clients/browser` | Browser client and audio |
| `clients/desktop` | Hermes Desktop plugin source |
| `assets` | The Python program that runs local voice |
