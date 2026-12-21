import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runDoctor } from "../src/cli/doctor.js";
import { installHermesPlugin } from "../src/cli/plugin-installer.js";
import { parseSetupOptions, runSetup } from "../src/cli/setup.js";

let home: string;
let pluginsDir: string;
let manifest: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "hermes-live-plugin-"));
  pluginsDir = join(home, ".hermes", "plugins");
  manifest = join(pluginsDir, "hermes-live", "plugin.yaml");
});

afterEach(() => rm(home, { recursive: true, force: true }));

async function occupyWith(author: string) {
  await mkdir(join(pluginsDir, "hermes-live"), { recursive: true });
  await writeFile(manifest, `name: hermes-live\nversion: 0.13.0\nauthor: ${author}\n`);
}

describe("plugin installer", () => {
  it("replaces its own earlier releases, including the first one", async () => {
    await occupyWith("Hermes Live contributors");
    await installHermesPlugin({ dir: pluginsDir, force: true });
    expect(await readFile(manifest, "utf8")).toContain("homepage: https://github.com/bielcarpi/hermes-live-voice");
  });

  it("never replaces another author's plugin of the same name", async () => {
    await occupyWith("Dante Labs");
    const before = await readFile(manifest, "utf8");
    for (const force of [false, true]) {
      await expect(installHermesPlugin({ dir: pluginsDir, force })).rejects.toThrow(/different plugin named hermes-live/u);
    }
    expect(await readFile(manifest, "utf8")).toBe(before);
  });

  it("stops setup before it writes anything and explains the conflict in doctor", async () => {
    await occupyWith("Dante Labs");
    const options = parseSetupOptions(["--provider", "mock", "--no-service", "--non-interactive", "--plugins-dir", pluginsDir]);
    await expect(runSetup(options, { home, env: { API_SERVER_KEY: "test-key" }, findCommand: async () => undefined }))
      .rejects.toThrow(/hermes plugins remove hermes-live/u);
    await expect(readFile(join(home, ".hermes", "hermes-live", "config.env"))).rejects.toThrow(/ENOENT/u);

    const report = await runDoctor({ json: true, providerSmoke: false, pluginsDir }, {
      home,
      env: {},
      platform: "linux",
      findCommand: async () => undefined,
      fetch: async () => { throw new Error("offline"); },
    });
    expect(report.checks.find((check) => check.id === "plugin")).toMatchObject({
      status: "fail",
      detail: expect.stringContaining("different plugin"),
    });
  });
});
