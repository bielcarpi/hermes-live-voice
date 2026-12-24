import { createServer } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  buildLocalVoiceCommand,
  HUGGINGFACE_SPEECH_TO_SPEECH_VERSION,
  MANAGED_LOCAL_ENTRYPOINT,
  MIN_MANAGED_LOCAL_MEMORY_BYTES,
  localVoiceStartupProgress,
  probeLocalVoiceEndpoint,
  resolveLocalVoiceCommand,
  runLocalVoiceCommand,
} from "../src/cli/local-voice.js";

describe("managed local voice launcher", () => {
  it("builds a pinned, shell-free Apple Silicon command", () => {
    const command = buildLocalVoiceCommand({
      uv: "/opt/uv",
      endpoint: "ws://127.0.0.1:9876/v1/realtime",
      platform: "darwin",
      arch: "arm64",
      caBundle: "/test/ca.pem",
      runtimeEntrypoint: "/test/huggingface-realtime-entry.py",
    });

    expect(command.command).toBe("/opt/uv");
    expect(command.environment).toEqual({
      HF_HUB_DISABLE_TELEMETRY: "1",
      SSL_CERT_FILE: "/test/ca.pem",
    });
    expect(command.args).toEqual([
      "run", "--isolated", "--no-env-file", "--no-config", "--directory", "/test",
      "--python", "3.12",
      "--with", `speech-to-speech[kokoro]==${HUGGINGFACE_SPEECH_TO_SPEECH_VERSION}`,
      "--with", expect.stringMatching(/^en_core_web_sm @ https:\/\/github\.com\/explosion\/.+#sha256=[a-f0-9]{64}$/u),
      "python", "/test/huggingface-realtime-entry.py",
      "serve", "--mac-optimal-settings", "--no_enable_live_transcription",
      "--tts", "kokoro", "--kokoro_voice", "af_heart", "--kokoro_lang_code", "a",
      "--host", "127.0.0.1", "--port", "9876", "--num_pipelines", "1",
      "--min_silence_ms", "250", "--speculative_reopen_ms", "150", "--smart_turn_max_wait_ms", "1200",
    ]);
  });

  it("picks the speech model from the name of the voice", () => {
    const args = (voice: string) => buildLocalVoiceCommand({
      uv: "uv", endpoint: "ws://127.0.0.1:8765/v1/realtime", voice, platform: "darwin", arch: "arm64",
    }).args.join(" ");

    expect(args("em_alex")).toContain("--tts kokoro --kokoro_voice em_alex --kokoro_lang_code e");
    expect(args("Ryan")).toContain("--tts qwen3 --qwen3_tts_speaker Ryan");
    expect(args("Ryan")).not.toMatch(/kokoro|en_core_web_sm/u);
  });

  it("pins the speech-to-speech version that the entry point accepts", async () => {
    await expect(readFile(MANAGED_LOCAL_ENTRYPOINT, "utf8")).resolves
      .toContain(`EXPECTED_VERSION = "${HUGGINGFACE_SPEECH_TO_SPEECH_VERSION}"`);
  });

  it("rejects remote launch targets and unsupported managed platforms", () => {
    expect(() => buildLocalVoiceCommand({
      uv: "uv",
      endpoint: "wss://voice.example.com/v1/realtime",
      platform: "darwin",
      arch: "arm64",
    })).toThrow(/loopback/u);
    expect(() => buildLocalVoiceCommand({
      uv: "uv",
      endpoint: "ws://127.0.0.1:8765/v1/realtime",
      platform: "linux",
      arch: "x64",
    })).toThrow(/Apple Silicon/u);
  });

  it("fails before model download when an Apple Silicon Mac lacks memory headroom", async () => {
    await expect(resolveLocalVoiceCommand({
      local: { url: "ws://127.0.0.1:8765/v1/realtime", allowRemote: false },
    }, {
      platform: "darwin",
      arch: "arm64",
      totalMemoryBytes: MIN_MANAGED_LOCAL_MEMORY_BYTES - 1,
      findCommand: async () => "/opt/homebrew/bin/uv",
    })).rejects.toThrow(/at least 12 GB.*OpenAI or Gemini/u);
  });

  it("runs through uv without a shell or secrets in arguments", async () => {
    const runForeground = vi.fn(async (
      _command: string,
      _args: string[],
      _env: NodeJS.ProcessEnv,
    ) => 0);
    await runLocalVoiceCommand(["run"], {
      local: { url: "ws://localhost:8765/v1/realtime", allowRemote: false },
    }, {
      env: { PATH: "/safe" },
      platform: "darwin",
      arch: "arm64",
      findCommand: async () => "/safe/uv",
      runForeground,
    });

    expect(runForeground).toHaveBeenCalledOnce();
    expect(runForeground.mock.calls[0]?.[0]).toBe("/safe/uv");
    expect(JSON.stringify(runForeground.mock.calls[0]?.[1])).not.toContain("API_KEY");
    expect(runForeground.mock.calls[0]?.[2]).toMatchObject({ PATH: "/safe" });
    expect(runForeground.mock.calls[0]?.[2].HF_HUB_DISABLE_TELEMETRY).toBe("1");
    if (process.platform === "darwin") {
      expect(runForeground.mock.calls[0]?.[2].SSL_CERT_FILE).toBeTruthy();
    }
  });

  it("reports whether the private loopback endpoint is actually listening", async () => {
    const server = createServer();
    await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP test server.");
    try {
      await expect(probeLocalVoiceEndpoint(`ws://127.0.0.1:${address.port}/v1/realtime`)).resolves.toBe(true);
      await expect(probeLocalVoiceEndpoint("wss://voice.example.com/v1/realtime")).resolves.toBe(false);
    } finally {
      await new Promise<void>((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
    }
  });

  it("distinguishes a running service from a ready local provider", async () => {
    const home = await mkdtemp(join(tmpdir(), "hermes-live-local-status-"));
    const output: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((value) => output.push(String(value)));
    try {
      await runLocalVoiceCommand(["status"], {
        local: { url: "ws://127.0.0.1:8765/v1/realtime", allowRemote: false },
      }, {
        home,
        platform: "darwin",
        uid: 501,
        probeEndpoint: async () => true,
      });
      expect(JSON.parse(output.at(-1) ?? "{}")).toMatchObject({
        installed: false,
        running: false,
        endpoint: { url: "ws://127.0.0.1:8765/v1/realtime", listening: true },
      });
      expect(output.at(-1)).toContain("Another process is listening");
    } finally {
      log.mockRestore();
      await rm(home, { recursive: true, force: true });
    }
  });

  it("turns upstream logs into stable, non-sensitive setup stages", () => {
    expect(localVoiceStartupProgress("Resolved 193 packages")).toBe("Installing the pinned local voice runtime.");
    expect(localVoiceStartupProgress("Loading Parakeet TDT model: parakeet on mps"))
      .toBe("Loading the local transcription model.");
    expect(localVoiceStartupProgress("Loading Qwen3-TTS model: private/model via mlx-audio"))
      .toBe("Loading the local speech model.");
    expect(localVoiceStartupProgress("Loading Kokoro model: mlx-community/Kokoro-82M-bf16 on mps"))
      .toBe("Loading the local speech model.");
    expect(localVoiceStartupProgress("Warming up KokoroTTSHandler"))
      .toBe("Warming up local speech output. This is the last model stage.");
    expect(localVoiceStartupProgress("INFO: Application startup complete."))
      .toBe("Local voice models are ready. Verifying the private voice session.");
    expect(localVoiceStartupProgress("unrecognized raw log detail")).toBeUndefined();
  });
});
