import { describe, expect, it } from "vitest";
import { SpokenText, speakable } from "../src/adapters/outbound/realtime/spoken-text.js";

function read(text: string, size = 3): string[] {
  const spoken = new SpokenText();
  const sentences: string[] = [];
  for (let index = 0; index < text.length; index += size) {
    sentences.push(...spoken.push(text.slice(index, index + size)));
  }
  return [...sentences, ...spoken.end()];
}

describe("spoken text", () => {
  it("hands over the first sentence before the answer is complete", () => {
    const spoken = new SpokenText();
    expect(spoken.push("The build passed")).toEqual([]);
    expect(spoken.push(". Two te")).toEqual(["The build passed."]);
    expect(spoken.push("sts are slow.")).toEqual([]);
    expect(spoken.end()).toEqual(["Two tests are slow."]);
  });

  it.each([1, 2, 7, 1_000])("reads the same sentences in pieces of %i characters", (size) => {
    expect(read("Version 1.4.1 is out! It took 3.5 hours. ¿Quieres verlo? Sí.", size)).toEqual([
      "Version 1.4.1 is out!",
      "It took 3.5 hours.",
      "¿Quieres verlo?",
      "Sí.",
    ]);
  });

  it("does not stop after an abbreviation or an initial", () => {
    expect(read("Ask Dr. Smith, e.g. on Monday. J. Pérez knows, p. ej. the date.")).toEqual([
      "Ask Dr. Smith, e.g. on Monday.",
      "J. Pérez knows, p. ej. the date.",
    ]);
  });

  it("splits Chinese and Japanese, which have no spaces", () => {
    expect(read("构建完成。两个测试失败！", 2)).toEqual(["构建完成。", "两个测试失败！"]);
  });

  it("reads lists and headings, and leaves out code, tables and addresses", () => {
    expect(read([
      "## Result",
      "",
      "- **Billing** fails in `invoice.ts`",
      "- [Docs](https://example.com/a.b) are fine",
      "",
      "```ts",
      "const a = 1. ",
      "```",
      "| Test | Time |",
      "| --- | --- |",
      "---",
      "See https://example.com/x for more. ✅ Done",
    ].join("\n"))).toEqual([
      "Result",
      "Billing fails in invoice.ts",
      "Docs are fine",
      "See for more.",
      "Done",
    ]);
  });

  it("reads on after a command in backticks on one line", () => {
    expect(read("Run this:\n```npm test```\nThen push it.")).toEqual(["Run this:", "npm test", "Then push it."]);
  });

  it("skips a code block that has another one inside", () => {
    expect(read("Look.\n````md\n```ts\nconst a = 1;\n```\nStill code.\n````\nDone.")).toEqual(["Look.", "Done."]);
    expect(read("Look.\n~~~\n```\nStill code.\n~~~\nDone.")).toEqual(["Look.", "Done."]);
  });

  it("waits for a link or bold text to close", () => {
    const spoken = new SpokenText();
    expect(spoken.push("Read **this. ")).toEqual([]);
    expect(spoken.push("Now** and [the docs. ")).toEqual([]);
    expect(spoken.push("Here](https://example.com). ")).toEqual(["Read this.", "Now and the docs.", "Here."]);
  });

  it("breaks a very long sentence at a comma", () => {
    const sentence = `${"word ".repeat(30).trim()}, ${"more ".repeat(40).trim()}.`;
    const parts = read(sentence);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]).toMatch(/,$/u);
    expect(parts.every((part) => part.length <= 240)).toBe(true);
    expect(parts.join(" ")).toBe(sentence);
  });

  it("keeps words apart when it takes out an HTML tag", () => {
    expect(speakable("Two tests failed<br>One is slow")).toBe("Two tests failed One is slow");
    expect(speakable("Press <kbd>Enter</kbd>.")).toBe("Press Enter.");
    expect(speakable("a <<b>script>")).not.toContain("<script");
  });

  it("keeps names with underscores and drops control characters", () => {
    expect(speakable("run_id and *really* fast\u0007")).toBe("run_id and really fast");
  });
});
