import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import React, { act } from "react";
import { Window } from "happy-dom";
import WebSocket, { WebSocketServer } from "ws";
import { afterEach, describe, expect, it, vi } from "vitest";
import { host, sibling } from "./fixtures/hermes-plugin-sdk.js";

const bundleUrl = new URL("../plugins/live-voice/desktop/plugin.js", import.meta.url);
const sdkPath = fileURLToPath(new URL("./fixtures/hermes-plugin-sdk.js", import.meta.url));
const loadDir = new URL("../node_modules/.cache/hermes-live-desktop-test/", import.meta.url);
const taskId = "task_0123456789abcdef0123456789abcdef";
const runningTask = {
  taskId, kind: "background", rootTaskId: taskId, state: "running",
  sequence: 1, createdAt: 1_000, updatedAt: 2_000, title: "Repository audit",
};
const cleanups = [];
let loads = 0;

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllGlobals();
  host.state.focusedStoredSessionId.set(null);
  delete host.openSession;
  sibling.url = null;
  sibling.calls.length = 0;
});

describe("Hermes Desktop plugin bundle", () => {
  it("imports only what Hermes lets a Desktop plugin import", async () => {
    const source = await readFile(bundleUrl, "utf8");
    const specifiers = [...source.matchAll(/^import\s[^;]*?from\s*"([^"]+)"/gmu)].map((match) => match[1]);
    expect(new Set(specifiers)).toEqual(new Set(["@hermes/plugin-sdk", "react/jsx-runtime"]));
    expect(source).not.toMatch(/\bimport\s*\(/u);
  });

  it("asks for a first message when Hermes can't open a chat for the plugin", async () => {
    const page = await mountDesktop({ chatId: null });
    expect(page.areas).toEqual(["composer.actions", "composer.top"]);
    expect(page.button("Start Live Voice").title).toContain("Send a message first");
    await page.click("Start Live Voice");
    expect(page.text()).toContain("Send a message first");
    expect(page.requests).toEqual([]);
  });

  it("starts a chat when there isn't one yet, and shows it", async () => {
    host.openSession = vi.fn(async (id) => host.state.focusedStoredSessionId.set(id));
    const page = await mountDesktop({ chatId: null });
    await page.click("Start Live Voice");
    await page.waitFor(() => expect(page.requests[0]?.type).toBe("session.start"));
    expect(page.requests[0].conversation).toEqual({ mode: "new" });
    await page.waitFor(() => expect(host.openSession).toHaveBeenCalledWith("chat_new"));
    await page.waitFor(() => expect(page.text()).toContain("Live Voice · connected"));
    expect(page.requests.some((message) => message.type === "session.close")).toBe(false);
  });

  it("says how to install the gateway when only the plugin is installed", async () => {
    const page = await mountDesktop({ status: { configured: true, reachable: false } });
    await page.click("Start Live Voice");
    await page.waitFor(() => expect(page.text()).toContain("npm install -g hermes-live-voice"));
    expect(page.requests).toEqual([]);
  });

  it("resumes the focused chat through the Webapp's ticketed socket", async () => {
    const page = await mountDesktop({ mint: "webapp" });
    await page.click("Start Live Voice");
    await page.waitFor(() => expect(page.requests[0]?.type).toBe("session.start"));
    expect(page.requests[0].conversation).toEqual({ mode: "resume", sessionId: "chat_1" });
    expect(page.protocols[0]).toBe("hermes-plugin-ticket.fixture");
    expect(page.mintCalls[0]).toEqual({ path: "/live", pluginId: "live-voice" });
    await page.waitFor(() => expect(page.text()).toContain("Live Voice · connected"));
    expect(page.text()).toContain("This voice provider has no microphone input.");
  });

  it("uses the Desktop grant URL as is and falls back to the sibling URL for remote backends", async () => {
    const desktop = await mountDesktop({ mint: "desktop" });
    await desktop.click("Start Live Voice");
    await desktop.waitFor(() => expect(desktop.requests[0]?.type).toBe("session.start"));
    expect(desktop.protocols[0]).toBeUndefined();

    const remote = await mountDesktop({ mint: "remote" });
    await remote.click("Start Live Voice");
    await remote.waitFor(() => expect(remote.requests[0]?.type).toBe("session.start"));
    expect(sibling.calls.at(-1)).toEqual({ route: {}, path: "/api/plugins/live-voice/live" });
  });

  it("does not connect when Hermes refuses the socket", async () => {
    const page = await mountDesktop({ mint: "refused" });
    await page.click("Start Live Voice");
    await page.waitFor(() => expect(page.text()).toContain("Hermes refused the voice connection"));
    expect(page.requests).toHaveLength(0);
  });

  it("tells the user how to fix a blocked microphone", async () => {
    const page = await mountDesktop({ microphone: true });
    await page.click("Start Live Voice");
    await page.waitFor(() => expect(page.text()).toContain("Microphone access is blocked."));
    expect(page.text()).toContain("Live Voice · microphone off");
    expect(page.button("Unmute")).toBeDefined();
  });

  it("stops one exact task, and marks its result as read when the list closes", async () => {
    const page = await mountDesktop({ tasks: [runningTask] });
    await page.click("Start Live Voice");
    await page.waitFor(() => expect(page.text()).toContain("Tasks · 1 running"));
    await page.click("Tasks · 1 running");
    await page.click("Stop");
    await page.waitFor(() => expect(page.requests.find((request) => request.type === "task.stop")?.taskId).toBe(taskId));

    await page.send({ type: "task.completed", taskId, sequence: 3, occurredAt: 3_000,
      result: { summary: "Audit done", output: "Audit done", truncated: false } });
    await page.send({ type: "task.notification", taskId, sequence: 4, occurredAt: 3_100, notification: {
      notificationId: "note_1", kind: "completed", delivery: "when_idle", createdAt: 3_100,
      message: "“Repository audit” is done.", acknowledged: false,
    } });
    await page.waitFor(() => expect(page.text()).toContain("Done · new"));
    expect(page.requests.some((request) => request.type === "task.notification.ack")).toBe(false);
    await page.click("Tasks · 1 new");
    await page.waitFor(() => expect(page.requests.find((request) => request.type === "task.notification.ack")).toMatchObject({
      taskId, notificationId: "note_1",
    }));
  });

  it("lists, opens, and stops background tasks while voice is off", async () => {
    const doneId = "task_fedcba9876543210fedcba9876543210";
    const gatewayTasks = [runningTask, {
      ...runningTask, taskId: doneId, rootTaskId: doneId, state: "completed", title: "Release notes",
      result: { summary: "Short", truncated: true },
    }];
    const page = await mountDesktop({ gatewayTasks });
    await page.waitFor(() => expect(page.text()).toContain("Live Voice · off"));
    await page.click("Tasks · 1 running");
    expect(page.text()).toContain("Repository audit");

    gatewayTasks[1] = { ...gatewayTasks[1], result: { summary: "Short", output: "The whole result", truncated: false } };
    await page.openDetails(doneId);
    await page.waitFor(() => expect(page.text()).toContain("The whole result"));

    await page.click("Stop");
    await page.waitFor(() => expect(page.rest).toContainEqual([`/tasks/${taskId}/stop`, "POST"]));
    await page.waitFor(() => expect(page.text()).toContain("Stopping"));
    expect(page.requests).toHaveLength(0);
  });

  it("says when a task finishes while voice is off", async () => {
    const gatewayTasks = [runningTask];
    const page = await mountDesktop({ gatewayTasks });
    await page.waitFor(() => expect(page.text()).toContain("Tasks · 1 running"));
    gatewayTasks[0] = { ...runningTask, sequence: 5, state: "failed",
      error: { code: "task_interrupted", message: "Hermes restarted before this task finished.", recoverable: false } };
    await page.tick();
    await page.waitFor(() => expect(page.text()).toContain("“Repository audit”: Hermes restarted before this task finished."));
  });

  it("ends voice when the user switches chats and keeps tasks running", async () => {
    const page = await mountDesktop();
    await page.click("Start Live Voice");
    await page.waitFor(() => expect(page.button("End Live Voice")).toBeDefined());
    await act(async () => host.state.focusedStoredSessionId.set("chat_2"));
    await page.waitFor(() => expect(page.requests.some((request) => request.type === "session.close")).toBe(true));
    await page.waitFor(() => expect(page.text()).toContain("Voice ended because you switched chats."));
    await page.click("Start Live Voice");
    await page.waitFor(() => expect(page.requests.filter((request) => request.type === "session.start")).toHaveLength(2));
    expect(page.requests.filter((request) => request.type === "session.start")[1].conversation)
      .toEqual({ mode: "resume", sessionId: "chat_2" });
  });
});

async function loadPlugin() {
  // Hermes resolves @hermes/plugin-sdk itself; point the shipped file at the fixture.
  const source = await readFile(bundleUrl, "utf8");
  await mkdir(loadDir, { recursive: true });
  const target = new URL(`plugin-${++loads}.mjs`, loadDir);
  await writeFile(target, source.replaceAll('"@hermes/plugin-sdk"', JSON.stringify(sdkPath)));
  return (await import(target.href)).default;
}

async function mountDesktop({ chatId = "chat_1", mint = "webapp", status, tasks = [], gatewayTasks = [], microphone = false } = {}) {
  host.state.focusedStoredSessionId.set(chatId);
  const window = new Window({ url: "http://127.0.0.1:9120/", settings: {
    disableJavaScriptEvaluation: true, disableJavaScriptFileLoading: true,
  } });
  const getUserMedia = async () => {
    throw Object.assign(new Error("Permission denied"), { name: "NotAllowedError" });
  };
  for (const [name, value] of Object.entries({
    window, document: window.document, HTMLElement: window.HTMLElement, WebSocket, IS_REACT_ACT_ENVIRONMENT: true,
    navigator: { userAgent: window.navigator.userAgent, mediaDevices: { getUserMedia } },
    AudioContext: class { state = "running"; async resume() {} async close() {} },
  })) vi.stubGlobal(name, value);

  const server = new WebSocketServer({ host: "127.0.0.1", port: 0, handleProtocols: (protocols) => [...protocols][0] ?? false });
  await once(server, "listening");
  const url = `ws://127.0.0.1:${server.address().port}/api/plugins/live-voice/live`;
  const requests = [];
  const protocols = [];
  server.on("connection", (socket, request) => {
    protocols.push(request.headers["sec-websocket-protocol"]);
    socket.on("message", (raw) => {
      const message = JSON.parse(raw.toString());
      requests.push(message);
      const send = (value) => socket.send(JSON.stringify(value));
      if (message.type === "session.start") {
        send({ type: "session.ready", protocolVersion: 6, sessionId: `live_${requests.length}`, model: "fixture",
          hermes: { model: "fixture-hermes" },
          realtime: { provider: "mock", model: "fixture", audio: {
            input: microphone ? { enabled: true, mimeType: "audio/pcm;rate=24000" } : { enabled: false },
            output: { enabled: false }, turnDetection: "server_vad" } },
          conversation: { mode: message.conversation.mode, sessionId: message.conversation.sessionId ?? "chat_new", title: "Chat" },
          tasks: { scope: "owner", sequence: "per_task", reconnect: "snapshot", durable: true, parallel: false, maxConcurrent: 1, maxRetained: 200,
            supports: { list: true, get: true, stop: true, followUp: true, resume: false, notificationAck: true } },
        });
        send({ type: "task.snapshot", reason: "initial", tasks, truncated: false });
      } else if (message.type === "session.close") socket.close(1000, "detached");
      else if (message.type === "task.stop") send({ type: "task.stopping", requestId: message.id, taskId: message.taskId, sequence: 2, occurredAt: 2_500 });
    });
  });

  const mintCalls = [];
  window.hermesDesktop = { getPluginWsUrl: async (options) => {
    mintCalls.push(options);
    if (mint === "webapp") return { url, protocols: ["hermes-plugin-ticket.fixture"] };
    if (mint === "desktop") return url;
    if (mint === "refused") return { refused: "permission" };
    return null;
  } };
  sibling.url = url;

  const plugin = await loadPlugin();
  const contributions = [];
  const disposers = [];
  const intervals = [];
  const rest = [];
  const ctx = {
    registerMany: (items) => contributions.push(...items),
    rest: async (path, { method = "GET" } = {}) => {
      rest.push([path, method]);
      if (path === "/status") return status ?? { configured: true, reachable: true, ready: true };
      if (path === "/tasks") return { object: "list", tasks: gatewayTasks };
      const [, id, stop] = /^\/tasks\/([^/]+)(\/stop)?$/u.exec(path);
      const task = gatewayTasks.find((item) => item.taskId === id);
      return { object: "hermes_live.task", task: stop ? { ...task, state: "stopping" } : task };
    },
    setInterval: (callback, ms) => {
      intervals.push(callback);
      const timer = setInterval(callback, ms);
      disposers.push(() => clearInterval(timer));
    },
    onDispose: (dispose) => disposers.push(dispose),
  };
  expect(plugin.id).toBe("live-voice");
  plugin.register(ctx);

  const { createRoot } = await import("react-dom/client");
  const container = window.document.createElement("div");
  window.document.body.appendChild(container);
  const root = createRoot(container);
  cleanups.push(async () => {
    await act(async () => root.unmount());
    for (const dispose of disposers.reverse()) await dispose();
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
    await window.happyDOM.abort();
  });
  await act(async () => root.render(React.createElement(React.Fragment, null,
    ...contributions.map((item) => React.createElement("div", { key: item.id, "data-area": item.area }, item.render())))));

  const button = (label) => [...window.document.querySelectorAll("button")]
    .find((item) => item.getAttribute("aria-label") === label || item.textContent.startsWith(label));
  const waitFor = async (assertion) => vi.waitFor(async () => {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    assertion();
  });
  return {
    areas: contributions.map((item) => item.area),
    requests, protocols, mintCalls, button, waitFor, rest,
    tick: () => act(async () => { for (const callback of intervals) await callback(); }),
    openDetails: (id) => act(async () => {
      const details = window.document.querySelector(`[data-voice-task="${id}"] details`);
      details.open = true;
      details.dispatchEvent(new window.Event("toggle"));
    }),
    text: () => window.document.body.textContent,
    async click(label) { await act(async () => {
      button(label).click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    }); },
    async send(message) { await act(async () => {
      for (const socket of server.clients) socket.send(JSON.stringify(message));
      await new Promise((resolve) => setTimeout(resolve, 5));
    }); },
  };
}
