# Setup

```sh
npm install --global hermes-live-voice
hermes-live setup
```

Setup asks which voice you want and for its API key if it needs one. It then turns on Hermes's local API server, installs the plugin, starts the gateway as a background service, and checks that everything answers. You can run it again at any time to change the voice.

Then open **Hermes Market → Plugins** in Hermes and turn on **Live Voice** (**Capabilities → Plugins** in the classic layout). Hermes keeps new Desktop plugins off until you do.

If something doesn't work, `hermes-live doctor` checks each part and prints how to fix it.

## Local voice

```sh
hermes-live setup --provider local
```

You need a Mac with Apple Silicon, 12 GB of memory, and [uv](https://docs.astral.sh/uv/) (`brew install uv`). Setup installs [speech-to-speech](https://github.com/huggingface/speech-to-speech) 1.1.0 in its own environment, downloads about 3 GB of models, and runs it as a second background service.

Three models run on your Mac:

- Smart Turn notices when you've finished talking.
- Parakeet turns your speech into text.
- Kokoro reads the answers aloud.

Hermes writes the answers with the model you chose there, and you hear each sentence as soon as Hermes finishes it. If that model is also local, nothing you say leaves your Mac.

The speech server uses about 2 GB of memory. macOS can move that out of the way when voice is off and other apps need the room, and then the first answer takes a few seconds longer.

Long answers are read up to 700 characters. The rest is in the chat, and so are code, tables and links.

### Languages and voices

Parakeet understands 25 European languages. Kokoro speaks English, Spanish, French, Italian, Portuguese and Hindi, and changes voice with the language of the answer.

Set `HERMES_LIVE_LOCAL_VOICE` to choose a [Kokoro voice](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md) (`af_heart` by default) and run setup again. A Qwen3-TTS voice such as `Aiden` or `Ryan` uses that model instead. It also speaks German, Russian, Chinese, Japanese and Korean, but it's another 2.5 GB and slower.

### Linux, Windows, or another machine

Run [speech-to-speech](https://github.com/huggingface/speech-to-speech) yourself in `realtime` mode and point the gateway at it:

```sh
HERMES_LIVE_LOCAL_URL=ws://127.0.0.1:8765/v1/realtime hermes-live setup --provider local
```

For a server on another machine, also set `HERMES_LIVE_LOCAL_ALLOW_REMOTE=true`. It has no password of its own, so don't put it on the internet as it is.

## OpenAI and Gemini

```sh
OPENAI_API_KEY=... hermes-live setup --provider openai
GEMINI_API_KEY=... hermes-live setup --provider gemini
```

Without the variable, setup asks for the key and doesn't show it as you type. It also finds a key that's already in `~/.hermes/.env`.

OpenAI uses `gpt-realtime-2.1`. `OPENAI_REALTIME_MODEL=gpt-realtime-1.5` is faster and doesn't reason. If it often gets your language wrong in the transcript, set `OPENAI_REALTIME_INPUT_TRANSCRIPTION_LANGUAGE` to its two-letter code.

## Settings

Setup keeps its settings in `~/.hermes/hermes-live/config.env`. Environment variables win over the file.

| Setting | Default | What it does |
| --- | --- | --- |
| `HERMES_BASE_URL` | `http://127.0.0.1:8642` | Hermes's API server |
| `HERMES_MODEL` | Hermes's own choice | Use another model for voice |
| `HERMES_LIVE_HERMES_CHAT_TIMEOUT_MS` | `120000` | How long to wait for an answer from Hermes |
| `HERMES_LIVE_PROVIDER` | what you chose in setup | `local`, `openai`, `gemini`, or `mock` |
| `HERMES_LIVE_LOCAL_URL` | `ws://127.0.0.1:8765/v1/realtime` | Local speech server |
| `HERMES_LIVE_LOCAL_VOICE` | `af_heart` | Voice for local speech |
| `OPENAI_REALTIME_MODEL` | `gpt-realtime-2.1` | OpenAI model |
| `OPENAI_REALTIME_TURN_DETECTION` | `server_vad` | `semantic_vad`, or `disabled` to send each turn by hand |
| `OPENAI_REALTIME_INPUT_TRANSCRIPTION_MODEL` | `gpt-transcribe` | Transcript of what you say, or `disabled` |
| `GEMINI_MODEL` | `gemini-3.1-flash-live-preview` | Gemini model |
| `HERMES_LIVE_HOST`, `HERMES_LIVE_PORT` | `127.0.0.1`, first free port from `8788` | Where the gateway listens |
| `HERMES_LIVE_AUTH_TOKEN` | none | Needed to listen on a network. See [Security](security.md) |
| `HERMES_LIVE_MAX_SESSIONS` | `1` local, `8` hosted | Voice sessions at the same time |
| `HERMES_LIVE_MAX_CONCURRENT_TASKS` | `3` | See [Background tasks](background-tasks.md#one-at-a-time) |
| `HERMES_LIVE_MAX_QUEUED_TASKS` | `32` | Tasks that can wait |

`hermes-live print-config` shows every setting in use, without the keys. If you use Hermes profiles, each one has its own settings under its `HERMES_HOME`.

## Update

```sh
npm install --global hermes-live-voice@latest
hermes-live upgrade
```

Then restart Hermes. Your settings are kept.

If you installed the plugin from the Hermes catalog, Hermes updates that part: `hermes plugins update live-voice`.

## The background services

```sh
hermes-live service status    # also: restart, logs, stop, start, uninstall
hermes-live local status      # the same, for the local speech server
```

`hermes-live diagnostics` writes a file you can attach to a bug report. It has no logs, prompts, results or keys.

## Without a terminal

```sh
hermes-live setup --provider local --non-interactive --json
```

`hermes-live setup --help` lists the other options. For a Hermes on another machine, pass `--hermes-url` and put its API key in `HERMES_AGENT_API_SERVER_KEY`. Add `--no-service` if you'd rather start the gateway yourself with `hermes-live serve`.

## Docker

The image has the gateway but no speech models, so use OpenAI, Gemini, or a speech server that runs outside it.

```sh
OPENAI_API_KEY=... \
HERMES_AGENT_API_SERVER_KEY=... \
HERMES_LIVE_AUTH_TOKEN=replace-with-a-long-random-value \
docker compose -f examples/docker-compose.yml up --build
```

Tasks are kept in the `/var/lib/hermes-live` volume.
