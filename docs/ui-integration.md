# Voice in your own app

The button in Hermes is built on a browser client that you can use too. It has no dependencies and works with React, Vue, Svelte, Electron, or plain JavaScript.

```sh
npm install hermes-live-voice
```

```js
import { HermesLiveAudio, HermesLiveClient } from "hermes-live-voice/browser";

const client = new HermesLiveClient({
  webSocketUrlProvider: async () => {
    const response = await fetch("/api/hermes-live/socket", { credentials: "same-origin" });
    if (!response.ok) throw new Error("Live Voice is unavailable");
    return (await response.json()).url;
  },
  conversation: { mode: "resume", sessionId: savedHermesSessionId },
});
const audio = new HermesLiveAudio(client, { workletUrl: "/assets/mic-worklet.js" });

client.subscribe(({ connection, tasks, unreadNotifications }) => {
  renderConnection(connection);
  renderTasks(tasks, unreadNotifications);
});
client.on("transcript.delta", renderTranscript);
client.on("audio.output", (message) => void audio.play(message).catch(renderError));
client.on("input.speech_started", () => audio.interrupt("user is talking"));
client.on("input.pause_requested", () => audio.stopMicrophone({ endTurn: false }));
client.on("error", renderError);

startButton.onclick = async () => {
  void audio.primePlayback(); // Has to run inside the click, or the browser blocks sound.
  await client.connect();
  await audio.startMicrophone();
};
```

Copy `hermes-live-voice/browser/mic-worklet.js` into your own static files, and serve the page over HTTPS or from localhost. Browsers don't give a page the microphone otherwise.

## Keep the token on your server

`/api/hermes-live/socket` in the example is an endpoint you write. It should check that the user is signed in and return the address of a WebSocket on your server, which passes messages on to the gateway and adds the gateway's token. Never put that token in the page. The Hermes plugin does this in [plugin_api.py](../plugins/live-voice/dashboard/plugin_api.py).

## Tasks

```js
client.listTasks({ limit: 50 });
client.getTask(taskId);               // the full result
client.followUpTask(taskId, "Apply the fix, then rerun the checks.");
client.stopTask(taskId, "user stopped this task");
client.acknowledgeNotification(taskId, notificationId);
```

- The task list has summaries. Call `getTask` when the user opens a result.
- Interrupting speech and stopping a task are different things, so give them different buttons. `audio.interrupt()` stops the voice, `client.stopTask()` stops the work.
- After `stopTask`, show the task as stopping until the gateway says how it ended.
- `unknown` means the gateway lost track of the task. Don't show it as failed or completed.
- Mark a notification as read when the user has seen it, not when the voice has spoken it.
- Show results as text, not as HTML. They can contain anything Hermes has read.
- Tasks that need approval are stopped. There is nothing to show a button for.

[Client protocol](client-protocol.md) describes every message, if you're writing a client in another language.

## Message schemas for Node.js

```ts
import { z } from "zod/v3";
import { ClientMessageSchema } from "hermes-live-voice";

const Envelope = z.object({ message: ClientMessageSchema });
```

The package exports `ClientMessageSchema` and `ServerMessageSchema`. They use the Zod 3 API, which Zod 4 also ships as `zod/v3`, so both Zod 3.25.76+ and 4.6.6+ work.

## Terminal

```sh
hermes-live terminal                      # new Hermes chat
hermes-live terminal --resume <sessionId> # an existing one
```

A text client for a machine without a screen. `/stop <taskId>` stops a task, `/interrupt` stops the answer, `/followup <taskId> <message>` asks for more work, and `/quit` leaves tasks running. For a gateway on another machine, set `HERMES_LIVE_URL` and `HERMES_LIVE_AUTH_TOKEN`.
