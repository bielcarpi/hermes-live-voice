# Changelog

## 2.0.0 - 2026-12-24

Local voice is much faster, and the plugin has a new name.

**After you update, turn on Live Voice again** in Hermes Market → Plugins. Setup removes the old plugin for you.

- Local voice starts to answer while Hermes is still writing, one sentence at a time. It no longer runs a language model of its own between you and Hermes, which was the slowest part and used the most memory. It now uses speech-to-speech 1.1.0, with Smart Turn to notice when you've finished talking, Parakeet to understand you, and Kokoro to speak.
- Local voice speaks Spanish, French, Italian, Portuguese and Hindi as well as English, and changes voice with the language of the answer. `HERMES_LIVE_LOCAL_VOICE` sets the voice.
- The plugin is now called `live-voice`, because another plugin in the Hermes catalog is called `hermes-live`. The `hermes-live` command, your settings and your tasks stay where they are.
- The `hermes_live_status` tool and its slash command are gone. The ⚡ button and `hermes-live doctor` show the same, and Hermes no longer sends the tool's description with every message.
- Setup asks which voice you want when you haven't chosen one.
- The background service starts on Linux. systemd refused it because of quotes around a path. Thanks to @wahabtobibello, who found it and wrote the fix in #95.
- A task that Hermes lost in a restart is closed as failed. Before, it stayed `running` for ever and blocked the tasks behind it. Thanks to @jeremiepas for the report in #130.
- You can see and stop running tasks in Hermes Desktop while voice is off.
- Local voice understands "in the background" anywhere in a request: "In the background, check the logs" and "Can you run the tests in the background?" both start a task. After "Yes, do it in the background", the task knows what "it" is. Talk about a noise in the background starts nothing.
- When you interrupt an answer from local voice, Hermes stops working on it. Before, your next question could wait until the old answer was finished.
- Saying "stop" while local voice is talking only makes it quiet. Before, it could also stop a background task.
- Voice opens in chats that already have an answer from Hermes 1.1.0. Before, it stopped with "Hermes Agent is not ready for background tasks". The error messages now say what to do.
- Press ⚡ in an empty chat to start talking. You no longer have to type a message first.
- When voice can't start, press the ⚡ button to see what is missing.
- Security: a gateway without a token now answers only when it's called by its own address. Before, a website could point its own domain at your computer, list your Hermes chats and create new ones.
- `hermes-live doctor` tells you if Hermes and the gateway don't agree on the gateway's address.
- Needs Hermes Agent 1.1.0 or newer. On an older one, setup tells you to run `hermes update` and changes nothing.

## 1.4.1 - 2026-12-21

- `hermes-live setup`, `upgrade`, and `plugin install --force` no longer delete a different plugin that is also named `hermes-live`. They stop before writing anything and say how to resolve it, and `hermes-live doctor` reports the conflict.
- The README explains when to use Hermes's built-in live voice and when to use this project.
- Update the Gemini SDK to 3.9.0.

## 1.4.0 - 2026-12-15

Live Voice now runs in Hermes Desktop and the Webapp.

- A **Live Voice** button sits in Hermes's own composer. Turn the plugin on in **Hermes Market → Plugins**, open a chat, and press it. A strip above the composer shows the voice state, interrupt, mute, and your tasks. Switching chats ends voice for the old chat; background tasks keep running.
- Voice tasks no longer fill the Hermes chat list.
- The microphone notice says what to do when access is blocked, missing, or in use.
- The Dashboard controls still work on Hermes releases that ship `hermes dashboard`.

## 1.3.1 - 2026-12-11

Recommended for everyone, especially gateways reachable beyond localhost.

- Update `ws` to 8.23.2, fixing a memory-exhaustion vulnerability (GHSA-37g9-w4hg-h9qr).
- Move the OpenAI defaults to `gpt-realtime-2.1` and `gpt-transcribe`. OpenAI shuts down `gpt-4o-mini-transcribe` on 26 February 2027 and `gpt-realtime-2` on 1 June 2027. If you set `OPENAI_REALTIME_MODEL` or `OPENAI_REALTIME_INPUT_TRANSCRIPTION_MODEL` yourself, your choice is kept: change it before those dates.
- Update the Gemini SDK to 3.7.0.

## 1.3.0 - 2026-11-25

Live Voice now lives inside Hermes Dashboard's own Chat.

- Voice is a bar in Hermes Chat. The separate chat page, transcript, and composer are gone. Select a conversation in Hermes's list and press **Start voice**.
- OpenAI listens continuously by default. Setup keeps your provider settings and installs local models only when you choose `--provider local`.
- Completion notices arrive while the microphone is open, and full results load after a reconnect.
- The microphone is always released after a failed last turn.
- Zod 4 users need 4.6.6 or newer (GHSA-mrhx-c7xc-m3w5).

## 1.2.0 - 2026-10-07

- Update local voice to speech-to-speech 1.0.0.
- Local voice no longer transcribes while you're still talking, which delayed the final text.
- Short answers with bold text, bullets, or line breaks are read as they are.
- Add `hermes-live provider-smoke --functional`, which tries a real voice session with a task.

## 1.1.4 - 2026-10-07

- Update the Gemini SDK to 2.27.0 and `ws` to 8.22.0.

## 1.1.3 - 2026-09-07

- Work with both Zod 3 and Zod 4.

## 1.1.2 - 2026-09-07

- Correct the update steps: install the npm package first, then run `hermes-live upgrade`.

## 1.1.1 - 2026-09-07

- Fix local voice staying silent after Hermes answered, when the answer was long, formatted, empty, or an error.
- Wait at least two minutes for Hermes to answer in a saved chat. `HERMES_LIVE_HERMES_CHAT_TIMEOUT_MS` changes it.
- Support the sign-in of newer Hermes Dashboards.

## 1.1.0 - 2026-08-31

- Remove the standalone browser demo.

## 1.0.2 - 2026-08-29

- Use `gpt-realtime-2` for OpenAI by default.
- Update the Gemini SDK to 2.19.0.

## 1.0.0 - 2026-08-25

- Add `hermes-live launch-check`, which tries the plugin, the gateway, the voice provider, and a real Hermes task.
- Update local voice to speech-to-speech 0.2.12.

## 0.9 - August 2026

- `hermes-live setup` does the whole installation, including Hermes's API server and the background services.
- Local voice runs as its own background service, so it no longer needs a second terminal.
- Add `hermes-live upgrade` and `hermes-live diagnostics`.
- Pause the microphone by voice.
- Run on Windows.
- Keep up to two minutes of audio to play, instead of five seconds.

## 0.8 - August 2026

- Add local voice on Apple Silicon.

## 0.7 - July 2026

- Voice continues a saved Hermes chat, or starts a new one.
- Ask what a task is doing, and ask for more work based on its result.

## 0.6 - July 2026

- Add `hermes-live setup`, `hermes-live doctor`, and background services on macOS and Linux.

## 0.5 - July 2026

- Tasks run in the background, outlive the voice session, and are saved on disk.

## 0.4 and earlier - July 2026

- First versions, with OpenAI Realtime and Gemini Live, a Hermes Dashboard plugin, a browser client, and a terminal client.
