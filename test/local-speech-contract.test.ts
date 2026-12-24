import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  answerLocalTaskQuestion,
  buildLocalExactSpeechResponse,
} from "../src/adapters/outbound/realtime/huggingface-local-routing.js";

it("sends the managed speech server text that it reads as it is", () => {
  const responses = [
    buildLocalExactSpeechResponse("The weather is clear.", "conversation_answer"),
    buildLocalExactSpeechResponse("The check passed.\nThe gateway is ready.", "conversation_answer"),
    buildLocalExactSpeechResponse("长沙今天晴，气温二十八度。", "conversation_answer"),
    buildLocalExactSpeechResponse("a".repeat(1_000), "conversation_answer"),
    buildLocalExactSpeechResponse(answerLocalTaskQuestion("What is the latest task doing?", {
      ok: true,
      tasks: [{ state: "completed", title: "x".repeat(256), result: { summary: "Long result. ".repeat(500) } }],
    })),
  ];
  const result = spawnSync("python3", [
    fileURLToPath(new URL("../scripts/local-runtime-contract-smoke.py", import.meta.url)),
    "--gateway-responses",
  ], { input: JSON.stringify(responses), encoding: "utf8" });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr || result.stdout).toBe(0);
});
