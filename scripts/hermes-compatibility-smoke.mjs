#!/usr/bin/env node
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
const image = process.env.HERMES_COMPATIBILITY_IMAGE
  ?? "nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e";
const expectedVersion = process.env.HERMES_COMPATIBILITY_EXPECTED_VERSION ?? "1.1.0";
const suffix = `${process.pid}-${Date.now()}`;
const container = `hermes-live-compat-${suffix}`;
const volume = `hermes-live-compat-${suffix}`;
const apiKey = "hermes-live-compatibility-test-key";
let containerStarted = false;

try {
  await docker(["version", "--format", "{{.Server.Version}}"]);
  await docker(["pull", "--quiet", image], { timeout: 600_000 });
  await docker(["volume", "create", volume]);
  await docker([
    "run",
    "--detach",
    "--name", container,
    "--volume", `${volume}:/opt/data`,
    "--volume", `${resolve(root, "plugins/live-voice")}:/repo-plugin:ro`,
    "--env", "API_SERVER_ENABLED=true",
    "--env", "API_SERVER_HOST=127.0.0.1",
    "--env", "API_SERVER_PORT=8642",
    "--env", `API_SERVER_KEY=${apiKey}`,
    image,
    "hermes", "gateway", "run", "--no-supervise",
  ]);
  containerStarted = true;

  const capabilities = await waitForCapabilities();
  assertCapabilities(capabilities);

  const versionOutput = await dockerExec(["hermes", "--version"]);
  const version = /\bHermes Agent v(\d+\.\d+\.\d+)\b/u.exec(versionOutput)?.[1];
  if (!version || (expectedVersion !== "*" && version !== expectedVersion)) {
    throw new Error(`Expected Hermes Agent v${expectedVersion}, received ${version ?? "unknown"}.`);
  }
  if (expectedVersion === "*" && compareVersions(version, "1.1.0") < 0) {
    throw new Error(`Hermes Agent v${version} is older than the supported minimum, v1.1.0.`);
  }

  await dockerExec(["mkdir", "-p", "/opt/data/plugins"]);
  await dockerExec(["cp", "-R", "/repo-plugin", "/opt/data/plugins/live-voice"]);
  await dockerExec(["chmod", "-R", "a+rX", "/opt/data/plugins/live-voice"]);
  await dockerExec(["hermes", "plugins", "enable", "live-voice"]);
  const pluginList = JSON.parse(await dockerExec(["hermes", "plugins", "list", "--json"], { stdoutOnly: true }));
  const plugin = pluginList.find((entry) => entry?.name === "live-voice");
  if (!plugin) throw new Error("Hermes did not discover the bundled plugin.");
  if (plugin.status !== "enabled") throw new Error(`Hermes reported plugin status ${String(plugin.status)}.`);
  if (plugin.version !== packageJson.version) {
    throw new Error(`Plugin v${String(plugin.version)} does not match package v${packageJson.version}.`);
  }
  const dashboardPlugins = JSON.parse(await dockerExec([
    "python", "-c",
    [
      "import json",
      "from hermes_cli.web_server import _discover_dashboard_plugins",
      "print(json.dumps(_discover_dashboard_plugins(), default=list))",
    ].join(";"),
  ], { stdoutOnly: true }));
  const dashboardPlugin = dashboardPlugins.find((entry) => entry?.name === "live-voice");
  if (!dashboardPlugin) throw new Error("Hermes Dashboard did not discover the bundled plugin.");
  if (dashboardPlugin.version !== packageJson.version) {
    throw new Error(`Dashboard plugin v${String(dashboardPlugin.version)} does not match package v${packageJson.version}.`);
  }
  if (dashboardPlugin.tab?.hidden !== true || !dashboardPlugin.slots?.includes("chat:top") || dashboardPlugin.has_api !== true) {
    throw new Error("Hermes Dashboard rejected the Live Voice chat slot or backend.");
  }

  // Hermes Desktop and the Webapp load the plugin from desktop/plugin.js.
  await python([
    "import tempfile",
    "from pathlib import Path",
    "from hermes_cli.desktop_plugin_halves import materialize_desktop_half, read_package_marker",
    "root = Path(tempfile.mkdtemp())",
    "copied = materialize_desktop_half(Path('/opt/data/plugins/live-voice'), root, 'live-voice')",
    "assert copied and (copied / 'plugin.js').is_file(), 'Desktop half was not copied'",
    "assert read_package_marker(copied), 'Desktop half has no package marker'",
  ]);

  // The relay gets its gateway from Hermes's own settings.
  await python([
    "import importlib.util",
    "from pathlib import Path",
    "from agent.secret_scope import build_profile_secret_scope, set_secret_scope",
    "home = Path('/tmp/relay-home')",
    "home.mkdir()",
    "(home / '.env').write_text('HERMES_LIVE_URL=\"http://127.0.0.1:8793\"\\nHERMES_LIVE_AUTH_TOKEN=\"relay-token\"\\n')",
    "spec = importlib.util.spec_from_file_location('relay', '/opt/data/plugins/live-voice/dashboard/plugin_api.py')",
    "relay = importlib.util.module_from_spec(spec)",
    "import sys; sys.modules['relay'] = relay",
    "spec.loader.exec_module(relay)",
    "assert relay._gateway_url() == 'http://127.0.0.1:8788', relay._gateway_url()",
    "set_secret_scope(build_profile_secret_scope(home))",
    "assert relay._gateway_url() == 'http://127.0.0.1:8793', relay._gateway_url()",
    "assert relay._gateway_token() == 'relay-token'",
  ]);

  await python([
    "from hermes_cli.plugins import discover_plugins, get_plugin_manager",
    "discover_plugins()",
    "plugin = get_plugin_manager()._plugins['live-voice']",
    "assert plugin.enabled and not plugin.error, plugin.error",
  ]);

  // The catalog runs the same command on a submission.
  const validation = await dockerExec(["hermes", "plugins", "validate", "--require-sdk", "/opt/data/plugins/live-voice"]);
  if (process.env.HERMES_COMPATIBILITY_VERBOSE) console.log(validation.trim());

  const authModule = (await python([
    "import importlib",
    "for name in ('hermes_cli.web_server_chat', 'hermes_cli.web_server'):",
    "    try:",
    "        module = importlib.import_module(name)",
    "    except ModuleNotFoundError as exc:",
    "        if exc.name != name: raise",
    "        continue",
    "    assert callable(getattr(module, '_ws_auth_ok', None)), 'Dashboard auth helper missing'",
    "    assert callable(getattr(module, '_ws_request_is_allowed', None)), 'Dashboard boundary helper missing'",
    "    print(name)",
    "    break",
    "else:",
    "    raise RuntimeError('Dashboard WebSocket auth module missing')",
  ])).trim();

  console.log(
    `Hermes compatibility smoke ok: Agent v${version}, plugin v${plugin.version} in the agent, Dashboard and Desktop, relay settings, catalog validation, and auth helpers in ${authModule}.`,
  );
} catch (error) {
  if (containerStarted) {
    const logs = await docker(["logs", "--tail", "160", container], { allowFailure: true });
    if (logs.trim()) process.stderr.write(`\nHermes container logs:\n${logs.trim()}\n`);
  }
  throw error;
} finally {
  await docker(["rm", "--force", container], { allowFailure: true });
  await docker(["volume", "rm", "--force", volume], { allowFailure: true });
}

