# Client Protocol

Clients talk to the gateway with JSON messages over a WebSocket. This is protocol version 6:

```txt
ws://127.0.0.1:8788/v1/live
```

Use `wss://` if the client is on another machine. The gateway still accepts versions 3 to 5; new clients should send 6.

The schemas in `src/domain/protocol/` are the reference. If you're building a browser app, use the [browser client](ui-integration.md) instead of writing your own.

## Authentication

If the gateway has a `HERMES_LIVE_AUTH_TOKEN`, these need it:

- `WS /v1/live`
- `GET /ready`
- `GET /v1/capabilities`
- `GET|POST /v1/conversations`
- `GET /v1/tasks`, `GET /v1/tasks/<taskId>` and `POST /v1/tasks/<taskId>/stop`

Send it as a header:

```txt
Authorization: Bearer <token>
```

A browser can't set headers on a WebSocket. It can use `/v1/live?token=<token>`, but then the address is a secret. It's better to let your server open the connection, as the Hermes plugin does. `GET /health` never needs a token.

## Start a session

The first client message must be:

```json
{
  "type": "session.start",
  "id": "start_1",
  "protocolVersion": 6,
  "conversation": { "mode": "resume", "sessionId": "saved_session_id" }
}
```

`conversation.mode` is `new`, `resume`, or `unbound` (no Hermes chat). A new chat can have a `title`; to resume one, send its Hermes `sessionId`. `profileId` and `userLabel` are optional, and ignored unless the gateway trusts what clients say about themselves.

The gateway answers with `session.ready`, then one or more task lists:

```json
{
  "type": "session.ready",
  "protocolVersion": 6,
  "requestId": "start_1",
  "sessionId": "live_...",
  "model": "gpt-realtime-2.1",
  "hermes": {
    "model": "hermes-agent",
    "capabilities": {
      "run_submission": true,
      "run_status": true,
      "run_events_sse": true,
      "run_stop": true
    }
  },
  "realtime": {
    "provider": "openai",
    "model": "gpt-realtime-2.1",
    "audio": {
      "input": { "enabled": true, "mimeType": "audio/pcm;rate=24000", "recommendedFrameMs": 50 },
      "output": { "enabled": true, "mimeType": "audio/pcm;rate=24000" },
      "turnDetection": "disabled"
    }
  },
  "tasks": {
    "scope": "owner",
    "sequence": "per_task",
    "reconnect": "snapshot",
    "durable": true,
    "parallel": false,
    "maxConcurrent": 3,
    "maxRetained": 200,
    "supports": {
      "list": true,
      "get": true,
      "stop": true,
      "followUp": true,
      "resume": false,
      "notificationAck": true
    }
  },
  "conversation": {
    "mode": "resume",
    "sessionId": "saved_session_id",
    "title": "Release planning"
  }
}
```

These values depend on the gateway's settings. `provider` is `local`, `gemini`, `openai`, or `mock`. Send and play only the audio formats listed here; `mock` has no audio. `tasks.parallel` is true only if the gateway allows read-only tasks to run together.

The task list looks like this:

```json
{
  "type": "task.snapshot",
  "reason": "reconnect",
  "tasks": [],
  "truncated": false
}
```

Each message has up to 100 tasks, so there may be several. Together they always include every running task and every unread notification. `truncated: true` means that some older finished tasks were left out.

## Talk

Text input:

```json
{ "type": "text.input", "id": "text_1", "text": "Inspect the repository and run its tests" }
```

PCM audio frame:

```json
{
  "type": "audio.input",
  "data": "<base64>",
  "mimeType": "audio/pcm;rate=24000"
}
```

End a push-to-talk stream:

```json
{ "type": "audio.end", "id": "audio_end_1" }
```

Send `audio.end` whenever the microphone stops, also when the provider detects turns by itself. Send `response.cancel` when the user interrupts an answer.

There is no message to start a task. The user asks for it by voice or text, and the voice decides whether to answer in the chat or start a task.

The gateway sends:

