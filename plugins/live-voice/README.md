# Live Voice

Talk to Hermes while it works. Press the ⚡ button in the composer and speak. Ask for something that takes a while and it runs in the background, so you can keep talking. You hear when it's done.

Speech can run entirely on your own Mac, or go through OpenAI or Gemini.

## Install

The plugin adds the button. The audio runs in a small gateway that you install with npm (Node.js 20.3 or newer):

```sh
npm install --global hermes-live-voice
hermes-live setup
```

Setup asks which voice to use, checks that everything works, and starts the gateway as a background service.

```sh
hermes-live setup --provider local    # speech on your Mac: Apple Silicon, 12 GB of memory
hermes-live setup --provider gemini   # GEMINI_API_KEY
hermes-live setup                     # OPENAI_API_KEY
```

Then turn on **Live Voice** under **Hermes Market → Plugins**, open a chat that already has a message, and press ⚡.

If the button says something is missing, press it to see what, or run `hermes-live doctor`.

## What it does on your computer

- **Audio.** With local voice, audio stays on your Mac. With OpenAI or Gemini, your microphone is streamed to them while voice is on, along with what Hermes answers.
- **Your chat.** Voice turns are saved in the Hermes chat you started them from. Background tasks are ordinary Hermes runs. A task that needs your approval is stopped, never approved for you.
- **Services.** Setup installs one background service (launchd or systemd), and a second one for local voice. `hermes-live service uninstall` and `hermes-live local uninstall` remove them.
- **Settings.** Setup turns on Hermes's local API server in `~/.hermes/.env` and keeps your voice provider's key in `~/.hermes/hermes-live/config.env`, readable only by you.
- **Downloads.** Local voice downloads about 3 GB of models from Hugging Face the first time.
- **Network.** The gateway listens on localhost. The plugin talks only to the gateway, through Hermes. There is no telemetry.

The plugin also adds a `hermes_live_status` tool and a `/live-voice` command that tell you whether the gateway is running.

Documentation, source, and issues: [github.com/bielcarpi/hermes-live-voice](https://github.com/bielcarpi/hermes-live-voice)
