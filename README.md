# Hermes Live Voice

Talk to [Hermes Agent](https://github.com/NousResearch/hermes-agent) while it works. Ask for something big, keep talking, and hear when it's done. The voice can run entirely on your Mac, or use OpenAI or Gemini.

[![CI](https://github.com/bielcarpi/hermes-live-voice/actions/workflows/ci.yml/badge.svg)](https://github.com/bielcarpi/hermes-live-voice/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/hermes-live-voice)](https://www.npmjs.com/package/hermes-live-voice)

![A Hermes chat with Live Voice listening and a background task running](assets/live-voice-desktop.jpg)

## Quick start

You need Hermes Agent 1.1.0 or newer (Desktop or the Webapp) and Node.js 20.3 or newer.

```sh
npm install --global hermes-live-voice
hermes-live setup
```

Setup asks which voice you want, installs the plugin, and starts a small gateway in the background. Then, in Hermes:

1. Open **Hermes Market → Plugins** and turn on **Live Voice**.
2. Open a chat, press the ⚡ button next to the message box, and talk.

Say *"Run the tests in the background"*, and then go on with *"While that runs, help me plan the release"*.

Talk over an answer to interrupt it. **Tasks**, above the message box, shows what is running and what came back. Ending voice doesn't stop the work. **Stop** does.

## Pick a voice

| Voice | Setup | You need |
| --- | --- | --- |
| Your Mac | `hermes-live setup --provider local` | Apple Silicon, 12 GB of memory, [uv](https://docs.astral.sh/uv/) |
| OpenAI Realtime | `hermes-live setup --provider openai` | An OpenAI API key |
| Gemini Live | `hermes-live setup --provider gemini` | A Gemini API key |

### On your Mac

Your speech is recognized and the answers are read aloud on your Mac, by models that take about 3 GB to download. Hermes writes the answers with the model you already use, and you hear each sentence as soon as Hermes finishes it.

It understands 25 European languages and speaks English, Spanish, French, Italian, Portuguese and Hindi. On Linux and Windows you can [run the speech server yourself](docs/setup.md#linux-windows-or-another-machine).

## Hermes already has live voice

It does, with GPT-Live, Grok, Gemini and ElevenLabs. If a hosted voice is all you need, use that one: there is nothing to install. This project is for when you want:

- **Voice on your own computer.** Hermes's live voices are all hosted.
- **Several tasks at once in view.** Each thing you ask for gets its own progress, result and Stop button, and the list survives a restart of the gateway.
- **Voice in your own app.** The [browser client](docs/ui-integration.md) that the button uses is in the package.

## Good to know

- Voice turns are saved in the Hermes chat you started from.
- Tasks run one at a time unless you [change that](docs/background-tasks.md#one-at-a-time).
- A task that needs your approval is stopped. Voice never approves anything.
- If Hermes restarts, running tasks are lost, and the list says so.
- The gateway listens only on your computer. To use it over a network, read [Security](docs/security.md) first.

## If something doesn't work

```sh
hermes-live doctor
```

It checks each part and prints how to fix what it finds. If that doesn't help, [open an issue](https://github.com/bielcarpi/hermes-live-voice/issues/new/choose).

To update, install the package again, run `hermes-live upgrade`, and restart Hermes.

## More

[Setup and settings](docs/setup.md) · [Background tasks](docs/background-tasks.md) · [Security](docs/security.md) · [Architecture](docs/architecture.md) · [Voice in your own app](docs/ui-integration.md) · [Client protocol](docs/client-protocol.md) · [Contributing](CONTRIBUTING.md)

[MIT license](LICENSE). A community project, not made by Nous Research.
