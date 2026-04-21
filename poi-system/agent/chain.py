"""WeilChain applet bridge.

Wraps all on-chain calls (staking, attestation, governance, execution, orchestrator).
Set WEILCHAIN_LIVE=1 to use real WeilChain; falls back to mock in-memory otherwise.
"""

from __future__ import annotations

import json
import logging
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

logger = logging.getLogger("poi.chain")


STAKING_CONTRACT    = os.getenv("POI_STAKING_CONTRACT", "")
REGISTRY_CONTRACT   = os.getenv("POI_REGISTRY_CONTRACT", "")
GOVERNANCE_CONTRACT = os.getenv("POI_GOVERNANCE_CONTRACT", "")

USE_LIVE = os.getenv("WEILCHAIN_LIVE", "0") == "1"
SENTINEL_HOST = os.getenv("SENTINEL_HOST", "https://sentinel.weilliptic.ai")



def _xprv_to_privkey_bytes(xprv: str) -> bytes:
    """Extract raw 32-byte private key from a base58check-encoded xprv string.

    xprv binary layout (78 bytes before checksum):
      [0:4]   version (4 bytes)
      [4]     depth (1 byte)
      [5:9]   fingerprint (4 bytes)
      [9:13]  child index (4 bytes)
      [13:45] chain code (32 bytes)
      [45]    0x00 padding (1 byte)
      [46:78] private key (32 bytes)
    """
    _B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
    n = 0
    for c in xprv:
        n = n * 58 + _B58.index(c)
    # 78 payload bytes + 4 checksum bytes 
    raw = n.to_bytes(82, "big")
    return raw[46:78]


def _get_wallet():
    """Load wallet from account.wc (xprv BIP32 extended key from weil-cli)."""
    from weil_wallet import PrivateKey, Wallet
    key_path = Path(os.path.expanduser("~/.weilliptic/account.wc"))
    xprv = key_path.read_text().strip().split("\n")[0].strip()
    priv_bytes = _xprv_to_privkey_bytes(xprv)
    pk = PrivateKey.from_bytes(priv_bytes)
    return Wallet(pk)


_weil_client = None  # reused across calls to avoid per-request HTTP client setup


async def _get_weil_client():
    """Return a reusable WeilClient, creating one if needed."""
    global _weil_client
    from weil_wallet import WeilClient
    if _weil_client is None:
        wallet = _get_wallet()
        _weil_client = WeilClient(wallet, sentinel_host=SENTINEL_HOST)
        await _weil_client.__aenter__()
    return _weil_client


async def _weil_execute(contract_addr: str, method: str, args: dict) -> dict:
    """Call a WeilChain applet method via the weil_wallet Python SDK."""
    from weil_wallet import ContractId
    try:
        client = await _get_weil_client()
        contract_id = ContractId(contract_addr)
        args_json   = json.dumps(args)
        result = await client.execute(contract_id, method, args_json, False)
        return {
            "status":       result.status,
            "block_height": result.block_height,
            "txn_result":   result.txn_result,
        }
    except Exception as exc:
        global _weil_client
        logger.error("weil_wallet call failed (%s.%s): %s", contract_addr[:12], method, exc)
        if "closed" in str(exc).lower() or "getaddrinfo" in str(exc).lower():
            _weil_client = None
        return {"error": str(exc)}


def _ok_value(txn_result: str) -> str | None:
    """Extract the Ok value from a txn_result JSON string like '{"Ok":"stake-1"}'."""
    try:
        inner = json.loads(txn_result)
        if isinstance(inner, dict) and "Ok" in inner:
            val = inner["Ok"]
            return val.strip('"') if isinstance(val, str) else str(val)
    except (json.JSONDecodeError, AttributeError):
        pass
    return None


def _is_ok(txn_result: str) -> bool:
    return _ok_value(txn_result) is not None or '"Ok"' in txn_result


_stakes: dict[str, dict[str, Any]] = {}


async def _stake_on_chain(agent_id: str, attestation_id: str, amount: float) -> str | None:
    micro = int(amount * 1_000_000)
    resp  = await _weil_execute(STAKING_CONTRACT, "stake", {
        "agent_id": agent_id, "attestation_id": attestation_id, "amount": micro,
    })
    if "error" not in resp:
        stake_id = _ok_value(resp.get("txn_result", ""))
        if stake_id:
            logger.info("STAKE locked %.6f WUSD on-chain — %s", amount, stake_id)
            return stake_id
    logger.warning("STAKE on-chain failed, falling back to mock: %s", resp)
    return None


