#!/usr/bin/env python3
"""Check the packaged plugin's manifests and files. It doesn't need Hermes."""

from __future__ import annotations

import json
import py_compile
import re
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
PLUGIN_DIR = ROOT / "plugins" / "live-voice"
DASHBOARD_DIR = PLUGIN_DIR / "dashboard"


def main() -> None:
    py_compile.compile(str(DASHBOARD_DIR / "plugin_api.py"), doraise=True)
    if not (PLUGIN_DIR / "desktop" / "plugin.js").is_file():
        raise AssertionError("desktop/plugin.js is missing")
    # Hermes reports a plugin without a Python entry point as failed, and its
    # catalog only takes entry points written with hermes_sdk.
    entry = (PLUGIN_DIR / "__init__.py").read_text(encoding="utf-8")
    if "from hermes_sdk import Plugin" not in entry or "def register" in entry:
        raise AssertionError("__init__.py must declare a hermes_sdk plugin")

    manifest = (PLUGIN_DIR / "plugin.yaml").read_text(encoding="utf-8")
    package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    for expected in [
        "name: live-voice",
        "kind: standalone",
        "requires_hermes: ",
        "- name: HERMES_LIVE_AUTH_TOKEN",
    ]:
        if expected not in manifest:
            raise AssertionError(f"plugin.yaml missing {expected!r}")

    version_match = re.search(r"^version:[ \t]*([^\s#]+)", manifest, re.MULTILINE)
    if version_match is None:
        raise AssertionError("plugin.yaml is missing a version")
    assert_equal(version_match.group(1), package["version"], "plugin/package version")

    dashboard_manifest = json.loads((DASHBOARD_DIR / "manifest.json").read_text(encoding="utf-8"))
    assert_equal(dashboard_manifest["name"], "live-voice", "dashboard plugin name")
    assert_equal(dashboard_manifest["version"], package["version"], "dashboard/package version")
    assert_equal(dashboard_manifest["tab"]["path"], "/live-voice", "dashboard tab path")
    assert_equal(dashboard_manifest["entry"], "dist/index.js", "dashboard entry")
    assert_equal(dashboard_manifest["tab"]["hidden"], True, "slot-only dashboard plugin")
    assert_equal(dashboard_manifest["slots"], ["chat:top"], "native chat slot")
    assert_equal(dashboard_manifest["api"], "plugin_api.py", "dashboard API")

    canonical_assets = {
        ROOT / "clients" / "browser" / "hermes-live-client.js": DASHBOARD_DIR / "dist" / "hermes-live-client.js",
        ROOT / "clients" / "browser" / "mic-worklet.js": DASHBOARD_DIR / "dist" / "mic-worklet.js",
    }
    for source, copy in canonical_assets.items():
        if source.read_bytes() != copy.read_bytes():
            raise AssertionError(f"dashboard asset is stale: {copy.relative_to(ROOT)}")

    browser_files = [
        PLUGIN_DIR / "desktop" / "plugin.js",
        DASHBOARD_DIR / "dist" / "index.js",
        *canonical_assets.values(),
    ]
    secret_markers = [
        "__HERMES_SESSION_TOKEN__",
        "HERMES_LIVE_AUTH_TOKEN",
        "GEMINI_API_KEY",
        "OPENAI_API_KEY",
        "HERMES_AGENT_API_SERVER_KEY",
    ]
    for path in browser_files:
        source = path.read_text(encoding="utf-8")
        found = [marker for marker in secret_markers if marker in source]
        if found:
            raise AssertionError(f"{path.relative_to(ROOT)} names a secret: {found}")

    print("Plugin smoke ok: manifests, Dashboard API syntax, synced assets, and no secrets in the browser files")


def assert_equal(actual: Any, expected: Any, label: str) -> None:
    if actual != expected:
        raise AssertionError(f"{label}: expected {expected!r}, got {actual!r}")


if __name__ == "__main__":
    main()
