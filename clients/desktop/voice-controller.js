// The Live Voice session behind the Desktop plugin: one per window, shared by
// the composer button and the strip above it. Kept free of JSX so tests can
// drive it without React.

import { atom, host, resolveSiblingWsUrl } from "@hermes/plugin-sdk";
import { HermesLiveAudio, HermesLiveClient } from "../browser/hermes-live-client.js";

/* global MIC_WORKLET_SOURCE */

export const PLUGIN_ID = "live-voice";
export const ACTIVE_TASK_STATES = new Set(["accepted", "queued", "running", "stopping"]);
export const LIVE_CONNECTIONS = new Set(["connecting", "starting", "ready", "closing"]);
const STATUS_REFRESH_MS = 15_000;
const RUNNING_TASKS_REFRESH_MS = 3_000;
const MAX_LISTED_TASKS = 12;

export const TASK_STATE_LABELS = {
  accepted: "Accepted",
  queued: "Queued",
  running: "Running",
  stopping: "Stopping",
  completed: "Done",
  failed: "Failed",
  cancelled: "Stopped",
  unknown: "Check status",
};

function clamp(text, maximum = 300) {
  const value = typeof text === "string" ? text : "";
  return value.length > maximum ? `${value.slice(0, maximum)}…` : value;
}

export function microphoneError(error) {
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return "Microphone access is blocked. Allow it for Hermes in your browser or system settings, then press Unmute.";
  }
  if (error?.name === "NotFoundError") return "No microphone was found. Connect one, then press Unmute.";
  if (error?.name === "NotReadableError") return "Another app is using the microphone. Close it, then press Unmute.";
  return errorText(error, "The microphone could not start.");
}

function errorText(error, fallback) {
  const message = error && typeof error.message === "string" ? error.message : "";
  return message ? clamp(message.replace(/([?&](?:token|ticket)=)[^&\s)]+/giu, "$1[redacted]")) : fallback;
}

export function acceptsPcm(audio) {
  const mimeType = audio?.mimeType ?? "";
  return audio?.enabled !== false && (!mimeType || /^audio\/pcm(?:;|$)/iu.test(mimeType));
}

export function gatewayProblem(status) {
  if (!status || status.loading) return "Checking the Live Voice gateway…";
  if (status.configured === false) return "The Live Voice address in Hermes is not valid. Run `hermes-live setup`.";
  if (status.reachable === false) {
    return "Live Voice needs its gateway running. To install it: `npm install -g hermes-live-voice`, then `hermes-live setup`. Already installed? Run `hermes-live doctor`.";
  }
  if (status.error === "wrong_gateway_service") return "Another app is using the Live Voice port. Run `hermes-live setup`.";
  if (status.error === "gateway_auth_failed") return "The gateway did not accept Hermes's token. Run `hermes-live setup`.";
  if (status.ready !== true) {
    return status.provider === "local"
      ? "Local voice is still loading or has stopped. Try again in a minute, or run `hermes-live doctor`."
      : "The voice provider or Hermes is not ready. Run `hermes-live doctor`.";
  }
  return "";
}

/** Why voice cannot start in this chat, or an empty string when it can. */
export function startProblem(status, sessionId) {
  // Without a saved chat, voice makes one. Older Hermes versions can't show it.
  const hasChat = sessionId || typeof host.openSession === "function";
  return gatewayProblem(status) || (hasChat ? "" : "Send a message first, then start voice in this chat.");
}

/** The voice session reports its own tasks. Without one, list what the gateway last returned. */
export function currentTasks({ snapshot, tasks }) {
  if (snapshot.connection === "ready" || snapshot.connection === "closing") return snapshot;
  return {
    activeTasks: tasks.filter((task) => ACTIVE_TASK_STATES.has(task.state)),
    recentTasks: tasks.filter((task) => !ACTIVE_TASK_STATES.has(task.state)),
    unreadNotifications: [],
  };
}

function finishedText(task) {
  if (task.state === "completed") return ["success", `“${task.title}” is done.`];
  if (task.state === "cancelled") return ["neutral", `“${task.title}” was stopped.`];
  return ["danger", `“${task.title}”: ${task.error?.message ?? "Hermes did not finish this task."}`];
}

