import { describe, expect, it } from "vitest";
import {
  classifyHermesVersion,
  HERMES_COMPATIBILITY,
  parseHermesVersion,
} from "../src/hermes-compatibility.js";

describe("Hermes version compatibility", () => {
  it("parses current and legacy Hermes version output", () => {
    expect(parseHermesVersion("Hermes Agent v1.1.0 (2026.12.23) · upstream 064c0c9d"))
      .toBe(HERMES_COMPATIBILITY.minimumVersion);
    expect(parseHermesVersion("Hermes v0.18.2")).toBe("0.18.2");
    expect(parseHermesVersion("Hermes development build")).toBeUndefined();
  });

  it("classifies the supported version range", () => {
    expect(classifyHermesVersion("0.20.0")).toBe("unsupported");
    expect(classifyHermesVersion("1.0.8")).toBe("unsupported");
    expect(classifyHermesVersion("1.1.0")).toBe("tested");
    expect(classifyHermesVersion("1.2.0")).toBe("newer");
    expect(classifyHermesVersion("main")).toBe("unknown");
  });
});
