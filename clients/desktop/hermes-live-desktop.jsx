// Live Voice for Hermes Desktop and the Hermes Webapp.
//
// Source for plugins/hermes-live/desktop/plugin.js. A Desktop plugin may import
// only the plugin SDK and React, so `npm run build:desktop-plugin` bundles this
// file with the browser client into that single file.

import { Button, host, icons, useValue } from "@hermes/plugin-sdk";
import {
  ACTIVE_TASK_STATES,
  LIVE_CONNECTIONS,
  PLUGIN_ID,
  TASK_STATE_LABELS,
  VoiceController,
  acceptsPcm,
  currentTasks,
  gatewayProblem,
  progressText,
  taskItems,
} from "./voice-controller.js";

function VoiceButton({ voice }) {
  const view = useValue(voice.state);
  const sessionId = useValue(host.state.focusedStoredSessionId);
  const { connection } = view.snapshot;
  const live = LIVE_CONNECTIONS.has(connection);
  const problem = gatewayProblem(view.status);
  const blocked = !live && (!sessionId || Boolean(problem));
  const title = live
    ? "End voice. Background tasks keep running."
    : !sessionId
      ? "Send a message first, then start voice in this chat."
      : problem || "Live Voice: talk while Hermes works on tasks";
  const Icon = connection === "connecting" || connection === "starting"
    ? icons.Loader2
    : live ? icons.Square : icons.Zap;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={live ? "End Live Voice" : "Start Live Voice"}
      aria-pressed={live}
      title={title}
      disabled={blocked || view.busy === "connect" || view.busy === "disconnect"}
      onClick={() => void (live ? voice.stop() : voice.start())}
    >
      <Icon className={connection === "connecting" || connection === "starting" ? "animate-spin" : undefined} />
    </Button>
  );
}

function TaskRow({ voice, item, pending, connected }) {
  const { task, notification } = item;
  const result = task.result ?? {};
  const detail = result.output || result.summary || task.error?.message || "";
  const needsFullResult = task.state === "completed" && result.truncated && result.output === undefined;
  const active = ACTIVE_TASK_STATES.has(task.state);
  return (
    <li data-voice-task={task.taskId} style={{ display: "grid", gap: "0.25rem", padding: "0.375rem 0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {task.title || "Background task"}
        </span>
        <span style={{ opacity: 0.7 }}>{TASK_STATE_LABELS[task.state] ?? task.state}</span>
        {active ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={task.state === "stopping" || pending.includes(`stop:${task.taskId}`)}
            onClick={() => voice.stopTask(task)}
          >
            Stop
          </Button>
        ) : null}
        {notification ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!connected || pending.includes(`ack:${task.taskId}`)}
            onClick={() => voice.markRead(notification)}
          >
            Mark read
          </Button>
        ) : null}
      </div>
      {progressText(task.progress) ? <span style={{ opacity: 0.7 }}>{progressText(task.progress)}</span> : null}
      {detail || needsFullResult ? (
        <details onToggle={(event) => event.currentTarget.open && voice.loadResult(task)}>
          <summary style={{ cursor: "pointer", opacity: 0.8 }}>
            {task.state === "completed" ? "Result" : "Details"}
          </summary>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "16rem", overflow: "auto", margin: "0.25rem 0 0" }}>
            {pending.includes(`get:${task.taskId}`) ? "Loading…" : detail}
          </pre>
        </details>
      ) : null}
    </li>
  );
}

function VoiceStrip({ voice }) {
  const view = useValue(voice.state);
  const { snapshot, notice } = view;
  const connected = snapshot.connection === "ready";
  const live = LIVE_CONNECTIONS.has(snapshot.connection);
  const tasks = currentTasks(view);
  const items = taskItems(tasks);
  const activeCount = tasks.activeTasks.length;
  const showTasks = items.length > 0 && (live || activeCount > 0 || view.tasksOpen || Boolean(notice));
  if (!live && !showTasks && !notice) return null;

  const unreadCount = items.filter((item) => item.notification).length;
  const audio = snapshot.session?.realtime?.audio;
  const hasMicrophone = acceptsPcm(audio?.input);
  const label = !connected
    ? snapshot.connection === "closing" ? "ending…" : "connecting…"
    : view.speaking ? "speaking" : view.microphone ? "listening" : hasMicrophone ? "microphone off" : "connected";
  const pushToTalk = audio?.turnDetection === "disabled";

  return (
    <div role="region" aria-label="Live Voice" style={{ display: "grid", gap: "0.25rem", padding: "0.375rem 0.5rem", fontSize: "0.75rem" }}>
      {live || showTasks ? (
        <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", flexWrap: "wrap" }}>
          <span role="status" style={{ fontWeight: 500 }}>{live ? `Live Voice · ${label}` : "Live Voice · off"}</span>
          {connected && pushToTalk && view.microphone ? <span style={{ opacity: 0.7 }}>Turn the microphone off to send.</span> : null}
          <span style={{ flex: 1 }} />
          {showTasks ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-expanded={view.tasksOpen}
              onClick={() => voice.update({ tasksOpen: !view.tasksOpen })}
            >
              {`Tasks · ${activeCount} running${unreadCount ? ` · ${unreadCount} new` : ""}`}
            </Button>
          ) : null}
          {connected && view.speaking ? (
            <Button type="button" variant="ghost" size="xs" onClick={() => voice.interrupt()}>
              Interrupt
            </Button>
          ) : null}
          {connected && hasMicrophone ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-pressed={view.microphone}
              disabled={view.busy === "microphone"}
              onClick={() => void voice.toggleMicrophone()}
            >
              {view.microphone ? <icons.Mic /> : <icons.MicOff />}
              {view.microphone ? (pushToTalk ? "Send" : "Mute") : "Unmute"}
            </Button>
          ) : null}
        </div>
      ) : null}
      {showTasks && view.tasksOpen ? (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, maxHeight: "40vh", overflow: "auto" }}>
          {items.map((item) => (
            <TaskRow key={item.task.taskId} voice={voice} item={item} pending={view.pending} connected={connected} />
          ))}
        </ul>
      ) : null}
      {notice ? (
        <div role={notice.tone === "danger" ? "alert" : "status"} style={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
          <span style={{ flex: 1, opacity: 0.85 }}>{notice.text}</span>
          <Button type="button" variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={() => voice.notify()}>
            <icons.X />
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export default {
  id: PLUGIN_ID,
  name: "Live Voice",
  register(ctx) {
    const voice = new VoiceController(ctx);
    ctx.registerMany([
      { id: "voice", area: "composer.actions", order: 45, render: () => <VoiceButton voice={voice} /> },
      { id: "strip", area: "composer.top", render: () => <VoiceStrip voice={voice} /> },
    ]);
  },
};
