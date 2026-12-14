# Hermes Live Voice is installed

The plugin adds a **Live Voice** button to the Hermes Desktop and Webapp composer (and to Dashboard Chat on older Hermes), a status tool, a slash command, and an authenticated browser relay. The matching npm package runs the companion gateway.

For the normal setup:

```sh
npm install --global hermes-live-voice
hermes-live setup
```

In Hermes Desktop or the Webapp, turn on **Live Voice** under **Hermes Market → Plugins**. Open a chat, press the **Live Voice** button in the composer, and talk. Open **Tasks** above the composer to inspect background work and retained results.

Setup defaults to OpenAI, detects an available hosted key, and keeps an existing provider choice. Local voice requires `hermes-live setup --provider local`; on Apple Silicon that installation downloads Python and models.

Useful commands:

```sh
hermes-live doctor
hermes-live diagnostics
hermes-live service status
hermes-live service logs
hermes-live terminal
hermes-live terminal --resume <sessionId>
```

For a normal local install, setup enables Hermes' private API bridge and creates its credential automatically. It prompts securely for any missing voice-provider credentials and never prints API keys. For a remote gateway, Docker, source development, or custom browser UI, see the project README and `docs/` directory.
