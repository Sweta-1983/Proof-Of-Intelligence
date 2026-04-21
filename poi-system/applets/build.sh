#!/bin/bash
# Build PoI applets to WASM
set -e

echo "=== Building poi-staking ==="
cargo build -p poi_staking --target wasm32-unknown-unknown --release

echo "=== Building poi-registry ==="
cargo build -p poi_registry --target wasm32-unknown-unknown --release

echo "=== Building poi-executor (MCP) ==="
cargo build -p poi_executor --target wasm32-unknown-unknown --release

echo "=== Building poi-orchestrator (Cerebrum) ==="
cargo build -p poi_orchestrator --target wasm32-unknown-unknown --release

echo ""
echo "=== Build complete. Deploy commands: ==="
echo ""
echo "deploy --widl-file $(pwd)/poi-staking/poi_staking.widl \\"
echo "       --file-path $(pwd)/target/wasm32-unknown-unknown/release/poi_staking.wasm"
echo ""
echo "deploy --widl-file $(pwd)/poi-registry/poi_registry.widl \\"
echo "       --file-path $(pwd)/target/wasm32-unknown-unknown/release/poi_registry.wasm"
echo ""
echo "deploy --widl-file $(pwd)/poi-executor/poi_executor.widl \\"
echo "       --file-path $(pwd)/target/wasm32-unknown-unknown/release/poi_executor.wasm"
echo ""
echo "deploy --widl-file $(pwd)/poi-orchestrator/poi_orchestrator.widl \\"
echo "       --file-path $(pwd)/target/wasm32-unknown-unknown/release/poi_orchestrator.wasm"
