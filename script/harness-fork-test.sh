#!/usr/bin/env bash
# harness-fork-test.sh — end-to-end test of the CLI harness against a local
# Anvil fork (Foundry), BEFORE any live Atlantic run.
#
#  1. Starts Anvil (chain 31337, default test keys) in the background.
#  2. Deploys QuotaPolicy + DemoTarget x2 via forge script (broadcast).
#  3. Runs the harness in --anvil mode (direct transport).
#  4. Asserts: harness exits 0 AND the JSON report says 7/7 passed.
#  5. Kills Anvil. Exits non-zero on any failure.
#
# Usage: bash script/harness-fork-test.sh
# (No real keys, no real network, no wallet touched — Anvil test keys only.)
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.foundry/bin:$PATH"

ANVIL_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" # account 0 (from the Anvil banner — never from memory)
SENDER_A_KEY="0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" # account 1
SENDER_B_KEY="0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" # account 2
RPC="http://127.0.0.1:8545"

echo "== 1. Starting Anvil =="
anvil --port 8545 --chain-id 31337 > /tmp/anvil-fork-test.log 2>&1 &
ANVIL_PID=$!
trap 'kill $ANVIL_PID 2>/dev/null || true' EXIT
for _ in $(seq 1 30); do
  curl -s -m 2 -X POST "$RPC" -H 'Content-Type: application/json' \
    --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' | grep -q 0x7a69 && break
  sleep 1
done
echo "Anvil up (PID $ANVIL_PID)"
# Guard: the deployer key must actually own funds on THIS instance.
# (A mistyped test key fails here loudly instead of after 4 broadcast retries.)
DEPLOYER_ADDR=$(cast wallet address --private-key "$ANVIL_KEY")
DEPLOYER_BAL=$(cast balance "$DEPLOYER_ADDR" --rpc-url "$RPC")
if [ "$DEPLOYER_BAL" = "0" ]; then
  echo "ERROR: deployer $DEPLOYER_ADDR has 0 balance on this Anvil — wrong test key? (Keys must be copied from the Anvil banner, never from memory.)"
  exit 1
fi
echo "Deployer $DEPLOYER_ADDR funded ($DEPLOYER_BAL wei)"

echo "== 2. Deploying MockRegistry + QuotaPolicy + DemoTarget x2 =="
# QuotaPolicy wires to a SponsorRegistry (fix 2); locally that is the
# MockRegistry from the test suite.
REGISTRY_ADDRESS=$(forge create test/CodeReviewFixes.t.sol:MockRegistry \
  --rpc-url "$RPC" --private-key "$ANVIL_KEY" --broadcast 2>/dev/null \
  | grep -E '^Deployed to:' | awk '{print $3}')
echo "REGISTRY=$REGISTRY_ADDRESS"
# A failed broadcast leaves resume state in BOTH broadcast/ and cache/;
# remove both or forge script refuses with "unfinished operations".
rm -rf broadcast/Deploy.s.sol/31337 cache/Deploy.s.sol/31337
DEPLOYER_KEY="$ANVIL_KEY" REGISTRY_ADDRESS="$REGISTRY_ADDRESS" forge script script/Deploy.s.sol \
  --rpc-url "$RPC" --private-key "$ANVIL_KEY" --broadcast > /tmp/deploy-fork-test.log 2>&1
cat /tmp/deploy-fork-test.log | grep -E "deployed to|Owner" || true

echo "== 3. Reading deployed addresses from the broadcast artifact =="
read -r POLICY_ADDRESS TARGET_ADDRESS TARGET2_ADDRESS <<< "$(
  node -e '
    const fs = require("fs");
    const j = JSON.parse(fs.readFileSync("broadcast/Deploy.s.sol/31337/run-latest.json", "utf8"));
    // Only CREATEs are deployments; CALLs also carry contractAddress (= call target).
    const addrs = j.transactions.filter(t => t.transactionType === "CREATE").map(t => t.contractAddress);
    if (addrs.length !== 3) { console.error("expected 3 deployments, got " + addrs.length); process.exit(1); }
    console.log(addrs.join(" "));
  '
)"
echo "POLICY=$POLICY_ADDRESS TARGET=$TARGET_ADDRESS TARGET2=$TARGET2_ADDRESS"

echo "== 4. Running the harness (--anvil, direct transport) =="
POLICY_ADDRESS="$POLICY_ADDRESS" TARGET_ADDRESS="$TARGET_ADDRESS" TARGET2_ADDRESS="$TARGET2_ADDRESS" \
  OPERATOR_KEY="$ANVIL_KEY" SENDER_A_KEY="$SENDER_A_KEY" SENDER_B_KEY="$SENDER_B_KEY" \
  REPORT="reports/report-fork-test.json" \
  node script/run-scenarios.mjs --anvil --allow-unknown-quota

echo "== 5. Asserting the JSON report =="
node -e '
  const fs = require("fs");
  const r = JSON.parse(fs.readFileSync("reports/report-fork-test.json", "utf8"));
  if (r.summary.passed !== 7 || r.summary.failed !== 0) {
    console.error(`REPORT CHECK FAILED: passed=${r.summary.passed} failed=${r.summary.failed}`);
    process.exit(1);
  }
  if (r.summary.totalSponsoredGasLimit !== "390000") {
    console.error(`REPORT CHECK FAILED: totalSponsoredGasLimit=${r.summary.totalSponsoredGasLimit}, expected 390000`);
    process.exit(1);
  }
  if (r.summary.usageA !== "200000" || r.summary.usageB !== "190000") {
    console.error(`REPORT CHECK FAILED: usageA=${r.summary.usageA} usageB=${r.summary.usageB}, expected 200000/190000`);
    process.exit(1);
  }
  console.log("REPORT CHECK OK: 7/7 passed, total sponsored gasLimit 390000, usage A=200000 B=190000");
'
echo "== FORK TEST PASSED =="
