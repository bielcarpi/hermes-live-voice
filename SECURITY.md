# Security policy

Please report vulnerabilities [privately on GitHub](https://github.com/bielcarpi/hermes-live-voice/security/advisories/new), not in a public issue. Include the version, how you run the gateway, and the steps to reproduce it. I'll answer there.

Fixes go into the latest release, so check first that the problem is still there in it.

Things I'd especially like to hear about:

- a way to reach the gateway, or Hermes through it, without the token it should need;
- an API key or token showing up in the browser, a log, or an error message;
- one user seeing or stopping another user's tasks;
- a task that runs twice, or that gets approved when it should be stopped;
- text in a task result that makes the voice take an action.

[docs/security.md](docs/security.md) describes what the gateway protects and how to expose it safely.