export function taskItems(snapshot) {
  const tasks = new Map();
  for (const task of [...snapshot.activeTasks, ...snapshot.recentTasks]) {
    if (task?.taskId && !tasks.has(task.taskId)) tasks.set(task.taskId, task);
  }
  const unread = new Map();
  for (const notification of snapshot.unreadNotifications) {
    if (tasks.has(notification.taskId) && !unread.has(notification.taskId)) {
      unread.set(notification.taskId, notification);
    }
  }
  const items = [];
  const seen = new Set();
  const add = (task) => {
    if (!task || seen.has(task.taskId)) return;
    seen.add(task.taskId);
    items.push({ task, notification: unread.get(task.taskId) });
  };
  snapshot.activeTasks.forEach(add);
  unread.forEach((_notification, taskId) => add(tasks.get(taskId)));
  snapshot.recentTasks.forEach(add);
  return items.slice(0, MAX_LISTED_TASKS);
}

export function progressText(progress) {
  if (!progress?.message) return "";
  const amount = progress.percent !== undefined
    ? `${Math.round(progress.percent)}%`
    : progress.current !== undefined && progress.total !== undefined
      ? `${progress.current}/${progress.total}`
      : "";
  return [progress.message, amount].filter(Boolean).join(" · ");
}

/** One voice session per window, shared by the composer button and the strip above it. */
export class VoiceController {
  constructor(ctx) {
    this.ctx = ctx;
    this.protocols = undefined;
    this.boundSessionId = null;
    this.audio = null;
    this.audioListeners = [];
    this.requests = new Map();
    this.workletUrl = URL.createObjectURL(new Blob([MIC_WORKLET_SOURCE], { type: "text/javascript" }));
    this.client = new HermesLiveClient({
      webSocketUrlProvider: () => this.socketUrl(),
      webSocketFactory: (url) => {
        const protocols = this.protocols;
        this.protocols = undefined;
        return protocols ? new WebSocket(url, protocols) : new WebSocket(url);
      },
    });
    this.state = atom({
      status: { loading: true },
      snapshot: this.client.getSnapshot(),
      microphone: false,
      speaking: false,
      busy: "",
      notice: null,
      pending: [],
      tasks: [],
      tasksOpen: false,
    });
    this.listen();
    ctx.setInterval(() => void this.refreshStatus(), STATUS_REFRESH_MS);
    ctx.setInterval(() => {
      if (this.state.get().tasks.some((task) => ACTIVE_TASK_STATES.has(task.state))) void this.refreshTasks();
    }, RUNNING_TASKS_REFRESH_MS);
    ctx.onDispose(host.state.focusedStoredSessionId.listen((sessionId) => this.followChat(sessionId)));
    ctx.onDispose(() => void this.dispose());
    void this.refreshStatus();
  }

  update(patch) {
    this.state.set({ ...this.state.get(), ...patch });
  }

  notify(tone, text) {
    this.update({ notice: text ? { tone, text } : null });
  }

  async refreshStatus() {
    if (LIVE_CONNECTIONS.has(this.state.get().snapshot.connection)) return;
    try {
      this.update({ status: await this.ctx.rest("/status") });
    } catch (error) {
      this.update({ status: { reachable: false, error: errorText(error, "Live Voice is unavailable.") } });
    }
    if (this.state.get().status.reachable) await this.refreshTasks();
  }

  get voiceReady() {
    return this.client.getSnapshot().connection === "ready";
  }

  // Tasks outlive the voice session, so follow them over HTTP while voice is off.
  async refreshTasks() {
    if (this.voiceReady) return;
    let tasks;
    try {
      ({ tasks } = await this.ctx.rest("/tasks"));
    } catch {
      return; // refreshStatus reports an unreachable gateway.
    }
    if (this.voiceReady || !Array.isArray(tasks)) return;
    const previous = new Map(this.state.get().tasks.map((task) => [task.taskId, task]));
    const finished = tasks.find((task) => !ACTIVE_TASK_STATES.has(task.state)
      && ACTIVE_TASK_STATES.has(previous.get(task.taskId)?.state));
    // The list carries summaries, so keep a full result that was already opened.
    this.update({ tasks: tasks.map((task) => {
      const known = previous.get(task.taskId);
      return known?.sequence === task.sequence && known.result?.output !== undefined ? known : task;
    }) });
    if (finished) this.notify(...finishedText(finished));
  }