function compareVersions(left, right) {
  const leftParts = left.split(".").map(Number);
  const rightParts = right.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index]) return leftParts[index] - rightParts[index];
  }
  return 0;
}

async function waitForCapabilities() {
  const deadline = Date.now() + 90_000;
  let lastError = "Hermes API did not start.";
  while (Date.now() < deadline) {
    const result = await docker([
      "exec", container, "python", "-c",
      [
        "import urllib.request",
        `request=urllib.request.Request('http://127.0.0.1:8642/v1/capabilities',headers={'Authorization':'Bearer ${apiKey}'})`,
        "print(urllib.request.urlopen(request,timeout=3).read().decode())",
      ].join(";"),
    ], { allowFailure: true, result: true });
    if (result.code === 0) return JSON.parse(result.stdout);
    lastError = result.stderr.trim() || result.stdout.trim() || lastError;
    await new Promise((resolveWait) => setTimeout(resolveWait, 1_000));
  }
  throw new Error(`Hermes API readiness timed out: ${lastError}`);
}

function assertCapabilities(capabilities) {
  const requiredFeatures = [
    "run_submission",
    "run_status",
    "run_events_sse",
    "run_stop",
    "run_approval_response",
    "tool_progress_events",
    "approval_events",
    "session_resources",
    "model_options",
    "session_chat",
    "session_chat_streaming",
    "session_model_lock",
  ];
  const missing = requiredFeatures.filter((feature) => capabilities?.features?.[feature] !== true);
  if (missing.length > 0) throw new Error(`Hermes is missing required capabilities: ${missing.join(", ")}.`);
  if (capabilities?.endpoints?.runs?.path !== "/v1/runs") {
    throw new Error("Hermes did not advertise the expected run endpoint.");
  }
  if (capabilities?.endpoints?.session_chat?.path !== "/api/sessions/{session_id}/chat") {
    throw new Error("Hermes did not advertise the expected saved-chat endpoint.");
  }
}

async function dockerExec(args, options) {
  return await docker(["exec", container, ...args], options);
}

async function python(lines) {
  return await dockerExec(["python", "-c", lines.join("\n")], { stdoutOnly: true });
}

async function docker(args, options = {}) {
  try {
    const result = await execFileAsync("docker", args, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
      timeout: options.timeout ?? 120_000,
    });
    const normalized = { code: 0, stdout: result.stdout, stderr: result.stderr };
    if (options.result) return normalized;
    // Hermes prints warnings on stderr, which would corrupt JSON output.
    return options.stdoutOnly ? result.stdout : `${result.stdout}${result.stderr}`;
  } catch (error) {
    const normalized = {
      code: typeof error.code === "number" ? error.code : 1,
      stdout: typeof error.stdout === "string" ? error.stdout : "",
      stderr: typeof error.stderr === "string" ? error.stderr : String(error.message ?? error),
    };
    if (options.allowFailure) return options.result ? normalized : `${normalized.stdout}${normalized.stderr}`;
    throw new Error(`docker ${args.join(" ")} failed: ${normalized.stderr.trim() || normalized.stdout.trim()}`);
  }
}