- `transcript.delta` with `speaker`, `text`, and optional `final`;
- `audio.output` with base64 data, MIME type, and optional playback correlation;
- `input.speech_started` for OpenAI or local VAD;
- `input.pause_requested` when the user explicitly asks the realtime model to pause listening;
- `response.started`, `response.completed`, `response.cancelled`, and `response.failed`;
- `log` and `session.error`.

## Tasks

Every request needs its own `id`, and the answer carries it as `requestId`. A task that belongs to someone else is treated as if it didn't exist.

List recent tasks:

```json
{ "type": "task.list", "id": "list_1", "limit": 50 }
```

The answer is a `task.snapshot` with `reason: "list"`. `limit` is 50 by default and 100 at most. `truncated` means there are more.

Get one task, with its full result:

```json
{ "type": "task.get", "id": "get_1", "taskId": "task_0123456789abcdef0123456789abcdef" }
```

The answer has `reason: "get"` and the task, or an empty list if there is no such task.

Stop a task:

```json
{
  "type": "task.stop",
  "id": "stop_1",
  "taskId": "task_0123456789abcdef0123456789abcdef",
  "reason": "User cancelled this task"
}
```

A queued task becomes `task.cancelled` at once. A running one sends `task.stopping` and ends when Hermes confirms it. If the gateway can't tell whether it stopped, you get `task.unknown`.

Ask for more work based on a finished task:

```json
{
  "type": "task.follow_up",
  "id": "follow_up_1",
  "taskId": "task_0123456789abcdef0123456789abcdef",
  "message": "Apply the fix you proposed, then rerun the checks.",
  "title": "Apply and verify the fix"
}
```

This starts a new task that gets the old one's result. Its `task.accepted` has `kind: "follow_up"`, `parentTaskId`, and `rootTaskId`.

## Task updates

Each update has the `taskId`, a `sequence` that goes up with every change to that task, and `occurredAt` in Unix milliseconds. For example:

```json
{
  "type": "task.accepted",
  "taskId": "task_0123456789abcdef0123456789abcdef",
  "sequence": 1,
  "occurredAt": 1780000000000,
  "state": "queued",
  "title": "Inspect repository",
  "kind": "background"
}
```

```json
{
  "type": "task.progress",
  "taskId": "task_0123456789abcdef0123456789abcdef",
  "sequence": 4,
  "occurredAt": 1780000001200,
  "progress": { "message": "Hermes is using terminal: git status" }
}
```

```json
{
  "type": "task.completed",
  "taskId": "task_0123456789abcdef0123456789abcdef",
  "sequence": 8,
  "occurredAt": 1780000010000,
  "result": {
    "summary": "Repository checks passed.",
    "output": "Repository checks passed.",
    "truncated": false
  }
}
```

The types are:

- `task.accepted`
- `task.started`
- `task.progress`
- `task.stopping`
- `task.completed`
- `task.failed`
- `task.cancelled`
- `task.unknown`

In a task list, `state` is `accepted`, `queued`, `running`, `stopping`, `completed`, `failed`, `cancelled`, or `unknown`. `task.progress` can include the name of the tool Hermes is using and a short preview of the command. Anything that looks like a key is removed, but paths and commands aren't, so treat it as private.

Task lists have a summary, not the full result. Use `task.get` for that. Connected clients also get it in `task.completed`.

## Order and reconnecting

`sequence` counts changes to one task, not to all of them. Keep two things for each task: its state, from `task.snapshot` and the task updates, and its notification, from `task.notification`. Both can carry the same `sequence` and arrive in either order, so track the latest one for each separately. Ignore anything older than what you have.

When you reconnect, clear your list of running tasks at the first `task.snapshot`, then add every one that follows. Closing the connection never cancels a task. The browser client does all of this for you.

## Notifications

When a task ends, you get a notification:

```json
{
  "type": "task.notification",
  "taskId": "task_0123456789abcdef0123456789abcdef",
  "sequence": 8,
  "occurredAt": 1780000010000,
  "notification": {
    "notificationId": "notification_task_0123456789abcdef0123456789abcdef_8",
    "kind": "completed",
    "delivery": "when_idle",
    "message": "“Inspect repository” completed.",
    "createdAt": 1780000010000,
    "acknowledged": false
  }
}
```