  // A local Desktop mints a one-use grant for this plugin's socket; the Webapp
  // returns a URL plus a single-use subprotocol ticket. A token-mode remote has
  // neither, and reaches the same route with the gateway's token.
  async socketUrl() {
    const mint = window.hermesDesktop?.getPluginWsUrl;
    let target = typeof mint === "function" ? await mint({ path: "/live", pluginId: PLUGIN_ID }) : null;
    if (target && typeof target === "object" && "refused" in target) {
      throw new Error("Hermes refused the voice connection. Check the permissions of your Hermes folder.");
    }
    target ??= await resolveSiblingWsUrl({}, `/api/plugins/${PLUGIN_ID}/live`);
    if (typeof target === "string") {
      this.protocols = undefined;
      return target;
    }
    this.protocols = target.protocols;
    return target.url;
  }

  ensureAudio() {
    if (this.audio && this.audio.microphoneState !== "disposed") return this.audio;
    const audio = new HermesLiveAudio(this.client, { workletUrl: this.workletUrl });
    this.audio = audio;
    this.audioListeners = [
      audio.on("microphone", (event) => this.update({ microphone: Boolean(event.active) })),
      audio.on("playback", (event) => this.update({ speaking: Boolean(event.active) })),
      audio.on("error", (event) => this.notify("danger", errorText(event.error, "Audio failed."))),
      audio.on("audio.dropped", () => this.notify("warning", "Part of the reply was dropped because playback fell behind.")),
    ];
    return audio;
  }

  releaseAudio() {
    const audio = this.audio;
    this.audio = null;
    this.audioListeners.forEach((stop) => stop());
    this.audioListeners = [];
    if (audio) void audio.dispose();
  }

  listen() {
    const client = this.client;
    const finishRequest = (requestId) => {
      this.requests.delete(requestId);
      this.update({ pending: [...this.requests.values()] });
    };
    this.clientListeners = [
      client.subscribe((snapshot) => this.update({ snapshot })),
      client.on("audio.output", (message) => {
        this.audio?.play(message).catch((error) => this.notify("danger", errorText(error, "The reply could not be played.")));
      }),
      client.on("response.cancelled", () => this.audio?.clearPlayback()),
      client.on("response.failed", (message) => {
        this.audio?.clearPlayback();
        this.notify("danger", clamp(message.error));
      }),
      client.on("input.speech_started", () => this.audio?.interrupt("user started speaking")),
      client.on("input.pause_requested", () => {
        void this.audio?.stopMicrophone({ endTurn: false })
          .then(() => this.notify("neutral", "Microphone paused by voice command."))
          .catch((error) => this.notify("warning", errorText(error, "The microphone did not pause.")));
      }),
      client.on("task.notification", (message) => {
        if (!message.notification.acknowledged && !this.state.get().tasksOpen) this.notify("success", clamp(message.notification.message));
      }),
      client.on("task.failed", (message) => this.notify("danger", clamp(message.error.message))),
      client.on("task.unknown", (message) => this.notify("warning", clamp(message.error.message))),
      client.on("request.succeeded", (event) => {
        finishRequest(event.requestId);
        if (event.request.type === "task.get" && event.response.tasks.length === 0) {
          this.notify("warning", "This task is no longer kept by the gateway.");
        }
      }),
      client.on("request.failed", (event) => {
        finishRequest(event.requestId);
        this.notify("danger", clamp(event.error.message));
      }),
      client.on("error", (event) => this.notify("danger", errorText(event.error, "Live Voice reported an error."))),
      client.on("close", (event) => {
        this.releaseAudio();
        this.requests.clear();
        const { activeTasks, recentTasks } = this.client.getSnapshot();
        this.update({ microphone: false, speaking: false, busy: "", pending: [], tasks: [...activeTasks, ...recentTasks] });
        if (event && !event.clean) this.notify("warning", "Voice disconnected. Tasks keep running.");
        else if (this.state.get().notice?.tone === "neutral") this.notify();
        void this.refreshStatus();
      }),
    ];
  }

  async run(action, work) {
    this.update({ busy: action, notice: null });
    try {
      await work();
    } catch (error) {
      this.notify("danger", errorText(error, "That did not work. Run `hermes-live doctor`."));
    } finally {
      this.update({ busy: "" });
    }
  }

  /** The composer button. When voice cannot start, it says why. */
  async toggle() {
    if (LIVE_CONNECTIONS.has(this.state.get().snapshot.connection)) return this.stop();
    const problem = () => startProblem(this.state.get().status, host.state.focusedStoredSessionId.get());
    if (problem()) await this.refreshStatus(); // The gateway may have started since the last check.
    return problem() ? this.notify("neutral", problem()) : this.start();
  }

