"""Live Voice for Hermes: a status tool and a slash command.

Audio runs in a separate gateway (npm package hermes-live-voice). Hermes loads
desktop/plugin.js and dashboard/plugin_api.py, which connect its UI to it.
"""

from __future__ import annotations

from typing import Any

from . import schemas, tools


def register(ctx: Any) -> None:
    ctx.register_tool(
        name="hermes_live_status",
        toolset="live-voice",
        schema=schemas.HERMES_LIVE_STATUS,
        handler=tools.gateway_status,
        description="Check the Live Voice gateway.",
    )
    ctx.register_command(
        "live-voice",
        _slash_command,
        description="Show whether the Live Voice gateway is running and ready.",
    )


def _slash_command(raw_args: str = "") -> str:
    return tools.gateway_status({"include_readiness": "ready" in raw_args.split()})
