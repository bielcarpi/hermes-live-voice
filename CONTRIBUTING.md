# Contributing

Bug reports, fixes, and results from hardware I don't own are all welcome. For a large change, open an issue first so we can agree on the approach before you write it.

## Set up

You need Node.js 22.12 or newer (the published package still runs on Node 20) and Python 3.

```sh
git clone https://github.com/bielcarpi/hermes-live-voice.git
cd hermes-live-voice
npm ci
npm run verify
```

`npm run verify` is what CI runs. It needs no API keys and no Hermes: the tests use a fake Hermes server and a mock voice.

To try your checkout inside a real Hermes:

```sh
npm run build
node dist/cli.js plugin install --symlink
hermes plugins enable live-voice
HERMES_LIVE_PROVIDER=mock HERMES_AGENT_API_SERVER_KEY=... npm run dev
```

Two files in `plugins/live-voice` are built from `clients/`. After you change a client, run `npm run build:desktop-plugin` and `npm run sync:dashboard-assets`.

## Where things go

| Change | Folder |
| --- | --- |
| A voice provider | `src/adapters/outbound/realtime` |
| Calls to Hermes | `src/adapters/outbound/hermes` |
| Conversation and tool calls | `src/application/live-gateway` |
| Background tasks | `src/application/task-supervisor`, `src/domain/tasks` |
| WebSocket messages | `src/domain/protocol`, and [docs/client-protocol.md](docs/client-protocol.md) |
| Hermes Desktop button and task list | `clients/desktop` |

[docs/architecture.md](docs/architecture.md) explains how they fit together.

## Test with a real voice

The automated tests can't hear. If you change a voice provider, also run this with your own key, or with local voice running:

```sh
npm run build
node dist/cli.js provider-smoke --functional
```

It opens a real session, asks for a background task, and checks that audio comes back. Then have a short conversation in Hermes: interrupt an answer by talking over it, start a task, end voice while the task runs, and start voice again. Say in the pull request what you tried and what you couldn't.

## Pull requests

- Keep it to one change, with a test for it.
- Add a line under `Unreleased` in [CHANGELOG.md](CHANGELOG.md) if users will notice.
- Don't include API keys, private audio, or real Hermes output in tests or logs.

Your contribution is licensed under the [MIT License](LICENSE).