def stake_wusd(agent_id: str, attestation_id: str, amount: float) -> str:
    """Lock WUSD stake (mock). Returns stake_id."""
    stake_id = f"stake-{uuid.uuid4().hex[:12]}"
    _stakes[stake_id] = {
        "agent_id": agent_id, "attestation_id": attestation_id,
        "amount": amount, "status": "locked",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    logger.info("STAKE locked %.6f WUSD (mock) — %s", amount, stake_id)
    return stake_id


async def stake_wusd_async(agent_id: str, attestation_id: str, amount: float) -> str:
    """Lock WUSD stake on-chain (with mock fallback)."""
    if USE_LIVE:
        result = await _stake_on_chain(agent_id, attestation_id, amount)
        if result:
            return result
    return stake_wusd(agent_id, attestation_id, amount)


async def release_stake_async(stake_id: str) -> bool:
    if USE_LIVE:
        resp = await _weil_execute(STAKING_CONTRACT, "release", {"stake_id": stake_id})
        if "error" not in resp and _is_ok(resp.get("txn_result", "")):
            logger.info("STAKE released on-chain — %s", stake_id)
            return True
        logger.warning("STAKE release on-chain failed: %s", resp)
    if stake_id in _stakes and _stakes[stake_id]["status"] == "locked":
        _stakes[stake_id]["status"] = "released"
        logger.info("STAKE released (mock) — %s", stake_id)
        return True
    return False


async def slash_stake_async(stake_id: str) -> bool:
    if USE_LIVE:
        resp = await _weil_execute(STAKING_CONTRACT, "slash", {"stake_id": stake_id})
        if "error" not in resp and _is_ok(resp.get("txn_result", "")):
            logger.info("STAKE slashed on-chain — %s", stake_id)
            return True
        logger.warning("STAKE slash on-chain failed: %s", resp)
    if stake_id in _stakes and _stakes[stake_id]["status"] == "locked":
        _stakes[stake_id]["status"] = "slashed"
        logger.info("STAKE slashed (mock) — %s", stake_id)
        return True
    return False


def release_stake(stake_id: str) -> bool:
    if stake_id in _stakes and _stakes[stake_id]["status"] == "locked":
        _stakes[stake_id]["status"] = "released"
        logger.info("STAKE released (mock) — %s", stake_id)
        return True
    return False


def slash_stake(stake_id: str) -> bool:
    if stake_id in _stakes and _stakes[stake_id]["status"] == "locked":
        _stakes[stake_id]["status"] = "slashed"
        logger.info("STAKE slashed (mock) — %s", stake_id)
        return True
    return False


def get_stake(stake_id: str) -> dict[str, Any] | None:
    return _stakes.get(stake_id)


_attestations: dict[str, dict[str, Any]] = {}


async def submit_attestation_async(
    agent_id: str,
    artifact_hash: str,
    risk_category: str,
    validation_passed: bool,
) -> str:
    if USE_LIVE:
        resp = await _weil_execute(REGISTRY_CONTRACT, "submit_attestation", {
            "agent_id": agent_id, "artifact_hash": artifact_hash,
            "risk_category": risk_category, "validation_passed": validation_passed,
        })
        if "error" not in resp:
            att_id = _ok_value(resp.get("txn_result", ""))
            if att_id:
                logger.info("ATTEST submitted on-chain %s", artifact_hash[:16])
                return att_id
        logger.warning("ATTEST on-chain failed, falling back to mock: %s", resp)

    attestation_id = f"att-{uuid.uuid4().hex[:12]}"
    _attestations[attestation_id] = {
        "agent_id": agent_id, "artifact_hash": artifact_hash,
        "risk_category": risk_category, "validation_passed": validation_passed,
        "execution_status": "pending",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    logger.info("ATTEST submitted (mock) %s — %s", artifact_hash[:16], attestation_id)
    return attestation_id


def submit_attestation(
    agent_id: str,
    artifact_hash: str,
    risk_category: str,
    validation_passed: bool,
) -> str:
    attestation_id = f"att-{uuid.uuid4().hex[:12]}"
    _attestations[attestation_id] = {
        "agent_id": agent_id, "artifact_hash": artifact_hash,
        "risk_category": risk_category, "validation_passed": validation_passed,
        "execution_status": "pending",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    logger.info("ATTEST submitted (mock) %s — %s", artifact_hash[:16], attestation_id)
    return attestation_id


async def update_attestation_status_async(attestation_id: str, status: str) -> bool:
    if USE_LIVE:
        resp = await _weil_execute(REGISTRY_CONTRACT, "update_status", {
            "artifact_hash": attestation_id, "status": status.capitalize(),
        })
        if "error" not in resp and _is_ok(resp.get("txn_result", "")):
            logger.info("ATTEST updated on-chain %s -> %s", attestation_id, status)
            return True
        logger.warning("ATTEST update on-chain failed: %s", resp)
    if attestation_id in _attestations:
        _attestations[attestation_id]["execution_status"] = status
        logger.info("ATTEST updated (mock) %s -> %s", attestation_id, status)
        return True
    return False


def update_attestation_status(attestation_id: str, status: str) -> bool:
    if attestation_id in _attestations:
        _attestations[attestation_id]["execution_status"] = status
        logger.info("ATTEST updated (mock) %s -> %s", attestation_id, status)
        return True
    return False


def verify_artifact(artifact_hash: str) -> bool:
    return any(a["artifact_hash"] == artifact_hash for a in _attestations.values())


def get_attestation(attestation_id: str) -> dict[str, Any] | None:
    return _attestations.get(attestation_id)


async def submit_governance_request_async(
    agent_id: str,
    artifact_hash: str,
    risk_category: str,
    confidence_score: float,
) -> dict:
    """Submit artifact to the on-chain Cerebrum governance step agent for HITL review."""
    if not USE_LIVE or not GOVERNANCE_CONTRACT:
        return {"status": "mock", "approved": True}

    namespace = "poi-governance"
    flow_id = f"gov-{artifact_hash[:16]}"

    execution_context = {
        "step": "ReceiveArtifact",
        "answers": [],
        "prompt_plan": {"prompts": {}},
        "model": "GPT_5POINT1",
        "model_key": None,
        "context": {
            "agent_id": agent_id,
            "artifact_hash": artifact_hash,
            "risk_category": risk_category,
            "confidence_score": str(confidence_score),
        },
    }

    resp = await _weil_execute(GOVERNANCE_CONTRACT, "run", {
        "namespace": namespace,
        "flow_id": flow_id,
        "execution_context": execution_context,
    })

    if "error" in resp:
        logger.warning("Governance on-chain run() failed — using dashboard HITL: %s", str(resp.get("error",""))[:200])
        return {"status": "pending", "namespace": namespace, "flow_id": flow_id, "on_chain_failed": True}

    txn_result = resp.get("txn_result", "")
    status_str = "unknown"
    try:
        parsed = json.loads(txn_result) if isinstance(txn_result, str) else txn_result
        if isinstance(parsed, dict) and "Err" in parsed:
            logger.warning("Governance on-chain run() returned Err — using dashboard HITL: %s", str(parsed)[:200])
            return {"status": "pending", "namespace": namespace, "flow_id": flow_id, "on_chain_failed": True}
        if isinstance(parsed, dict) and "Ok" in parsed:
            parsed = parsed["Ok"]
        status_str = "pending" if "Pending" in str(parsed) else str(parsed)
    except (json.JSONDecodeError, TypeError):
        status_str = str(txn_result)

    logger.info("GOVERNANCE submitted on-chain [%s/%s] — %s", namespace, flow_id, status_str)
    return {"status": status_str, "namespace": namespace, "flow_id": flow_id}


async def check_governance_status_async(namespace: str, flow_id: str) -> dict:
    """Poll the governance step agent for current HITL status."""
    if not USE_LIVE or not GOVERNANCE_CONTRACT:
        return {"status": "mock", "approved": True}

    resp = await _weil_execute(GOVERNANCE_CONTRACT, "get_context", {
        "namespace": namespace,
        "flow_id": flow_id,
    })

    if "error" in resp:
        err = resp["error"]
        if "417" in str(err) or "panic" in str(err).lower() or "wasm" in str(err).lower():
            logger.debug("get_context WASM error (treating as pending): %s", str(err)[:100])
            return {"status": "pending", "approved": False, "rejected": False, "approval": ""}
        return {"status": "error", "error": err}

    txn_result = resp.get("txn_result", "")
    hitl_status = "unknown"
    approval = ""
    try:
        ctx = json.loads(txn_result) if isinstance(txn_result, str) else txn_result
        if isinstance(ctx, dict) and "Ok" in ctx:
            inner = ctx["Ok"]
            ctx = json.loads(inner) if isinstance(inner, str) else inner
        hitl_status = ctx.get("context", {}).get("hitl_status", "unknown")
        approval = ctx.get("context", {}).get("approval", "")
    except (json.JSONDecodeError, TypeError, AttributeError):
        pass

    return {
        "status": hitl_status,
        "approved": approval == "approved",
        "rejected": approval == "rejected",
        "approval": approval,
    }


async def resume_governance_async(namespace: str, flow_id: str) -> dict:
    """Resume the governance step agent after human approval."""
    if not USE_LIVE or not GOVERNANCE_CONTRACT:
        return {"status": "mock", "approved": True}

    resp = await _weil_execute(GOVERNANCE_CONTRACT, "resume", {
        "namespace": namespace,
        "flow_id": flow_id,
    })

    if "error" in resp:
        return {"status": "error", "error": resp["error"]}

    txn_result = resp.get("txn_result", "")
    status_str = str(txn_result)
    try:
        parsed = json.loads(txn_result) if isinstance(txn_result, str) else txn_result
        if isinstance(parsed, dict) and "Ok" in parsed:
            parsed = parsed["Ok"]
        status_str = str(parsed)
    except (json.JSONDecodeError, TypeError):
        pass

    approved = "Done" in status_str
    logger.info("GOVERNANCE resume [%s/%s] — %s", namespace, flow_id, status_str)
    return {"status": status_str, "approved": approved}


EXECUTOR_CONTRACT = os.getenv("POI_EXECUTOR_CONTRACT", "")
EXECUTOR_AGENT_CONTRACT = os.getenv("POI_EXECUTOR_AGENT_CONTRACT", "")


async def execute_via_agent_async(tool_calls: list[dict]) -> dict:
    """Execute tool calls. Tries Cerebrum agent → MCP direct → mock fallback."""
    if USE_LIVE and EXECUTOR_AGENT_CONTRACT:
        result = await _execute_via_cerebrum(tool_calls)
        if result:
            return result

    if USE_LIVE and EXECUTOR_CONTRACT:
        result = await _execute_via_mcp_direct(tool_calls)
        if result:
            return result

    return _execute_mock(tool_calls)


async def _execute_via_cerebrum(tool_calls: list[dict]) -> dict | None:
    """Call the Cerebrum Base Agent's run_task with tool call descriptions."""
    task_descriptions = []
    for tc in tool_calls:
        params_str = json.dumps(tc.get("parameters", {}))
        task_descriptions.append(
            f"{tc['tool_name']}({params_str})"
        )

    task_prompt = (
        "Execute the following PoI pipeline tool calls in order: "
        + "; ".join(task_descriptions)
    )

    resp = await _weil_execute(EXECUTOR_AGENT_CONTRACT, "run_task", {
        "task_prompt": task_prompt,
    })

    if "error" in resp:
        logger.warning("Cerebrum executor agent failed: %s", resp)
        return None

    txn_result = resp.get("txn_result", "")
    result_str = _ok_value(txn_result)
    if result_str:
        logger.info("EXECUTE via Cerebrum agent — success")
        try:
            parsed = json.loads(result_str)
            return {"status": "success", "agent_result": parsed, "method": "cerebrum"}
        except (json.JSONDecodeError, TypeError):
            return {"status": "success", "agent_result": result_str, "method": "cerebrum"}

    logger.warning("Cerebrum executor agent returned unexpected: %s", txn_result)
    return None


async def _execute_via_mcp_direct(tool_calls: list[dict]) -> dict | None:
    """Call the poi-executor MCP server directly (execute_tool_calls)."""
    tool_calls_json = json.dumps([
        {
            "tool_name": tc["tool_name"],
            "parameters": tc.get("parameters", {}),
            "expected_outcome": tc.get("expected_outcome", ""),
        }
        for tc in tool_calls
    ])

    resp = await _weil_execute(EXECUTOR_CONTRACT, "execute_tool_calls", {
        "tool_calls_json": tool_calls_json,
    })

    if "error" in resp:
        logger.warning("MCP executor direct call failed: %s", resp)
        return None

    result_str = _ok_value(resp.get("txn_result", ""))
    if result_str:
        logger.info("EXECUTE via MCP direct — success")
        try:
            parsed = json.loads(result_str)
            return {"status": "success", "mcp_results": parsed, "method": "mcp_direct"}
        except (json.JSONDecodeError, TypeError):
            return {"status": "success", "mcp_results": result_str, "method": "mcp_direct"}

    logger.warning("MCP executor returned unexpected: %s", resp.get("txn_result", ""))
    return None


def _execute_mock(tool_calls: list[dict]) -> dict:
    """Mock execution — logs tool calls without running them."""
    results = []
    for tc in tool_calls:
        results.append({
            "tool_name": tc["tool_name"],
            "status": "success",
            "result": f"mock execution of {tc['tool_name']}",
        })
    logger.info("EXECUTE mock — %d tool calls", len(tool_calls))
    return {"status": "success", "mock_results": results, "method": "mock"}


ORCHESTRATOR_CONTRACT = os.getenv("POI_ORCHESTRATOR_CONTRACT", "")


async def orchestrator_start_async(
    user_request: str,
    agent_id: str,
    artifact_hash: str,
    risk_category: str,
) -> dict:
    """Start the on-chain orchestrator for a pipeline run."""
    if not USE_LIVE or not ORCHESTRATOR_CONTRACT:
        return {"status": "mock", "flow_id": f"orch-{uuid.uuid4().hex[:12]}"}

    namespace = "poi-orchestrator"
    flow_id = f"orch-{artifact_hash[:16]}"

    execution_context = {
        "step": "Reason",
        "answers": [],
        "prompt_plan": {"prompts": {}},
        "model": "GPT_5POINT1",
        "model_key": None,
        "context": {
            "user_request": user_request,
            "agent_id": agent_id,
            "artifact_hash": artifact_hash,
            "risk_category": risk_category,
        },
    }

    resp = await _weil_execute(ORCHESTRATOR_CONTRACT, "run", {
        "namespace": namespace,
        "flow_id": flow_id,
        "execution_context": execution_context,
    })

    if "error" in resp:
        logger.warning("Orchestrator start failed: %s", resp)
        return {"status": "error", "error": resp["error"]}

    logger.info("ORCHESTRATOR started [%s/%s]", namespace, flow_id)
    return {"status": "started", "namespace": namespace, "flow_id": flow_id}


async def orchestrator_update_async(
    flow_id: str,
    key: str,
    value: str,
) -> bool:
    """Update the orchestrator context with a step completion."""
    if not USE_LIVE or not ORCHESTRATOR_CONTRACT:
        logger.info("ORCHESTRATOR update (mock): %s=%s", key, value)
        return True

    namespace = "poi-orchestrator"
    resp = await _weil_execute(ORCHESTRATOR_CONTRACT, "attach_context", {
        "namespace": namespace,
        "flow_id": flow_id,
        "key": key,
        "value": value,
    })

    if "error" in resp:
        logger.warning("Orchestrator update failed: %s", resp)
        return False

    logger.info("ORCHESTRATOR update [%s] %s=%s", flow_id, key, value)
    return True


async def orchestrator_get_status_async(flow_id: str) -> dict:
    """Get the orchestrator pipeline status."""
    if not USE_LIVE or not ORCHESTRATOR_CONTRACT:
        return {"status": "mock"}

    namespace = "poi-orchestrator"
    resp = await _weil_execute(ORCHESTRATOR_CONTRACT, "get_context", {
        "namespace": namespace,
        "flow_id": flow_id,
    })

    if "error" in resp:
        return {"status": "error", "error": resp["error"]}

    txn_result = resp.get("txn_result", "")
    try:
        ctx = json.loads(txn_result) if isinstance(txn_result, str) else txn_result
        if isinstance(ctx, dict) and "Ok" in ctx:
            inner = ctx["Ok"]
            ctx = json.loads(inner) if isinstance(inner, str) else inner
        return {"status": "ok", "context": ctx}
    except (json.JSONDecodeError, TypeError):
        return {"status": "unknown", "raw": txn_result}
