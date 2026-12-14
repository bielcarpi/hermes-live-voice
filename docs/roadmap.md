# Roadmap

Hermes Live Voice has one purpose: talk to Hermes while background work continues.

## Current priorities

- Make the recommended setup lead directly to a successful voice conversation in Hermes Desktop.
- Test the Desktop plugin in the native Electron app on macOS, Windows, and Linux, beyond the Webapp it is tested in today.
- Qualify continuous input, acoustic interruption, spoken completion, reconnect, and full result retrieval with a real provider and Hermes worker.
- Record a short real workflow demo and test setup with first-time users.
- Keep the in-chat controls focused on conversation and tasks; put technical controls in diagnostics.

Use the [provider compatibility receipt](provider-compatibility-receipt-template.md) to document live evidence and blockers. Deterministic tests alone do not establish audio quality or account/model access.

## Later

Managed Linux local voice and interactive approvals remain secondary to the everyday flow. Approvals require a stable upstream identity contract before they can be exposed safely. Additional providers and client features need a demonstrated user need.

## Scope

The project stays a self-hosted Hermes integration with a shared browser SDK and advanced text terminal. It does not add a second chat UI, hosted accounts/billing, multi-node task infrastructure, or automatic retries of ambiguous work.

Open a focused [feature request](https://github.com/bielcarpi/hermes-live-voice/issues/new?template=feature_request.md) before starting a large change.
