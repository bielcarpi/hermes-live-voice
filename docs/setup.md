# Setup

## Normal install

Run:

```sh
npm install --global hermes-live-voice
hermes-live setup
```

Then turn on **Live Voice** in Hermes Desktop or the Webapp under **Hermes Market → Plugins**. Hermes keeps new Desktop plugins off until you enable them.

Setup enables Hermes' private API bridge, creates a bridge credential when needed, installs the Hermes plugin, checks both runtimes, and starts the user services. It preserves an existing provider selection, otherwise uses an available OpenAI/Gemini key or defaults to OpenAI. Local models require an explicit `--provider local`. Existing custom or remote Hermes API endpoints are never reconfigured.

If activation fails, run:

```sh
hermes-live doctor
hermes-live doctor --provider-smoke
```

Both commands suppress credentials and print the next concrete fix.

`hermes-live launch-check` checks the plugin, gateway, provider connection, and a bounded Hermes worker separately. It rejects mock mode. Follow it with a voice conversation in Hermes to verify microphone capture, playback, interruption, and completion notices.

To create a support bundle, run `hermes-live diagnostics`. The private JSON file excludes logs, prompts, task results, audio, and secret values.

## Local voice

Choose local voice explicitly:

```sh
hermes-live setup --provider local
```

On an Apple Silicon Mac, setup uses [uv](https://docs.astral.sh/uv/) to install `speech-to-speech` 1.1.0 and runs it as a private launchd service. Three models run on your Mac, about 3 GB to download:

- Smart Turn, which decides when you have finished talking
- Parakeet, which turns your speech into text
- Kokoro, which reads the answers aloud

Hermes writes the answers with the model you chose there, and local voice reads each sentence as soon as Hermes finishes it. If that model is also local, nothing you say leaves your Mac.

You need 12 GB of memory; the speech server uses about 4 GB while it runs. Setup checks the memory before it downloads anything. If the default port is taken, setup picks a free one nearby; it never changes a `HERMES_LIVE_LOCAL_URL` that you set.

### Languages and voices

Parakeet understands 25 European languages. Kokoro speaks English, Spanish, French, Italian, Portuguese and Hindi, and switches voice with the language of the answer.

`HERMES_LIVE_LOCAL_VOICE` sets the voice, `af_heart` by default. Any [Kokoro voice](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md) in those languages works. A Qwen3-TTS voice such as `Aiden` or `Ryan` runs that model instead. It also speaks German, Russian, Chinese, Japanese and Korean, but it is a 2.5 GB download and slower. Run `hermes-live setup` again after you change the voice.

### Commands

The `hermes-live local` commands are for diagnostics and development:

```sh
hermes-live local status
hermes-live local logs
hermes-live local restart
hermes-live local uninstall  # remove the managed service
hermes-live local run       # foreground debugging
hermes-live local command   # print the pinned command
```

On Linux, Windows, CUDA systems, or a separate voice host, run [Hugging Face speech-to-speech](https://github.com/huggingface/speech-to-speech) in `realtime` mode and set:

```sh
HERMES_LIVE_PROVIDER=local
HERMES_LIVE_LOCAL_URL=ws://127.0.0.1:8765/v1/realtime
```

Local endpoints must be loopback by default. A trusted network endpoint requires `HERMES_LIVE_LOCAL_ALLOW_REMOTE=true`; public endpoints must also use `wss://`. The upstream server has no authentication of its own, so do not expose it directly.

Local voice reads up to 700 characters of an answer. The rest stays in the chat, and so do code, tables and links.

Saved-chat requests wait up to two minutes for Hermes tools and the final answer.
Set `HERMES_LIVE_HERMES_CHAT_TIMEOUT_MS` in the managed configuration when a
different limit is needed. Without that setting, the limit is the greater of
120000 ms and `HERMES_LIVE_HERMES_TIMEOUT_MS`. Ordinary API requests keep their
30000 ms default. The stream idle timeout only applies to background run streams.

## Hosted providers

```sh
# Gemini Live
GEMINI_API_KEY=... hermes-live setup --provider gemini

# OpenAI Realtime
OPENAI_API_KEY=... hermes-live setup --provider openai

# Text-only development
hermes-live setup --provider mock
```

OpenAI Realtime uses `gpt-realtime-2.1` and automatic server VAD by default. Leave the microphone open for multiple turns. Set `OPENAI_REALTIME_TURN_DETECTION=disabled` only for manual turn submission, or `semantic_vad` for semantic turn detection. Explicit existing settings are preserved. Set
`OPENAI_REALTIME_MODEL=gpt-realtime-1.5` when you want the faster
non-reasoning Realtime path. OpenAI user transcripts use
`gpt-transcribe` by default. Set `OPENAI_REALTIME_INPUT_TRANSCRIPTION_LANGUAGE` to a two-letter language code when a known language needs a hint. Set `OPENAI_REALTIME_INPUT_TRANSCRIPTION_MODEL=disabled` to turn input transcription off.

Provider secrets can come from the process environment, an existing managed config, or `~/.hermes/.env`. Setup prompts without echoing missing values. The normal local install generates its internal Hermes bridge key automatically. Secret command-line flags are deliberately unsupported.

## Configuration

Managed settings live at:

```txt
$HERMES_HOME/hermes-live/config.env
```

The directory is `0700` and the file is `0600` on POSIX systems. The parser accepts only known keys and JSON strings; it refuses symlinks, duplicate or unknown keys, unsafe permissions, and oversized files. Environment variables take precedence. Project `.env` files are not loaded.

Common settings:

| Setting | Default | Purpose |
| --- | --- | --- |
| `HERMES_BASE_URL` | `http://127.0.0.1:8642` | Hermes API Server |
| `HERMES_MODEL` | Hermes profile default | Optional literal model override; normally leave unset |
| `HERMES_LIVE_HERMES_CHAT_TIMEOUT_MS` | greater of `120000` and the ordinary request timeout | Time to wait for a saved-chat answer, including tool execution |
| `HERMES_LIVE_PROVIDER` | `openai` unless setup preserves/detects another hosted provider | `openai`, `gemini`, `local`, or `mock` |
| `HERMES_LIVE_LOCAL_URL` | `ws://127.0.0.1:8765/v1/realtime` | Hugging Face realtime endpoint |
| `GEMINI_MODEL` | `gemini-3.1-flash-live-preview` | Gemini Live model |
| `OPENAI_REALTIME_MODEL` | `gpt-realtime-2.1` | OpenAI Realtime model |
| `OPENAI_REALTIME_TURN_DETECTION` | `server_vad` | Automatic turns; `disabled` is manual submission |
| `HERMES_LIVE_HOST` / `HERMES_LIVE_PORT` | `127.0.0.1` / first free port from `8788` | Gateway listener |
| `HERMES_LIVE_AUTH_TOKEN` | unset | Required for network-accessible gateway binds |
| `HERMES_LIVE_MAX_SESSIONS` | `1` local / `8` hosted | Concurrent voice sessions; match the provider pool |
| `HERMES_LIVE_MAX_CONCURRENT_TASKS` | `3` | Bounded worker slots |
| `HERMES_LIVE_MAX_QUEUED_TASKS` | `32` | Bounded pending work |
| `HERMES_LIVE_TRUST_DECLARED_READ_ONLY` | `false` | Allow declared read-only work to share slots |
| `OPENAI_REALTIME_INPUT_TRANSCRIPTION_MODEL` | `gpt-transcribe` | OpenAI user transcript model, or `disabled` |
| `OPENAI_REALTIME_INPUT_TRANSCRIPTION_LANGUAGE` | unset | Optional lowercase ISO-639-1 language hint |

Use [.env.example](../.env.example) for containers and `hermes-live print-config` to inspect every resolved value with secrets redacted. `HERMES_LIVE_CONFIG_FILE` selects a different managed file.

`HERMES_HOME` defaults to `~/.hermes`; named Hermes profiles therefore keep their plugin and Live Voice config together. Setup and the Dashboard plugin share the resolved managed file automatically. If `8788` belongs to another local service, setup selects and saves a free port. An explicitly configured port is never changed silently.

## Service lifecycle

```sh
hermes-live service status
hermes-live service restart
hermes-live service logs
hermes-live service stop
hermes-live service start
hermes-live service uninstall
```

After updating the npm package, reconcile the installed files:

```sh
npm install --global hermes-live-voice@latest
hermes-live upgrade
```

The upgrade command keeps the existing provider settings and credentials. It replaces the bundled plugin, checks both runtimes, and refreshes the service definitions. Use `hermes-live setup` when you want to change providers.

## Source development

```sh
git clone https://github.com/bielcarpi/hermes-live-voice.git
cd hermes-live-voice
npm ci
HERMES_LIVE_PROVIDER=mock HERMES_AGENT_API_SERVER_KEY=... npm run dev
```

Run `npm run verify` before opening a pull request. The mock provider proves deterministic gateway behavior but not a microphone, model access, or a real provider session.

## Docker

The image contains the Node gateway, not Python models. Point it at Gemini/OpenAI or a separately managed Hugging Face endpoint:

```sh
OPENAI_API_KEY=... \
HERMES_AGENT_API_SERVER_KEY=... \
HERMES_LIVE_AUTH_TOKEN=replace-with-a-long-random-value \
docker compose -f examples/docker-compose.yml up --build
```

The example binds the host port to loopback, drops Linux capabilities, uses a read-only root filesystem, and persists task state on a dedicated volume. To reach local voice on the host, bind speech-to-speech only to a trusted interface and set `HERMES_LIVE_PROVIDER=local`; the compose file uses `host.docker.internal:8765` with the explicit private-network opt-in.

## Automation

```sh
hermes-live setup --provider local --non-interactive --json
```

For a config-only or remote deployment, provide `HERMES_AGENT_API_SERVER_KEY` and add `--no-service`. Useful layout flags are `--hermes-url`, `--config`, `--plugins-dir`, `--hermes-command`, `--no-enable`, and `--no-service`.
