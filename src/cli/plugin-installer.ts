import { constants as fsConstants } from "node:fs";
import { access, cp, lstat, mkdir, readFile, readlink, rm, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PLUGIN_ID = "live-voice";
/** The plugin's name until 1.4.1. Another author's plugin in the Hermes catalog has it too. */
const FORMER_PLUGIN_ID = "hermes-live";

export interface PluginInstallOptions {
  dir?: string;
  mode?: "copy" | "symlink";
  force?: boolean;
}

export interface PluginInstallStatus {
  source: string;
  target: string;
  installed: boolean;
  manifestFound: boolean;
  /** Another author's plugin occupies the folder. */
  foreign: boolean;
  /** `hermes plugins install` put it there, so Hermes updates and removes it. */
  managedByHermes: boolean;
  symlink: boolean;
  symlinkTarget?: string;
  mode?: "copy" | "symlink";
  enabledHint: string;
}

export async function installHermesPlugin(options: PluginInstallOptions = {}): Promise<PluginInstallStatus> {
  const normalized = normalizePluginOptions(options);
  const source = pluginSourceDir();
  const target = pluginTargetDir(normalized);
  await assertPluginSource(source);
  const existing = await assertPluginFolderIsOurs(normalized);
  await mkdir(dirname(target), { recursive: true });
  if (existing.installed) {
    if (!normalized.force || existing.managedByHermes) {
      return { ...existing, mode: existing.symlink ? "symlink" : "copy" };
    }
    await rm(target, { recursive: true, force: true });
  }

  if (normalized.mode === "symlink") {
    await symlink(source, target, process.platform === "win32" ? "junction" : "dir");
  } else {
    await cp(source, target, {
      recursive: true,
      filter: (path) => !path.includes("__pycache__") && !path.endsWith(".pyc"),
    });
  }
  return { ...(await pluginInstallStatus(normalized)), mode: normalized.mode };
}

/** Hermes keys plugins by folder name, so another plugin with this name would be overwritten. */
export async function assertPluginFolderIsOurs(options: PluginInstallOptions = {}): Promise<PluginInstallStatus> {
  const status = await pluginInstallStatus(options);
  if (status.foreign) throw new Error(foreignPluginMessage(status.target));
  return status;
}

export function foreignPluginMessage(target: string): string {
  return `A different plugin named ${PLUGIN_ID} is installed at ${target}. `
    + `Remove it with \`hermes plugins remove ${PLUGIN_ID}\`, then run \`hermes-live setup\`.`;
}

/**
 * Remove our plugin under its former name, or Hermes would load both and show two buttons.
 * `removeWithHermes` runs first because Hermes also forgets the old name in its own settings.
 */
export async function removeFormerPlugin(
  options: PluginInstallOptions = {},
  removeWithHermes?: (pluginId: string) => Promise<unknown>,
): Promise<boolean> {
  const target = join(hermesPluginsDir(options), FORMER_PLUGIN_ID);
  const manifest = await readFile(join(target, "plugin.yaml"), "utf8").catch(() => undefined);
  if (manifest === undefined || !isOurManifest(manifest)) return false;
  await removeWithHermes?.(FORMER_PLUGIN_ID);
  await rm(target, { recursive: true, force: true });
  return true;
}

export async function pluginInstallStatus(options: PluginInstallOptions = {}): Promise<PluginInstallStatus> {
  const normalized = normalizePluginOptions(options);
  const source = pluginSourceDir();
  const target = pluginTargetDir(normalized);
  const stat = await lstat(target).catch(() => undefined);
  const manifest = await readFile(join(target, "plugin.yaml"), "utf8").catch(() => undefined);
  const symlinkTarget = stat?.isSymbolicLink() ? await readlink(target).catch(() => undefined) : undefined;
  return {
    source,
    target,
    installed: Boolean(stat),
    manifestFound: manifest !== undefined,
    foreign: manifest !== undefined && !isOurManifest(manifest),
    managedByHermes: await isInstalledByHermes(dirname(target)),
    symlink: Boolean(stat?.isSymbolicLink()),
    ...(symlinkTarget ? { symlinkTarget } : {}),
    enabledHint: `Run \`hermes plugins enable ${PLUGIN_ID}\` after installation.`,
  };
}

export function pluginSourceDir(): string {
  return join(packageRoot(), "plugins", PLUGIN_ID);
}

export function pluginTargetDir(options: PluginInstallOptions = {}): string {
  return join(hermesPluginsDir(options), PLUGIN_ID);
}

export function hermesPluginsDir(options: PluginInstallOptions = {}): string {
  return resolve(
    options.dir
      ?? process.env.HERMES_LIVE_HERMES_PLUGINS_DIR
      ?? join(process.env.HERMES_HOME ?? join(homedir(), ".hermes"), "plugins"),
  );
}

export function packageRoot(): string {
  return dirname(dirname(dirname(fileURLToPath(import.meta.url))));
}

function normalizePluginOptions(options: PluginInstallOptions): Required<Pick<PluginInstallOptions, "mode" | "force">> & Pick<PluginInstallOptions, "dir"> {
  return {
    mode: options.mode ?? "copy",
    force: options.force ?? false,
    ...(options.dir ? { dir: options.dir } : {}),
  };
}

function isOurManifest(manifest: string): boolean {
  return /^author:.*Hermes Live contributors/mu.test(manifest);
}

/** Hermes keeps a record of what `hermes plugins install` installed next to the plugin folders. */
async function isInstalledByHermes(pluginsDir: string): Promise<boolean> {
  try {
    const records: unknown = JSON.parse(await readFile(join(pluginsDir, ".install-metadata.json"), "utf8"));
    return typeof records === "object" && records !== null && Object.hasOwn(records, PLUGIN_ID);
  } catch {
    return false;
  }
}

async function assertPluginSource(source: string): Promise<void> {
  if (!(await fileExists(join(source, "plugin.yaml"))) || !(await fileExists(join(source, "desktop", "plugin.js")))) {
    throw new Error(`Hermes plugin source is incomplete: ${source}`);
  }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}
