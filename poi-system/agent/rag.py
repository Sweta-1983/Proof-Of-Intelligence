"""RAG (Retrieval Augmented Generation) module for policy-aware validation.

Loads organization policy documents into ChromaDB vector store and retrieves
relevant policies at runtime to inject into LLM prompts. This makes the
reasoning and validation layers policy-aware without hardcoding rules.
"""

from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Optional

logger = logging.getLogger("poi.rag")

_collection = None
_client = None

POLICIES_DIR = Path(__file__).parent / "policies"


def _get_collection():
    """Get or create the ChromaDB collection with policy documents."""
    global _collection, _client

    if _collection is not None:
        return _collection

    try:
        import chromadb
    except ImportError:
        logger.warning("chromadb not installed — RAG disabled")
        return None

    persist_dir = str(Path(__file__).parent / ".chromadb")
    _client = chromadb.PersistentClient(path=persist_dir)

    _collection = _client.get_or_create_collection(
        name="poi_policies",
        metadata={"hnsw:space": "cosine"},
    )

    if _collection.count() == 0:
        _load_policies()

    logger.info("ChromaDB ready — %d policy chunks loaded", _collection.count())
    return _collection


def _load_policies():
    """Load policy documents from the policies/ directory into ChromaDB."""
    if _collection is None:
        return

    if not POLICIES_DIR.exists():
        logger.warning("No policies directory found at %s", POLICIES_DIR)
        return

    documents = []
    metadatas = []
    ids = []
    doc_id = 0

    for policy_file in POLICIES_DIR.glob("*.txt"):
        category = policy_file.stem
        content = policy_file.read_text(encoding="utf-8")

        for line in content.strip().splitlines():
            line = line.strip()
            if not line:
                continue
            documents.append(line)
            metadatas.append({"category": category, "source": policy_file.name})
            ids.append(f"policy_{doc_id}")
            doc_id += 1

    if documents:
        _collection.add(
            documents=documents,
            metadatas=metadatas,
            ids=ids,
        )
        logger.info("Loaded %d policy chunks from %s", len(documents), POLICIES_DIR)


def retrieve_policies(query: str, n_results: int = 5) -> list[dict]:
    """Retrieve the most relevant policy documents for a given query.

    Args:
        query: The user request or artifact goal to match against.
        n_results: Number of relevant policies to return.

    Returns:
        List of dicts with 'text', 'category', and 'similarity' fields.
    """
    collection = _get_collection()
    if collection is None:
        return []

    try:
        results = collection.query(
            query_texts=[query],
            n_results=min(n_results, collection.count()),
        )
    except Exception as e:
        logger.warning("ChromaDB query failed: %s", e)
        return []

    policies = []
    if results and results["documents"]:
        for i, doc in enumerate(results["documents"][0]):
            metadata = results["metadatas"][0][i] if results["metadatas"] else {}
            distance = results["distances"][0][i] if results["distances"] else 0.0
            similarity = 1 - distance  # cosine distance to similarity

            policies.append({
                "text": doc,
                "category": metadata.get("category", "unknown"),
                "source": metadata.get("source", "unknown"),
                "similarity": round(similarity, 3),
            })

    logger.info("Retrieved %d policies for query: %s", len(policies), query[:80])
    return policies


def format_policies_for_prompt(policies: list[dict]) -> str:
    """Format retrieved policies into a string for LLM prompt injection."""
    if not policies:
        return ""

    lines = ["Relevant organizational policies (MUST consider these in your assessment):"]
    for p in policies:
        lines.append(f"  - [{p['category'].upper()}] {p['text']}")

    return "\n".join(lines)


def add_policy(text: str, category: str = "custom") -> dict:
    """Add a new policy in plain English. Instantly embedded and searchable."""
    collection = _get_collection()
    if collection is None:
        return {"error": "ChromaDB not available"}

    doc_id = f"policy_custom_{collection.count()}"
    collection.add(
        documents=[text],
        metadatas=[{"category": category, "source": "user_added"}],
        ids=[doc_id],
    )
    logger.info("Added custom policy [%s]: %s", category, text[:80])
    return {"id": doc_id, "text": text, "category": category, "status": "added"}


def reload_policies():
    """Force reload of policy documents from disk."""
    global _collection, _client
    _collection = None
    _client = None
    logger.info("Policy store cleared — will reload on next query")
    _get_collection()