  start() {
    const sessionId = host.state.focusedStoredSessionId.get();
    this.boundSessionId = sessionId;
    // Created inside the click so the browser lets it play audio.
    const audio = this.ensureAudio();
    void audio.primePlayback().catch(() => undefined);
    return this.run("connect", async () => {
      const session = await this.client.connect({
        conversation: sessionId ? { mode: "resume", sessionId } : { mode: "new" },
      });
      if (host.state.focusedStoredSessionId.get() !== sessionId) {
        await this.client.disconnect("chat changed while connecting");
        return;
      }
      if (!sessionId) {
        this.boundSessionId = session.conversation.sessionId;
        await host.openSession(this.boundSessionId);
        if (!this.voiceReady) return; // The user went to another chat instead.
      }
      const input = this.client.getSnapshot().session?.realtime?.audio?.input;
      if (!acceptsPcm(input)) {
        this.notify("neutral", "Connected. This voice provider has no microphone input.");
        return;
      }
      try {
        await this.ensureAudio().startMicrophone();
      } catch (error) {
        this.notify("warning", microphoneError(error));
      }
    });
  }

  stop(reason = "ended from Hermes Desktop") {
    void this.audio?.stopMicrophone({ endTurn: false }).catch(() => undefined);
    return this.run("disconnect", () => this.client.disconnect(reason));
  }

  followChat(sessionId) {
    const { connection } = this.state.get().snapshot;
    if (!LIVE_CONNECTIONS.has(connection) || sessionId === this.boundSessionId) return;
    this.audio?.clearPlayback();
    void this.stop("chat changed").then(() => this.notify("neutral", "Voice ended because you switched chats. Tasks keep running."));
  }

  toggleMicrophone() {
    const audio = this.ensureAudio();
    return this.state.get().microphone
      ? this.run("microphone", () => audio.stopMicrophone({ endTurn: true }))
      : this.run("microphone", () => audio.startMicrophone().catch((error) => {
        this.notify("warning", microphoneError(error));
      }));
  }

  interrupt() {
    try {
      if (this.audio) this.audio.interrupt("interrupted from Hermes Desktop");
      else this.client.cancelResponse("interrupted from Hermes Desktop");
    } catch (error) {
      this.notify("danger", errorText(error, "Speech could not be interrupted."));
    }
  }

  request(key, send) {
    if ([...this.requests.values()].includes(key)) return;
    try {
      this.requests.set(send(), key);
      this.update({ pending: [...this.requests.values()] });
    } catch (error) {
      this.notify("danger", errorText(error, "The gateway did not accept that request."));
    }
  }

  /** Runs a task request over HTTP and puts the task it returns in the list. */
  async requestOverHttp(key, path, options) {
    if (this.requests.has(key)) return;
    this.requests.set(key, key);
    this.update({ pending: [...this.requests.values()] });
    try {
      const { task } = await this.ctx.rest(path, options);
      this.update({ tasks: this.state.get().tasks.map((item) => (item.taskId === task.taskId ? task : item)) });
    } catch (error) {
      this.notify("danger", errorText(error, "The gateway did not accept that request."));
    } finally {
      this.requests.delete(key);
      this.update({ pending: [...this.requests.values()] });
    }
  }

  stopTask(task) {
    const key = `stop:${task.taskId}`;
    if (!this.voiceReady) return this.requestOverHttp(key, `/tasks/${task.taskId}/stop`, { method: "POST" });
    this.request(key, () => this.client.stopTask(task.taskId, "stopped from Hermes Desktop"));
  }

  /** Closing the list marks what it showed as read. */
  toggleTasks() {
    const open = !this.state.get().tasksOpen;
    this.update({ tasksOpen: open, ...(open ? { notice: null } : {}) });
    if (open || !this.voiceReady) return;
    for (const { notification } of taskItems(this.state.get().snapshot)) {
      if (!notification) continue;
      this.request(`ack:${notification.taskId}`, () =>
        this.client.acknowledgeNotification(notification.taskId, notification.notificationId));
    }
  }

  loadResult(task) {
    if (!task.result?.truncated || task.result.output !== undefined) return;
    const key = `get:${task.taskId}`;
    if (!this.voiceReady) return this.requestOverHttp(key, `/tasks/${task.taskId}`);
    this.request(key, () => this.client.getTask(task.taskId));
  }

  async dispose() {
    this.clientListeners.forEach((stop) => stop());
    this.releaseAudio();
    URL.revokeObjectURL(this.workletUrl);
    await this.client.disconnect("plugin unloaded").catch(() => undefined);
  }
}
