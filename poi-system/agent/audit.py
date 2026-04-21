"""Audit logging for the PoI pipeline.

Every pipeline step is logged here — in-memory always, on-chain when WEILCHAIN_LIVE=1.
Also drives the real-time SSE event stream for the dashboard.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import uuid
from datetime import datetime, timezone
from typing import Any

logger = logging.getLogger("poi.audit")

USE_LIVE = os.getenv("WEILCHAIN_LIVE", "0") == "1"
SENTINEL_HOST = os.getenv("SENTINEL_HOST", "https://sentinel.weilliptic.ai")

_audit_log: list[dict[str, Any]] = []

# job_id -> list of subscriber queues for SSE streaming
_step_subscribers: dict[str, list[asyncio.Queue]] = {}


def subscribe(job_id: str) -> asyncio.Queue:
    """Subscribe to real-time step events for a pipeline job."""
    q: asyncio.Queue = asyncio.Queue()
    _step_subscribers.setdefault(job_id, []).append(q)
    return q


def unsubscribe(job_id: str, q: asyncio.Queue) -> None:
    """Remove a subscriber queue."""
    subs = _step_subscribers.get(job_id, [])
    if q in subs:
        subs.remove(q)
    if not subs:
        _step_subscribers.pop(job_id, None)


def _notify_subscribers(job_id: str, event: dict) -> None:
    """Push an event to all subscribers of a job (non-blocking)."""
    for q in _step_subscribers.get(job_id, []):
        try:
            q.put_nowait(event)
        except asyncio.QueueFull:
            pass

_audit_client = None


def _get_audit_client():
    """Lazily create WeilClient for audit logging."""
    global _audit_client
    if _audit_client is not None:
        return _audit_client
    try:
        from pathlib import Path
        from weil_wallet import PrivateKey, Wallet, WeilClient

        key_path = Path(os.path.expanduser("~/.weilliptic/account.wc"))
        if not key_path.exists():
            return None

        _B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
        xprv = key_path.read_text().strip().split("\n")[0].strip()
        n = 0
        for c in xprv:
            n = n * 58 + _B58.index(c)
        raw = n.to_bytes(82, "big")
        priv_bytes = raw[46:78]

        pk = PrivateKey.from_bytes(priv_bytes)
        wallet = Wallet(pk)
        _audit_client = WeilClient(wallet, sentinel_host=SENTINEL_HOST)
        return _audit_client
    except Exception as exc:
        logger.warning("Audit SDK client init failed: %s", exc)
        return None


_audit_client_initialized = False


async def _ensure_audit_client():
    """Ensure the audit client has been initialized (resolve audit applet address)."""
    global _audit_client_initialized
    client = _get_audit_client()
    if client is None:
        return None
    if not _audit_client_initialized:
        try:
            await client.__aenter__()
            _audit_client_initialized = True
        except Exception as exc:
            logger.warning("Audit client init failed: %s", exc)
            return None
    return client


async def _audit_on_chain(entry: dict[str, Any]) -> str | None:
    """Submit an audit entry to WeilChain via the Audit SDK."""
    client = await _ensure_audit_client()
    if client is None:
        return None

    try:
        log_str = json.dumps(entry, default=str)
        result = await client.audit(log_str)
        if result and hasattr(result, "block_height"):
            logger.info(
                "AUDIT on-chain [%s] block=%s",
                entry.get("step", "?"),
                result.block_height,
            )
            return f"block-{result.block_height}"
    except Exception as exc:
        logger.warning("Audit on-chain failed: %s", exc)
        _audit_client_initialized = False
    return None


def log_step(
    step_name: str,
    agent_id: str,
    artifact_hash: str | None = None,
    input_data: dict[str, Any] | None = None,
    output_data: dict[str, Any] | None = None,
    status: str = "ok",
    job_id: str | None = None,
) -> str:
    """Record an audit entry for a pipeline step. Returns the entry ID.

    Logs to both in-memory (for API queries) and on-chain (for tamper-proof
    persistence) when WEILCHAIN_LIVE=1.
    """
    entry_id = str(uuid.uuid4())
    entry = {
        "entry_id": entry_id,
        "step": step_name,
        "agent_id": agent_id,
        "artifact_hash": artifact_hash,
        "input": input_data or {},
        "output": output_data or {},
        "status": status,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    _audit_log.append(entry)
    logger.info("AUDIT [%s] %s — %s", step_name, status, entry_id)

    if job_id:
        _notify_subscribers(job_id, {
            "type": "step",
            "step": step_name,
            "status": status,
            "entry_id": entry_id,
            "timestamp": entry["timestamp"],
            "detail": (output_data or {}).get("detail", ""),
        })

    if USE_LIVE:
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(_audit_on_chain(entry))
        except RuntimeError:
            pass

    return entry_id


def get_audit_trail(agent_id: str | None = None) -> list[dict[str, Any]]:
    """Return audit entries, optionally filtered by agent_id."""
    if agent_id is None:
        return list(_audit_log)
    return [e for e in _audit_log if e["agent_id"] == agent_id]


def dump_audit_json() -> str:
    """Serialize the full audit log to JSON."""
    return json.dumps(_audit_log, indent=2, default=str)


def clear() -> None:
    """Clear the in-memory audit log (for testing)."""
    _audit_log.clear()
