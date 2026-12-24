import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { Server as HttpServer, get as httpGet } from "node:http";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { AppConfig } from "../src/config.js";
import type { HermesRunsPort } from "../src/application/live-gateway/ports/hermes-runs.port.js";
import { LiveGatewaySession } from "../src/application/live-gateway/live-gateway-session.js";
import type { Logger } from "../src/logger.js";
import { MockLiveAdapter } from "../src/adapters/outbound/realtime/mock-live.adapter.js";
import { FileTaskStore } from "../src/adapters/outbound/task-store/file-task-store.js";
import { createTaskRecord, transitionTask } from "../src/domain/tasks/index.js";
import {
  startServer,
  type TaskSupervisorRuntime,
} from "../src/adapters/inbound/http/server.js";

const openServers: Array<{ close(): Promise<void> }> = [];
const taskStateDirectory = realpathSync(tmpdir());
const taskStateDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(openServers.splice(0).map((server) => server.close()));
  vi.restoreAllMocks();
  for (const directory of taskStateDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("HTTP server", () => {
  it("makes shutdown idempotent while releasing task state once", async () => {
    const taskSupervisor = {
      registerOwner: vi.fn(() => "owner_test"),
      initialize: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      health: vi.fn(async () => undefined),
    } as unknown as TaskSupervisorRuntime;
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      taskSupervisor,
      logger: fakeLogger(),
    });

    const first = server.close();
    const second = server.close();
    expect(second).toBe(first);
    await Promise.all([first, second]);
    expect(taskSupervisor.close).toHaveBeenCalledOnce();
  });

  it("rejects server shutdown when durable task-state shutdown is not clean", async () => {
    const shutdownFailure = new Error("accepted Hermes run ID is not durable");
    const taskSupervisor = {
      registerOwner: vi.fn(() => "owner_test"),
      initialize: vi.fn(async () => undefined),
      close: vi.fn(async () => {
        throw shutdownFailure;
      }),
      health: vi.fn(async () => undefined),
    } as unknown as TaskSupervisorRuntime;
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      taskSupervisor,
      logger: fakeLogger(),
    });

    const firstClose = server.close();
    expect(server.close()).toBe(firstClose);
    await expect(firstClose).rejects.toBe(shutdownFailure);
    expect(taskSupervisor.close).toHaveBeenCalledOnce();
  });

  it("aggregates live-session and task-state shutdown failures after forcing transport cleanup", async () => {
    const sessionFailure = new Error("live session missed its cleanup contract");
    const taskStateFailure = new Error("task-state lock release failed");
    vi.spyOn(LiveGatewaySession.prototype, "close").mockRejectedValue(sessionFailure);
    const taskSupervisor = {
      registerOwner: vi.fn(() => "owner_test"),
      initialize: vi.fn(async () => undefined),
      close: vi.fn(async () => {
        throw taskStateFailure;
      }),
      health: vi.fn(async () => undefined),
    } as unknown as TaskSupervisorRuntime;
    const logger = fakeLogger();
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      taskSupervisor,
      logger,
    });
    const socket = await openUncooperativeWebSocket(server.url);
    try {
      const failure = await server.close().then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(AggregateError);
      expect((failure as AggregateError).errors).toEqual([sessionFailure, taskStateFailure]);
      expect(taskSupervisor.close).toHaveBeenCalledOnce();
      expect(logger.error).toHaveBeenCalledWith(
        "live session cleanup failed",
        expect.objectContaining({ error: sessionFailure.message }),
      );
    } finally {
      socket.destroy();
    }
  });

  it("handles an early HTTP close rejection until ordered shutdown aggregation observes it", async () => {
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    const socket = await openUncooperativeWebSocket(server.url);
    const earlyCloseFailure = new Error("HTTP close callback failed early");
    const originalClose = HttpServer.prototype.close;
    vi.spyOn(LiveGatewaySession.prototype, "close").mockImplementation(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
    });
    vi.spyOn(HttpServer.prototype, "close").mockImplementation(function (
      this: HttpServer,
      callback?: (error?: Error) => void,
    ) {
      const result = originalClose.call(this);
      queueMicrotask(() => callback?.(earlyCloseFailure));
      return result;
    });
    const unhandled: unknown[] = [];
    const captureUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", captureUnhandled);
    try {
      await expect(server.close()).rejects.toBe(earlyCloseFailure);
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", captureUnhandled);
      socket.destroy();
    }
  });

  it("forces an uncooperative WebSocket closed and releases the task-store lock", async () => {
    const config = testConfig();
    const first = await startServer({
      config,
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    const socket = await openUncooperativeWebSocket(first.url);
    let shutdownTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await expect(Promise.race([
        first.close(),
        new Promise<never>((_resolve, reject) => {
          shutdownTimeout = setTimeout(
            () => reject(new Error("server shutdown remained blocked by WebSocket peer")),
            3_000,
          );
        }),
      ])).resolves.toBeUndefined();

      const second = await startServer({
        config,
        hermes: fakeHermes(),
        liveModel: new MockLiveAdapter(),
        logger: fakeLogger(),
      });
      await second.close();
    } finally {
      if (shutdownTimeout) clearTimeout(shutdownTimeout);
      socket.destroy();
    }
  });

  it("serves health and capabilities", async () => {
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    await expect(fetch(`${server.url}/health`).then((res) => res.json())).resolves.toMatchObject({
      status: "ok",
      service: "hermes-live",
    });
    await expect(fetch(`${server.url}/v1/capabilities`).then((res) => res.json())).resolves.toMatchObject({
      object: "hermes_live.capabilities",
      protocolVersion: 6,
      supportedProtocolVersions: [3, 4, 5, 6],
      realtime: {
        provider: "openai",
        model: "gpt-realtime-2",
        audio: {
          input: { enabled: true, mimeType: "audio/pcm;rate=24000", recommendedFrameMs: 50 },
          output: { enabled: true, mimeType: "audio/pcm;rate=24000" },
          turnDetection: "disabled",
        },
      },
      hermes: {
        approvals: {
          uiSupported: false,
          interactive: false,
          fallback: "deny_all_then_stop",
          requiredFeature: "run_approval_response_by_id",
          negotiated: true,
        },
      },
      tasks: {
        scope: "owner",
        durable: true,
        persistence: "local_file",
        disconnectContinuation: true,
        gatewayRestartRecovery: "reconcile_by_upstream_run_id",
        hermesRestartRecovery: false,
        ambiguousDispatch: "fenced_no_automatic_retry",
        maxConcurrent: 3,
        maxQueued: 32,
        maxRetained: 200,
      },
      features: {
        hermes_conversations: true,
        conversation_create: true,
        conversation_resume: true,
        background_tasks: true,
        durable_task_state: true,
        task_reconnect_snapshot: true,
        exact_task_stop: true,
        task_notifications: true,
        openai_realtime: true,
        hermes_approval: false,
        hermes_approval_ui: false,
        hermes_approval_fallback_deny_all: true,
        hermes_approval_fallback_stops_run: true,
        hermes_approval_requires_targeted_response: true,
      },
    });
  });

  it("lists and creates persisted Hermes conversations through the authenticated gateway", async () => {
    const hermes = fakeHermes();
    const server = await startServer({
      config: testConfig(),
      hermes,
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    const listed = await fetch(`${server.url}/v1/conversations?limit=10&offset=2&source=web`);
    expect(listed.status).toBe(200);
    await expect(listed.json()).resolves.toEqual({
      object: "list",
      conversations: [{ id: "session_existing", title: "Existing chat" }],
    });
    expect(hermes.listSessions).toHaveBeenCalledWith({ limit: 10, offset: 2, source: "web" });

    const created = await fetch(`${server.url}/v1/conversations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Voice planning" }),
    });
    expect(created.status).toBe(201);
    await expect(created.json()).resolves.toMatchObject({
      object: "hermes_live.conversation",
      conversation: { id: "session_created", title: "Voice planning" },
    });
    expect(hermes.createSession).toHaveBeenCalledWith({ title: "Voice planning" });

    expect(await fetch(`${server.url}/v1/conversations?limit=-1`).then((response) => response.status)).toBe(400);
    expect(await fetch(`${server.url}/v1/conversations`, {
      method: "POST",
      body: JSON.stringify({ title: "", extra: true }),
    }).then((response) => response.status)).toBe(400);
  });

  it("lists, reads, and stops background tasks without a voice session", async () => {
    const running = transitionTask(
      transitionTask(createTaskRecord({ ownerIdentity: "test", title: "Audit", input: "Audit" }), "dispatching"),
      "running",
      { runId: "run_private" },
    );
    const done = { ...transitionTask(running, "completed", { output: "Full  result" }), taskId: `task_${"d".repeat(32)}` };
    const taskSupervisor = {
      registerOwner: vi.fn(() => "owner_test"),
      initialize: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      health: vi.fn(async () => undefined),
      listActive: vi.fn(async () => [running]),
      list: vi.fn(async () => [done, running]),
      get: vi.fn(async (_ownerId: string, taskId: string) => [running, done].find((task) => task.taskId === taskId)),
      stop: vi.fn(async () => transitionTask(running, "stopping")),
    } as unknown as TaskSupervisorRuntime;
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      taskSupervisor,
      logger: fakeLogger(),
    });
    openServers.push(server);

    const listed = await fetch(`${server.url}/v1/tasks`).then((response) => response.json());
    expect(listed.tasks.map((task: { taskId: string; state: string }) => [task.taskId, task.state]))
      .toEqual([[running.taskId, "running"], [done.taskId, "completed"]]);
    expect(JSON.stringify(listed)).not.toContain("run_private");
    expect(listed.tasks[1].result).toMatchObject({ summary: "Full result", truncated: true });

    const read = await fetch(`${server.url}/v1/tasks/${done.taskId}`).then((response) => response.json());
    expect(read.task.result).toMatchObject({ output: "Full  result", truncated: false });

    const stopUrl = `${server.url}/v1/tasks/${running.taskId}/stop`;
    const stopped = await fetch(stopUrl, { method: "POST" });
    expect(stopped.status).toBe(202);
    await expect(stopped.json()).resolves.toMatchObject({ task: { taskId: running.taskId, state: "stopping" } });
    expect(taskSupervisor.stop).toHaveBeenCalledExactlyOnceWith("owner_test", running.taskId, "stopped by the user");

    const status = (url: string, init?: RequestInit) => fetch(url, init).then((response) => response.status);
    expect(await status(stopUrl)).toBe(405);
    expect(await status(stopUrl, { method: "POST", headers: { origin: "https://elsewhere.example" } })).toBe(403);
    expect(await status(`${server.url}/v1/tasks/task_${"0".repeat(32)}/stop`, { method: "POST" })).toBe(404);
    expect(await status(`${server.url}/v1/tasks/nonsense`)).toBe(404);
    expect(await status(`${server.url}/v1/tasks?limit=0`)).toBe(400);
    expect(taskSupervisor.stop).toHaveBeenCalledOnce();
  });

  it("answers only to its own name when it has no token", async () => {
    const start = async (overrides: Parameters<typeof testConfig>[0] = {}) => {
      const server = await startServer({
        config: testConfig(overrides),
        hermes: fakeHermes(),
        liveModel: new MockLiveAdapter(),
        logger: fakeLogger(),
      });
      openServers.push(server);
      return Number(new URL(server.url).port);
    };
    const port = await start();
    // A page on a domain that its owner has pointed at 127.0.0.1.
    for (const path of ["/ready", "/v1/capabilities", "/v1/conversations", "/v1/tasks"]) {
      expect(await statusWithHost(port, path, `evil.example:${port}`)).toBe(403);
    }
    expect(await statusWithHost(port, "/health", "evil.example")).toBe(200);
    for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, `host.docker.internal:${port}`]) {
      expect(await statusWithHost(port, "/v1/capabilities", host)).toBe(200);
    }
    const proxied = await start({ server: { allowOrigin: "https://voice.example.com" } });
    expect(await statusWithHost(proxied, "/v1/capabilities", "voice.example.com")).toBe(200);
    expect(await statusWithHost(proxied, "/v1/capabilities", "evil.example")).toBe(403);
  });

  it("keeps approvals fail-closed even when Hermes advertises targeted responses", async () => {
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes({ run_approval_response_by_id: true }),
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    await expect(fetch(`${server.url}/v1/capabilities`).then((res) => res.json())).resolves.toMatchObject({
      hermes: {
        approvals: {
          uiSupported: false,
          interactive: false,
          upstreamTargetedResponseAdvertised: true,
          fallback: "deny_all_then_stop",
          requiredFeature: "run_approval_response_by_id",
          negotiated: true,
        },
      },
      features: { hermes_approval: false, hermes_approval_ui: false },
    });
  });

  it("marks approval negotiation unavailable without inventing an approval UI", async () => {
    const hermes = fakeHermes();
    vi.mocked(hermes.capabilities).mockRejectedValueOnce(new Error("Hermes unavailable"));
    const server = await startServer({
      config: testConfig(),
      hermes,
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    const response = await fetch(`${server.url}/v1/capabilities`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      hermes: {
        approvals: {
          uiSupported: false,
          interactive: false,
          fallback: "deny_all_then_stop",
          requiredFeature: "run_approval_response_by_id",
          negotiated: false,
        },
      },
      features: { hermes_approval: false, hermes_approval_ui: false },
    });
  });

  it("does not serve standalone browser UI assets from the gateway", async () => {
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    expect(await fetch(`${server.url}/`).then((res) => res.status)).toBe(404);
    expect(await fetch(`${server.url}/hermes-live-client.js`).then((res) => res.status)).toBe(404);
    expect(await fetch(`${server.url}/mic-worklet.js`).then((res) => res.status)).toBe(404);
    const capabilities = await fetch(`${server.url}/v1/capabilities`).then((res) => res.json());
    expect(capabilities.features).not.toHaveProperty("browser_demo");
  });

  it("returns not_ready when Hermes capabilities fail", async () => {
    const hermes = fakeHermes();
    vi.mocked(hermes.assertRunsSupported).mockRejectedValueOnce(new Error("down"));
    const server = await startServer({
      config: testConfig(),
      hermes,
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    const response = await fetch(`${server.url}/ready`);
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.status).toBe("not_ready");
  });

  it("returns not_ready when the running task store cannot be read", async () => {
    const taskSupervisor = {
      registerOwner: vi.fn(() => "owner_test"),
      initialize: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      health: vi.fn(async () => {
        throw new Error("poisoned task store at /private/tasks-v1.json");
      }),
    } as unknown as TaskSupervisorRuntime;
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      taskSupervisor,
      logger: fakeLogger(),
    });
    openServers.push(server);

    const response = await fetch(`${server.url}/ready`);
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toMatchObject({
      status: "not_ready",
      checks: {
        gateway: { ok: true },
        hermes: { ok: true },
        realtime: { ok: true },
        tasks: {
          ok: false,
          checked: true,
          durable: true,
          error: "Task state is unavailable. Check the gateway logs.",
        },
      },
    });
    expect(JSON.stringify(body)).not.toContain("/private/tasks-v1.json");
  });

  it("closes task state ownership when supervisor initialization fails", async () => {
    const taskSupervisor = {
      registerOwner: vi.fn(() => "owner_test"),
      initialize: vi.fn(async () => {
        throw new Error("corrupt task state");
      }),
      close: vi.fn(async () => undefined),
      health: vi.fn(async () => undefined),
    } as unknown as TaskSupervisorRuntime;

    await expect(startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      taskSupervisor,
      logger: fakeLogger(),
    })).rejects.toThrow("corrupt task state");
    expect(taskSupervisor.close).toHaveBeenCalledOnce();
  });

  it("surfaces a startup cleanup failure instead of masking the dirty lock release", async () => {
    const initializeError = new Error("corrupt task state");
    const cleanupError = new Error("task-state lock release failed");
    const taskSupervisor = {
      registerOwner: vi.fn(() => "owner_test"),
      initialize: vi.fn(async () => {
        throw initializeError;
      }),
      close: vi.fn(async () => {
        throw cleanupError;
      }),
      health: vi.fn(async () => undefined),
    } as unknown as TaskSupervisorRuntime;

    const starting = startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      taskSupervisor,
      logger: fakeLogger(),
    });

    await expect(starting).rejects.toMatchObject({
      errors: [initializeError, cleanupError],
      message: expect.stringContaining("task-state cleanup also failed"),
    });
    expect(taskSupervisor.close).toHaveBeenCalledOnce();
  });

  it("surfaces a real task-store partial lock release through startup cleanup", async () => {
    const config = testConfig();
    const lockDirectory = `${config.tasks.stateFile}.lock`;
    const unexpectedLockEntry = join(lockDirectory, "unexpected-entry");
    writeFileSync(config.tasks.stateFile, "{not-json", { mode: 0o600 });
    let injected = false;
    const store = new FileTaskStore({
      directory: dirname(config.tasks.stateFile),
      filename: basename(config.tasks.stateFile),
      now: () => {
        if (!injected) {
          injected = true;
          writeFileSync(unexpectedLockEntry, "inspect before removing", { mode: 0o600 });
        }
        return 100;
      },
    });
    const taskSupervisor = {
      registerOwner: vi.fn(() => "owner_test"),
      initialize: vi.fn(async () => {
        await store.list();
      }),
      close: vi.fn(async () => store.close()),
      health: vi.fn(async () => undefined),
    } as unknown as TaskSupervisorRuntime;

    const failure = await startServer({
      config,
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      taskSupervisor,
      logger: fakeLogger(),
    }).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(AggregateError);
    expect(failure).toMatchObject({
      message: expect.stringContaining("task-state cleanup also failed"),
    });
    const [initializeFailure, cleanupFailure] = (failure as AggregateError).errors;
    expect(initializeFailure).toBeInstanceOf(AggregateError);
    expect(initializeFailure).toMatchObject({
      message: expect.stringContaining("writer lock could not be released cleanly"),
    });
    expect(cleanupFailure).toMatchObject({
      name: "TaskStoreCorruptionError",
      message: expect.stringContaining("only partially released"),
    });
    expect(taskSupervisor.close).toHaveBeenCalledOnce();
    expect(existsSync(unexpectedLockEntry)).toBe(true);
  });

  it("surfaces lock cleanup failure when startup is interrupted", async () => {
    const startupReason = new Error("test startup shutdown");
    const initializeInterrupted = new Error("initialization interrupted");
    const cleanupError = new Error("task-state lock release failed");
    let markInitializeStarted!: () => void;
    let rejectInitialize!: (error: Error) => void;
    const initializeStarted = new Promise<void>((resolve) => {
      markInitializeStarted = resolve;
    });
    const taskSupervisor = {
      registerOwner: vi.fn(() => "owner_test"),
      initialize: vi.fn(async () => await new Promise<void>((_resolve, reject) => {
        rejectInitialize = reject;
        markInitializeStarted();
      })),
      close: vi.fn(async () => {
        rejectInitialize(initializeInterrupted);
        throw cleanupError;
      }),
      health: vi.fn(async () => undefined),
    } as unknown as TaskSupervisorRuntime;
    const startupAbort = new AbortController();
    const starting = startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      taskSupervisor,
      logger: fakeLogger(),
      signal: startupAbort.signal,
    });
    await initializeStarted;

    startupAbort.abort(startupReason);

    await expect(starting).rejects.toMatchObject({
      errors: [startupReason, cleanupError],
      message: expect.stringContaining("task-state cleanup also failed"),
    });
    expect(taskSupervisor.close).toHaveBeenCalledOnce();
  });

  it("aborts blocked startup and releases the real task-store lock before rejecting", async () => {
    const config = testConfig();
    const seed = new FileTaskStore({
      directory: dirname(config.tasks.stateFile),
      filename: basename(config.tasks.stateFile),
      maxRecords: config.tasks.historyLimit + config.tasks.maxConcurrent + config.tasks.maxQueued,
      retentionMs: config.tasks.retentionMs,
      terminalReserveSlots: config.tasks.maxConcurrent,
    });
    const queued = createTaskRecord({ ownerIdentity: "startup-owner", input: "Recover during startup", now: 1 });
    const running = transitionTask(transitionTask(queued, "dispatching", { now: 2 }), "running", {
      now: 3,
      runId: "run_blocked_startup",
    });
    await seed.put(running);
    await seed.close();

    const hermes = fakeHermes();
    let markReconciliationStarted!: () => void;
    const reconciliationStarted = new Promise<void>((resolve) => {
      markReconciliationStarted = resolve;
    });
    hermes.getRun = vi.fn(async (_runId, options) => await new Promise<never>((_resolve, reject) => {
      markReconciliationStarted();
      const signal = options instanceof AbortSignal ? options : options?.signal;
      const abort = () => reject(Object.assign(new Error("startup reconciliation aborted"), { name: "AbortError" }));
      if (signal?.aborted) abort();
      else signal?.addEventListener("abort", abort, { once: true });
    }));
    const startupAbort = new AbortController();
    const starting = startServer({
      config,
      hermes,
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
      signal: startupAbort.signal,
    });
    await reconciliationStarted;
    const lockDirectory = `${config.tasks.stateFile}.lock`;
    expect(existsSync(lockDirectory)).toBe(true);

    const reason = new Error("test startup shutdown");
    startupAbort.abort(reason);
    startupAbort.abort(reason);
    await expect(starting).rejects.toBe(reason);
    expect(existsSync(lockDirectory)).toBe(false);

    const replacement = new FileTaskStore({
      directory: dirname(config.tasks.stateFile),
      filename: basename(config.tasks.stateFile),
      maxRecords: config.tasks.historyLimit + config.tasks.maxConcurrent + config.tasks.maxQueued,
      retentionMs: config.tasks.retentionMs,
      terminalReserveSlots: config.tasks.maxConcurrent,
    });
    await expect(replacement.list()).resolves.toHaveLength(1);
    await replacement.close();
  });

  it("returns not_ready when Hermes is missing required run features", async () => {
    const hermes = fakeHermes();
    vi.mocked(hermes.assertRunsSupported).mockRejectedValueOnce(
      new Error("Hermes API Server is missing required features: run_events_sse"),
    );
    const server = await startServer({
      config: testConfig(),
      hermes,
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    const response = await fetch(`${server.url}/ready`);
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toMatchObject({
      status: "not_ready",
      checks: {
        gateway: {
          ok: true,
          authRequired: false,
        },
        hermes: {
          ok: false,
          baseUrl: "http://127.0.0.1:8642",
          error: "Hermes API Server is missing required features: run_events_sse",
        },
        realtime: {
          ok: true,
          configured: true,
          injected: true,
          provider: "openai",
          sessionChecked: false,
        },
        tasks: { ok: true, checked: true, durable: true },
      },
    });
  });

  it("reports injected realtime providers explicitly in readiness", async () => {
    const server = await startServer({
      config: testConfig({ openai: { apiKey: undefined } }),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    const response = await fetch(`${server.url}/ready`);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      status: "ready",
      service: "hermes-live",
      checks: {
        hermes: { ok: true, baseUrl: "http://127.0.0.1:8642" },
        realtime: {
          ok: true,
          configured: true,
          injected: true,
          provider: "openai",
          model: "gpt-realtime-2",
          sessionChecked: false,
        },
      },
    });
  });

  it("logs internal HTTP failures without exposing their details to clients", async () => {
    const hermes = fakeHermes();
    vi.mocked(hermes.assertRunsSupported).mockResolvedValueOnce({
      model: "hermes-agent",
      features: {
        ...sessionFeatures(),
        nonSerializableInternalValue: 1n,
      },
    });
    const logger = fakeLogger();
    const server = await startServer({
      config: testConfig(),
      hermes,
      liveModel: new MockLiveAdapter(),
      logger,
    });
    openServers.push(server);

    const response = await fetch(`${server.url}/ready`);

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ status: "error", error: "Internal server error." });
    expect(logger.error).toHaveBeenCalledWith("http handler failed", {
      error: expect.stringContaining("BigInt"),
    });
  });

  it("honors CORS allowlist for configured origins", async () => {
    const server = await startServer({
      config: testConfig({ server: { allowOrigin: "https://app.example.com" } }),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    const response = await fetch(`${server.url}/health`, { headers: { origin: "https://app.example.com" } });

    expect(response.headers.get("access-control-allow-origin")).toBe("https://app.example.com");
    expect(response.headers.get("access-control-allow-methods")).toBe("GET, HEAD, POST, OPTIONS");
  });

  it("limits JSON endpoints to GET and HEAD", async () => {
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    const head = await fetch(`${server.url}/health`, { method: "HEAD" });
    const post = await fetch(`${server.url}/v1/capabilities`, { method: "POST" });

    expect(head.status).toBe(200);
    expect(head.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await head.text()).toBe("");
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
    await expect(post.json()).resolves.toMatchObject({ status: "method_not_allowed" });
  });

  it("keeps health public but protects everything else when auth is configured", async () => {
    const server = await startServer({
      config: testConfig({ server: { authToken: "secret-token" } }),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    expect(await fetch(`${server.url}/health`).then((res) => res.status)).toBe(200);
    expect(await fetch(`${server.url}/ready`).then((res) => res.status)).toBe(401);
    expect(await fetch(`${server.url}/v1/capabilities`).then((res) => res.status)).toBe(401);
    expect(await fetch(`${server.url}/v1/conversations`).then((res) => res.status)).toBe(401);
    expect(await fetch(`${server.url}/v1/tasks`).then((res) => res.status)).toBe(401);
    expect(await fetch(`${server.url}/v1/tasks/task_${"0".repeat(32)}/stop`, { method: "POST" })
      .then((res) => res.status)).toBe(401);
    expect(await fetch(`${server.url}/v1/capabilities?token=secret-token`).then((res) => res.status)).toBe(401);

    const authorized = await fetch(`${server.url}/v1/capabilities`, {
      headers: { authorization: "Bearer secret-token" },
    });

    expect(authorized.status).toBe(200);
    await expect(authorized.json()).resolves.toMatchObject({
      features: { auth_required: true },
    });
  });

  it("rejects malformed WebSocket upgrades without taking down the HTTP server", async () => {
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);

    const malformedTarget = await rawHttpRequest(
      server.url,
      "GET //[ HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
    );
    const malformedHost = await rawHttpRequest(
      server.url,
      "GET /v1/live HTTP/1.1\r\nHost: [\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
    );

    expect(malformedTarget).toMatch(/^HTTP\/1\.1 400 Bad Request\r\n/);
    expect(malformedHost).toMatch(/^HTTP\/1\.1 400 Bad Request\r\n/);
    await expect(fetch(`${server.url}/health`).then((res) => res.json())).resolves.toMatchObject({
      status: "ok",
      service: "hermes-live",
    });
  });

  it("rejects startup when the listen port is already in use", async () => {
    const server = await startServer({
      config: testConfig(),
      hermes: fakeHermes(),
      liveModel: new MockLiveAdapter(),
      logger: fakeLogger(),
    });
    openServers.push(server);
    const occupiedPort = Number(new URL(server.url).port);

    await expect(
      startServer({
        config: testConfig({ server: { port: occupiedPort } }),
        hermes: fakeHermes(),
        liveModel: new MockLiveAdapter(),
        logger: fakeLogger(),
      }),
    ).rejects.toThrow(/Failed to start hermes-live on 127\.0\.0\.1:\d+/);
  });

  it("rejects network-accessible starts without gateway auth even through the library API", async () => {
    await expect(
      startServer({
        config: testConfig({ server: { host: "0.0.0.0" } }),
        hermes: fakeHermes(),
        liveModel: new MockLiveAdapter(),
        logger: fakeLogger(),
      }),
    ).rejects.toThrow(/HERMES_LIVE_AUTH_TOKEN/);
  });

  it("rejects default Hermes clients without Hermes API credentials through the library API", async () => {
    await expect(
      startServer({
        config: testConfig(),
        liveModel: new MockLiveAdapter(),
        logger: fakeLogger(),
      }),
    ).rejects.toThrow(/HERMES_AGENT_API_SERVER_KEY/);
  });

  it("rejects default realtime providers without provider credentials through the library API", async () => {
    await expect(
      startServer({
        config: testConfig({ openai: { apiKey: undefined } }),
        hermes: fakeHermes(),
        logger: fakeLogger(),
      }),
    ).rejects.toThrow(/OPENAI_API_KEY/);
  });
});

function fakeHermes(extraFeatures: Record<string, unknown> = {}): HermesRunsPort {
  const capabilities = {
    model: "hermes-agent",
    features: {
      run_submission: true,
      run_events_sse: true,
      run_stop: true,
      run_approval_response: true,
      ...sessionFeatures(),
      ...extraFeatures,
    },
  };
  return {
    baseUrl: "http://127.0.0.1:8642",
    capabilities: vi.fn(async () => capabilities),
    assertRunsSupported: vi.fn(async () => capabilities),
    assertSessionsSupported: vi.fn(async () => capabilities),
    listSessions: vi.fn(async () => [{ id: "session_existing", title: "Existing chat" }]),
    createSession: vi.fn(async (options?: { title?: string }) => ({
      id: "session_created",
      ...(options?.title ? { title: options.title } : {}),
    })),
  } as unknown as HermesRunsPort;
}

function sessionFeatures(): Record<string, true> {
  return {
    session_resources: true,
    session_chat: true,
    session_chat_streaming: true,
    model_options: true,
    session_model_lock: true,
  };
}

function rawHttpRequest(serverUrl: string, request: string): Promise<string> {
  const url = new URL(serverUrl);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const socket = createConnection({ host: url.hostname, port: Number(url.port) });
    socket.setTimeout(2_000);
    socket.on("connect", () => socket.write(request));
    socket.on("data", (chunk: Buffer) => chunks.push(chunk));
    socket.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    socket.on("error", reject);
    socket.on("timeout", () => socket.destroy(new Error("Timed out waiting for the raw HTTP response.")));
  });
}

function openUncooperativeWebSocket(serverUrl: string): Promise<ReturnType<typeof createConnection>> {
  const url = new URL(serverUrl);
  const host = `${url.hostname}:${url.port}`;
  const request = [
    "GET /v1/live HTTP/1.1",
    `Host: ${host}`,
    "Upgrade: websocket",
    "Connection: Upgrade",
    "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
    "Sec-WebSocket-Version: 13",
    `Origin: http://${host}`,
    "",
    "",
  ].join("\r\n");
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: url.hostname, port: Number(url.port) });
    let response = "";
    const timeout = setTimeout(() => {
      socket.destroy();
      reject(new Error("Timed out opening raw WebSocket peer."));
    }, 2_000);
    socket.on("connect", () => socket.write(request));
    socket.on("data", (chunk: Buffer) => {
      response += chunk.toString("latin1");
      if (!response.includes("\r\n\r\n")) return;
      clearTimeout(timeout);
      if (!response.startsWith("HTTP/1.1 101")) {
        socket.destroy();
        reject(new Error(`Raw WebSocket upgrade failed: ${response.split("\r\n", 1)[0]}`));
        return;
      }
      socket.removeAllListeners("data");
      resolve(socket);
    });
    socket.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

function testConfig(
  overrides: {
    server?: Partial<AppConfig["server"]>;
    hermes?: Partial<AppConfig["hermes"]>;
    realtime?: Partial<AppConfig["realtime"]>;
    local?: Partial<AppConfig["local"]>;
    gemini?: Partial<AppConfig["gemini"]>;
    openai?: Partial<AppConfig["openai"]>;
  } = {},
): AppConfig {
  return {
    server: {
      host: "127.0.0.1",
      port: 0,
      sessionPrefix: "agent:main:hermes-live",
      defaultProfileId: "default",
      defaultUserLabel: "voice",
      trustClientIdentity: false,
      maxSessions: 8,
      maxAudioBytes: 2_000_000,
      maxTextChars: 20_000,
      providerReadyTimeoutMs: 15_000,
      ...overrides.server,
      allowUnauthenticated: overrides.server?.allowUnauthenticated ?? false,
    },
    hermes: {
      baseUrl: "http://127.0.0.1:8642",
      model: "hermes-agent",
      timeoutMs: 30_000,
      streamIdleTimeoutMs: 120_000,
      ...overrides.hermes,
    },
    tasks: {
      stateFile: createTaskStateFile("hermes-live-http-test-"),
      maxConcurrent: 3,
      trustDeclaredReadOnly: false,
      maxQueued: 32,
      historyLimit: 200,
      retentionMs: 7 * 24 * 60 * 60 * 1_000,
      pollIntervalMs: 25,
    },
    realtime: { provider: "openai", model: "gpt-realtime-2", ...overrides.realtime },
    local: {
      url: "ws://127.0.0.1:8765/v1/realtime",
      voice: "Aiden",
      allowRemote: false,
      ...overrides.local,
    },
    gemini: { model: "gemini-3.1-flash-live-preview", enterprise: false, location: "us-central1", ...overrides.gemini },
    openai: {
      apiKey: "test",
      baseUrl: "wss://api.openai.com/v1/realtime",
      model: "gpt-realtime-2",
      voice: "marin",
      reasoningEffort: "low",
      turnDetection: "disabled",
      inputAudioFormat: "pcm16",
      outputAudioFormat: "pcm16",
      ...overrides.openai,
    },
  };
}

function createTaskStateFile(prefix: string): string {
  const directory = mkdtempSync(join(taskStateDirectory, prefix));
  taskStateDirectories.push(directory);
  return join(directory, "tasks-v1.json");
}

function fakeLogger(): Logger {
  return {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

/** fetch doesn't let a test choose the Host header. */
function statusWithHost(port: number, path: string, host: string): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    httpGet({ host: "127.0.0.1", port, path, headers: { host } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on("error", reject);
  });
}
