# Live Voice is installed

The button needs the Live Voice gateway. If you haven't installed it yet:

```sh
npm install --global hermes-live-voice
hermes-live setup
```

Use `hermes-live setup --provider local` for speech on your own Mac (Apple Silicon, 12 GB of memory), or `--provider gemini` for Gemini.

Then turn on **Live Voice** under **Hermes Market → Plugins**, open a chat that already has a message, and press the ⚡ button.

Something not working? `hermes-live doctor` tells you what and how to fix it.
