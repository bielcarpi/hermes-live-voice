import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runDoctor } from "../src/cli/doctor.js";
import { installHermesPlugin, removeFormerPlugin } from "../src/cli/plugin-installer.js";
import { parseSetupOptions, runSetup } from "../src/cli/setup.js";

let home: string;
let pluginsDir: string;
let manifest: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "hermes-live-plugin-"));
  pluginsDir = join(home, ".hermes", "plugins");
  manifest = join(pluginsDir, "live-voice", "plugin.yaml");
});

afterEach(() => rm(home, { recursive: true, force: true }));

async function occupyWith(author: string) {
  await mkdir(join(pluginsDir, "live-voice"), { recursive: true });
  await writeFile(manifest, `name: live-voice\nversion: 0.13.0\nauthor: ${author}\n`);
}

describe("plugin installer", () => {
  it("replaces its own earlier releases", async () => {
    await occupyWith("Hermes Live contributors");
    await installHermesPlugin({ dir: pluginsDir, force: true });
    expect(await readFile(manifest, "utf8")).toContain("homepage: https://github.com/bielcarpi/hermes-live-voice");
  });

  it("never replaces another author's plugin of the same name", async () => {
    await occupyWith("Dante Labs");
    const before = await readFile(manifest, "utf8");
    for (const force of [false, true]) {
      await expect(installHermesPlugin({ dir: pluginsDir, force })).rejects.toThrow(/different plugin named live-voice/u);
    }
    expect(await readFile(manifest, "utf8")).toBe(before);
  });

  it("leaves a plugin that Hermes installed from its catalog to Hermes", async () => {
    await occupyWith("Biel Carpi and Hermes Live contributors");
    await writeFile(join(pluginsDir, ".install-metadata.json"), JSON.stringify({ "live-voice": { pinned: true } }));
    const before = await readFile(manifest, "utf8");
    expect(await installHermesPlugin({ dir: pluginsDir, force: true })).toMatchObject({ managedByHermes: true });
    expect(await readFile(manifest, "utf8")).toBe(before);
  });

  it("removes our plugin under its former name, and only ours", async () => {
    const former = join(pluginsDir, "hermes-live");
    await mkdir(former, { recursive: true });
    await writeFile(join(former, "plugin.yaml"), "name: hermes-live\nauthor: Dante Labs\n");
    const removed: string[] = [];
    const removeWithHermes = async (id: string) => { removed.push(id); };
    expect(await removeFormerPlugin({ dir: pluginsDir }, removeWithHermes)).toBe(false);
    expect(removed).toEqual([]);

    await writeFile(join(former, "plugin.yaml"), "name: hermes-live\nauthor: Hermes Live contributors\n");
    expect(await removeFormerPlugin({ dir: pluginsDir }, removeWithHermes)).toBe(true);
    expect(removed).toEqual(["hermes-live"]);
    await expect(readFile(join(former, "plugin.yaml"))).rejects.toThrow(/ENOENT/u);
    expect(await removeFormerPlugin({ dir: pluginsDir }, removeWithHermes)).toBe(false);
  });

  it("stops setup before it writes anything and explains the conflict in doctor", async () => {
    await occupyWith("Dante Labs");
    const options = parseSetupOptions(["--provider", "mock", "--no-service", "--non-interactive", "--plugins-dir", pluginsDir]);
    await expect(runSetup(options, { home, env: { API_SERVER_KEY: "test-key" }, findCommand: async () => undefined }))
      .rejects.toThrow(/hermes plugins remove live-voice/u);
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