`kind` is `completed`, `failed`, `cancelled`, or `unknown`. Mark it as read:

```json
{
  "type": "task.notification.ack",
  "id": "ack_1",
  "taskId": "task_0123456789abcdef0123456789abcdef",
  "notificationId": "notification_task_0123456789abcdef0123456789abcdef_8"
}
```

The answer is the same notification with `acknowledged: true`. Hearing the spoken notice doesn't mark it as read. If the gateway later finds out what happened to an `unknown` task, it marks the old notification as read and sends a new one.

## Interrupt, pause, disconnect

Stop the current answer. Tasks keep running:

```json
{
  "type": "response.cancel",
  "id": "cancel_1",
  "reason": "user interrupted",
  "truncate": {
    "itemId": "item_...",
    "contentIndex": 0,
    "audioEndMs": 420
  }
}
```

`truncate` tells OpenAI how much of the answer the user heard. Local voice uses it to tell a "stop" that is meant for the voice from one that is meant for a task, so send it only if something was still playing. Gemini has no cancel message; it stops when it hears the user talk.

If the user asks the voice to stop listening, the gateway sends:

```json
{ "type": "input.pause_requested", "reason": "voice_command" }
```

Stop the microphone with `endTurn: false` and leave everything else running. Show a button to turn it back on, because a muted microphone can't hear the user ask.

Disconnect:

```json
{ "type": "session.close", "id": "close_1", "detach": true }
```

Closing the WebSocket does the same. Only `task.stop` stops a task.

## Browser client

`hermes-live-voice/browser` works with any framework or none:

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

client.subscribe(({ tasks, unreadNotifications }) => renderInbox(tasks, unreadNotifications));
client.on("transcript.delta", renderTranscript);
client.on("task.completed", renderTaskUpdate);
client.on("task.notification", renderNotification);
client.on("input.pause_requested", () => audio.stopMicrophone({ endTurn: false }));
client.on("error", renderError);

const audio = new HermesLiveAudio(client, { workletUrl: "/mic-worklet.js" });
await client.connect();
client.sendText("Inspect this repository while we discuss the next task");
```

Task methods return the request id:

```js
client.listTasks({ limit: 50 });
client.getTask(taskId);
client.followUpTask(taskId, "Apply the fix, then rerun the checks.");
client.stopTask(taskId, "user cancelled");
client.acknowledgeNotification(taskId, notificationId);
```

If audio arrives faster than it can be played or sent, the client emits `audio.dropped`. It keeps up to two minutes of audio to play. A message type it doesn't know emits `unknownmessage`; a malformed one closes the connection.

## HTTP

`GET /ready` says whether the gateway, Hermes, the voice provider and the task file are ready. It doesn't open a voice session.

`GET /v1/capabilities` lists the protocol version, audio formats, task limits, and features.

`GET /v1/conversations?limit=20&offset=0` lists Hermes chats. `POST /v1/conversations` creates one, with an optional `{ "title": "Voice planning" }`.

`GET /v1/tasks?limit=20` lists the tasks, working ones first. `GET /v1/tasks/<taskId>` gives one with its full result, and `POST /v1/tasks/<taskId>/stop` stops it. They work without a voice session.

A gateway on localhost without a token answers these only when it's called `localhost`, `127.0.0.1` or `host.docker.internal`. Any other `Host` gets a 403, unless it's the one in `HERMES_LIVE_ALLOW_ORIGIN`.

## Errors

Every field has a maximum size. Microphone audio is PCM16 at a sample rate between 8,000 and 192,000 Hz.

An error looks like this:

```json
{
  "type": "session.error",
  "code": "unsupported_protocol_version",
  "message": "Hermes Live protocol v2 is incompatible with supported protocols v3, v4, v5, v6. Upgrade hermes-live-voice and every connected client to the same release before reconnecting.",
  "requestId": "start_1",
  "recoverable": false
}
```

`requestId` is there when the error answers one of your requests. `message` is safe to show to the user.
