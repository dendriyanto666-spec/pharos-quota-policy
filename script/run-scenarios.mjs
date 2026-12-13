#!/usr/bin/env node
/**
 * run-scenarios.mjs — CLI proof harness for Pharos "Build Gasless", Track 1.
 *
 * Runs the 7 STRENGTHENED proof scenarios (two-sided boundaries + balance
 * snapshots + reason codes) and emits a machine-readable JSON report so a
 * reviewer verifies NUMBERS, not prose.
 *
 *   node script/run-scenarios.mjs --estimate            # quota budget only, no chain
 *   node script/run-scenarios.mjs --anvil               # full run vs local Anvil fork
 *   node script/run-scenarios.mjs --live                # full run vs Atlantic (needs spec+pack)
 *   node script/run-scenarios.mjs --live --transport direct   # "live policy check" (see below)
 *
 * TRANSPORTS
 *   direct         — the SENDER submits `policy.willPay(ctx)` as a normal
 *                    tx (fix 1: willPay requires msg.sender == ctx.sender,
 *                    so nobody else can submit it). The sender pays the
 *                    transport gas, recorded exactly per scenario. Used
 *                    by --anvil.
 *                    NOTE: a direct willPay call is NOT a gasless tx — it
 *                    proves the POLICY logic on a live chain, not the
 *                    sponsored flow. It is labelled as such in the report.
 *   sponsored-0x53 — the real gasless flow (type 0x53 tx). NOT IMPLEMENTED:
 *                    it needs the 0x53 RLP tx-format encoder, which the
 *                    official starter kit now provides (lib/sponsored_tx.js
 *                    in starter-kit/). The scenario logic, assertions
 *                    and reporting are transport-independent, so the swap is
 *                    one function (`submitSponsored`) — wired in Step 2.
 *
 * QUOTA BUDGET (Part B defect #1 — the account quota is FIXED, no top-ups)
 *   Run order is success-first, boundaries-after, with a reserve:
 *     S1 control (B, self-paid)      sponsored gas:        0
 *     S2 gasless within quota (A)                     50,000
 *     S4 per-tx cap bracket (B)                      119,999  (59,999 + 60,000; denied 60,001 = 0)
 *     S5 allowlist (A)                                10,000  (denials = 0)
 *     S7 micro-pool (A+B, 6 x 20,000)                120,000
 *     S3 daily drain (A)                              80,001  (79,999 + 1, then fresh-sender B: 1)
 *     S6 app revert (B)                               10,000
 *     TOTAL planned sponsored gas:                   390,000
 *     Policy global budget:                        1,000,000  -> reserve left: 610,000
 *     Per sender: A = 200,000 (exactly the daily quota), B = 190,000.
 *   The harness prints this estimate FIRST and REFUSES to run if the plan
 *   would eat into the reserve (policy budget, and the pack account quota
 *   when ACCOUNT_QUOTA_GAS is set). Bracketing uses minimal deltas.
 *   Admin/config txs are paid by the OPERATOR from its own balance, not
 *   from sponsorship quota — they are counted separately in the report.
 *
 * SELF-CHECKS (Part B defect #3): every scenario asserts expected vs actual
 * (reason codes, usage deltas, balances, events). A mismatch is logged as
 * FAIL immediately, the run continues to collect all evidence, and the
 * process exits 1 at the end. `--estimate` exits 2 on REFUSED.
 *
 * HARDENING (found while fork-testing, 7 Dec 2026 — both are harness bugs,
 * not contract bugs):
 * - Nonce tracking: immediately after tx.wait() returns, Anvil's
 *   getTransactionCount("pending") can still return the PRE-tx nonce
 *   (verified: mined tx, nonce still 8), so ethers re-uses the nonce and
 *   the next tx fails "nonce too low". The harness tracks operator/sender
 *   nonces locally (fetch once from "latest", increment per send, release
 *   on broadcast failure only).
 * - Balance snapshots: same lag class — balances are read at EXPLICIT
 *   block numbers (scenario start block / receipt block), never "latest".
 * - Event parsing: args are built from fragment.inputs (Object.entries()
 *   on ethers' Result drops the named keys).
 * - Epoch cooldown (fix 3): the contract's cooldown is measured in
 *   owner-bumped EPOCHS, not time. The demo config sets cooldown 0, so
 *   the harness only asserts cooldownRemaining() == 0 before submitting;
 *   if a deployment enables an epoch cooldown, bump the epoch (owner)
 *   between scenarios instead of waiting.
 *
 * ENV (never put keys in the repo; pass them via env only)
 *   RPC_URL, POLICY_ADDRESS, TARGET_ADDRESS, TARGET2_ADDRESS,
 *   OPERATOR_KEY (deployer/admin + voucher signer),
 *   SENDER_A_KEY, SENDER_B_KEY (Anvil defaults are used in --anvil mode),
 *   ACCOUNT_QUOTA_GAS (optional; pack quota in gas units — unknown until
 *     the address pack arrives), ACCOUNT_QUOTA_WEI (optional, same in wei),
 *   RESERVE_GAS (default 100000), REPORT (default reports/report-<ts>.json).
 */
import { ethers } from "ethers";
import { writeFileSync, mkdirSync } from "node:fs";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const REASON = {
  OK: 0, PAUSED: 1, DAILY_GAS_QUOTA_EXCEEDED: 2, PER_TX_GAS_CAP_EXCEEDED: 3,
  TARGET_NOT_ALLOWLISTED: 4, GLOBAL_BUDGET_EXHAUSTED: 5, TX_COUNT_WINDOW_EXCEEDED: 6,
  OUTSIDE_ACTIVE_WINDOW: 7, VOUCHER_INVALID: 8, VOUCHER_EXPIRED: 9,
  VOUCHER_REPLAYED: 10, COOLDOWN_ACTIVE: 11, CIRCUIT_BREAKER: 12,
  CALLS_INVALID: 13, SENDER_MISMATCH: 14,
};
const REASON_NAME = Object.fromEntries(Object.entries(REASON).map(([k, v]) => [v, k]));

const DEMO = {
  dailyGasQuota: 200_000,
  perTxGasCap: 150_000,
  globalBudget: 16_000_000, // total across 16 buckets (1M/bucket, fix 3)
  maxTxPerWindow: 10,
  cooldownEpochs: 0,
  breakerThreshold: 14_400_000, // total (900k/bucket, above planned spend)
};
const RESERVE_GAS = BigInt(process.env.RESERVE_GAS ?? "100000");

// Planned sponsored gas per scenario (gasLimit sums; denials consume 0).
const PLAN = [
  { id: "S1", name: "Control tx (B, self-paid)", gas: 0n },
  { id: "S2", name: "Gasless within quota (A)", gas: 50_000n },
  { id: "S4", name: "Per-tx cap bracket (B)", gas: 119_999n },
  { id: "S5", name: "Allowlist two directions (A)", gas: 10_000n },
  { id: "S7", name: "Micro-pool live (A+B)", gas: 120_000n },
  { id: "S3", name: "Daily quota bracket + fresh sender", gas: 80_001n },
  { id: "S6", name: "App revert consumes quota (B)", gas: 10_000n },
];
const PLANNED_TOTAL = PLAN.reduce((a, s) => a + s.gas, 0n); // 390,000
const PLANNED_PER_SENDER = { A: 200_000n, B: 190_000n };

// Anvil default test keys — COPIED FROM THE ANVIL BANNER (ground truth),
// never from memory: a one-char typo here makes the deployer unfunded.
const ANVIL = {
  rpc: "http://127.0.0.1:8545",
  operatorKey: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  senderAKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  senderBKey: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
};

// ---------------------------------------------------------------------------
// ABIs (minimal)
// ---------------------------------------------------------------------------
const POLICY_ABI = [
  "function willPay(tuple(uint256 chainId,address sender,uint64 nonce,uint64 gasLimit,uint256 maxFeePerGas,uint256 effectivePriorityFeePerGas,tuple(address to,uint256 value,bytes data)[] calls,bytes payerData) ctx) returns (bool)",
  "function previewWillPay(tuple(uint256 chainId,address sender,uint64 nonce,uint64 gasLimit,uint256 maxFeePerGas,uint256 effectivePriorityFeePerGas,tuple(address to,uint256 value,bytes data)[] calls,bytes payerData) ctx) view returns (uint8 reason, uint256 amount)",
  "function remainingDailyQuota(address sender) view returns (uint256)",
  "function remainingGlobalBudget() view returns (uint256)",
  "function remainingTxCount(address sender) view returns (uint256)",
  "function cooldownRemaining(address sender) view returns (uint256)",
  "function isAllowlisted(address target, bytes4 selector) view returns (bool)",
  "function paused() view returns (bool)",
  "function usage(address sender) view returns (uint256 gasUsed, uint256 txCount, uint256 windowStart)",
  "function globalGasUsed() view returns (uint256)",
  "function dailyGasQuota() view returns (uint128)",
  "function perTxGasCap() view returns (uint128)",
  "function globalBudget() view returns (uint128)",
  "function maxTxPerWindow() view returns (uint64)",
  "function cooldownEpochs() view returns (uint32)",
  "function currentEpoch() view returns (uint64)",
  "function breakerThreshold() view returns (uint128)",
  "function owner() view returns (address)",
  "function voucherSigner() view returns (address)",
  "function domainSeparator() view returns (bytes32)",
  "function setPerTxGasCap(uint256 c)",
  "function setAllowlist(address target, bytes4 selector, bool allowed)",
  "event SponsorshipApproved(address indexed sender, address indexed target, bytes4 indexed selector, uint256 gasRequested, uint256 amount)",
  "event SponsorshipDenied(address indexed sender, address indexed target, bytes4 indexed selector, uint256 gasRequested, uint8 reason)",
];
const TARGET_ABI = [
  "function submit(uint256 n)",
  "function lastValue() view returns (uint256)",
  "function callCount() view returns (uint256)",
];
const SUBMIT_SELECTOR = ethers.id("submit(uint256)").slice(0, 10); // 0x...

// ---------------------------------------------------------------------------
// CLI parsing
// ---------------------------------------------------------------------------
const args = new Set(process.argv.slice(2));
const MODE = args.has("--live") ? "live" : args.has("--anvil") ? "anvil" : args.has("--estimate") ? "estimate" : null;
if (!MODE) {
  console.error("Usage: node script/run-scenarios.mjs --estimate | --anvil | --live [--transport direct|sponsored-0x53]");
  process.exit(2);
}
const TRANSPORT = process.env.TRANSPORT
  ?? (args.has("--transport") ? process.argv[process.argv.indexOf("--transport") + 1] : null)
  ?? (MODE === "anvil" ? "direct" : "sponsored-0x53");
const ALLOW_UNKNOWN_QUOTA = args.has("--allow-unknown-quota") || MODE === "anvil";

// ---------------------------------------------------------------------------
// Estimate (works offline; reads on-chain caps when addresses are given)
// ---------------------------------------------------------------------------
function estimateText(accountQuotaGas, onChain) {
  const lines = [];
  lines.push("QUOTA BUDGET — strengthened live run (planned sponsored gas, gasLimit sums)");
  for (const s of PLAN) lines.push(`  ${s.id}  ${s.name.padEnd(38)} ${s.gas.toString().padStart(7)}`);
  lines.push(`  TOTAL planned sponsored gas: ${PLANNED_TOTAL}`);
  lines.push(`  Per sender: A = ${PLANNED_PER_SENDER.A} (== daily quota ${DEMO.dailyGasQuota}, drained exactly), B = ${PLANNED_PER_SENDER.B}`);
  lines.push(`  Policy global budget: ${DEMO.globalBudget} -> reserve left after run: ${BigInt(DEMO.globalBudget) - PLANNED_TOTAL}`);
  lines.push(`  Breaker threshold: ${DEMO.breakerThreshold} (planned spend ${PLANNED_TOTAL} < threshold, will not trip)`);
  if (onChain) {
    lines.push(`  On-chain caps read from policy: daily=${onChain.daily} cap=${onChain.cap} budget=${onChain.budget} maxTx=${onChain.maxTx} cooldown=${onChain.cooldown} epochs breaker=${onChain.breaker}`);
  }
  if (accountQuotaGas == null) {
    lines.push("  Pack account quota: UNKNOWN (set ACCOUNT_QUOTA_GAS) — live runs need --allow-unknown-quota");
  } else {
    lines.push(`  Pack account quota (per sender): ${accountQuotaGas}`);
    lines.push(`  Worst sender (A, ${PLANNED_PER_SENDER.A}) vs quota-reserve: ${PLANNED_PER_SENDER.A} <= ${accountQuotaGas} - ${RESERVE_GAS} = ${BigInt(accountQuotaGas) - RESERVE_GAS} ? ${PLANNED_PER_SENDER.A <= BigInt(accountQuotaGas) - RESERVE_GAS ? "YES" : "NO — REFUSE"}`);
  }
  lines.push(`  Policy-budget check: ${PLANNED_TOTAL} <= ${DEMO.globalBudget} - ${RESERVE_GAS} = ${BigInt(DEMO.globalBudget) - RESERVE_GAS} ? ${PLANNED_TOTAL <= BigInt(DEMO.globalBudget) - RESERVE_GAS ? "YES" : "NO — REFUSE"}`);
  return lines.join("\n");
}

function estimateVerdict(accountQuotaGas) {
  if (PLANNED_TOTAL > BigInt(DEMO.globalBudget) - RESERVE_GAS) return "REFUSED: plan eats into the policy-budget reserve";
  if (accountQuotaGas != null) {
    const worst = PLANNED_PER_SENDER.A > PLANNED_PER_SENDER.B ? PLANNED_PER_SENDER.A : PLANNED_PER_SENDER.B;
    if (worst > BigInt(accountQuotaGas) - RESERVE_GAS) return "REFUSED: plan eats into the pack-account reserve";
  }
  return "OK";
}

const accountQuotaGas = process.env.ACCOUNT_QUOTA_GAS ? BigInt(process.env.ACCOUNT_QUOTA_GAS) : null;

if (MODE === "estimate") {
  console.log(estimateText(accountQuotaGas, null));
  console.log(`VERDICT: ${estimateVerdict(accountQuotaGas)}`);
  process.exit(estimateVerdict(accountQuotaGas) === "OK" ? 0 : 2);
}

// ---------------------------------------------------------------------------
// Live / Anvil run
// ---------------------------------------------------------------------------
if (TRANSPORT === "sponsored-0x53") {
  console.error(
    "ERROR: transport 'sponsored-0x53' is NOT IMPLEMENTED.\n" +
    "It needs the real PaymentContext / type-0x53 tx-format spec, which is\n" +
    "blocked on the missing Quickstart repo (github.com/Prosperity-Protocol/gasless\n" +
    "returns 404) and the missing Notion Section 6.\n" +
    "Use --transport direct for a clearly-labelled 'live policy check' on Atlantic\n" +
    "(proves the POLICY logic on a live chain, NOT a gasless tx), or --anvil\n" +
    "for the full fork test. See README-SKELETON.md."
  );
  process.exit(2);
}

const RPC_URL = process.env.RPC_URL ?? (MODE === "anvil" ? ANVIL.rpc : "https://atlantic.dplabs-internal.com");
const CHAIN_ID = Number(process.env.CHAIN_ID ?? (MODE === "anvil" ? 31337 : 688689));
const POLICY_ADDRESS = process.env.POLICY_ADDRESS;
const TARGET_ADDRESS = process.env.TARGET_ADDRESS;
const TARGET2_ADDRESS = process.env.TARGET2_ADDRESS;
const OPERATOR_KEY = process.env.OPERATOR_KEY ?? (MODE === "anvil" ? ANVIL.operatorKey : null);
const SENDER_A_KEY = process.env.SENDER_A_KEY ?? (MODE === "anvil" ? ANVIL.senderAKey : null);
const SENDER_B_KEY = process.env.SENDER_B_KEY ?? (MODE === "anvil" ? ANVIL.senderBKey : null);

for (const [name, v] of [["POLICY_ADDRESS", POLICY_ADDRESS], ["TARGET_ADDRESS", TARGET_ADDRESS], ["TARGET2_ADDRESS", TARGET2_ADDRESS], ["OPERATOR_KEY", OPERATOR_KEY], ["SENDER_A_KEY", SENDER_A_KEY], ["SENDER_B_KEY", SENDER_B_KEY]]) {
  if (!v) { console.error(`ERROR: missing env ${name}`); process.exit(2); }
}

const provider = new ethers.JsonRpcProvider(RPC_URL);
const operator = new ethers.Wallet(OPERATOR_KEY, provider);
const senderA = new ethers.Wallet(SENDER_A_KEY, provider);
const senderB = new ethers.Wallet(SENDER_B_KEY, provider);
const policy = new ethers.Contract(POLICY_ADDRESS, POLICY_ABI, provider);
const policyAsOperator = policy.connect(operator);
const target = new ethers.Contract(TARGET_ADDRESS, TARGET_ABI, provider);
const target2 = new ethers.Contract(TARGET2_ADDRESS, TARGET_ABI, provider);
const targetAsB = target.connect(senderB);
const targetAsOperator = target.connect(operator);

// ---------------------------------------------------------------------------
// Report + check helpers
// ---------------------------------------------------------------------------
const report = {
  challenge: "Build Gasless on Pharos — Track 1 (Custom willPay Policy Contract)",
  mode: MODE,
  transport: TRANSPORT,
  transportNote: TRANSPORT === "direct"
    ? "direct willPay calls submitted by each sender (msg.sender == ctx.sender); proves POLICY logic on a live chain, NOT a gasless (0x53) tx"
    : "real sponsored (type 0x53) tx",
  chainId: CHAIN_ID,
  rpc: RPC_URL,
  policy: POLICY_ADDRESS,
  target: TARGET_ADDRESS,
  target2: TARGET2_ADDRESS,
  operator: operator.address,
  senderA: senderA.address,
  senderB: senderB.address,
  startedAt: new Date().toISOString(),
  estimate: { plannedSponsoredGas: PLANNED_TOTAL.toString(), policyBudget: DEMO.globalBudget, reserveGas: RESERVE_GAS.toString(), accountQuotaGas: accountQuotaGas?.toString() ?? null, verdict: null },
  scenarios: [],
  summary: null,
};
let failures = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtEth = (wei) => `${ethers.formatEther(wei)} ETH`;

function check(cond, label, scenario) {
  if (cond) { console.log(`    PASS ${label}`); return true; }
  console.log(`    *** FAIL ${label} ***`);
  scenario.pass = false;
  failures++;
  return false;
}

// Balance snapshot at an EXPLICIT block (defect fix): reading "latest"
// right after tx.wait() can return pre-tx state on Anvil (same lag class
// as the nonce bug), so balances are always read at a block number — the
// scenario's start block for "before", the receipt's block for "after".
async function balAt(addrs, blockTag) {
  const out = {};
  for (const a of addrs) out[a] = (await provider.getBalance(a, blockTag)).toString();
  return out;
}

function parsePolicyEvents(receipt) {
  const found = [];
  for (const log of receipt.logs) {
    try {
      const parsed = policy.interface.parseLog({ topics: [...log.topics], data: log.data });
      if (!parsed) continue;
      // Build a plain object keyed by the event's NAMED inputs.
      // (Object.entries() on ethers' Result drops the names and keeps only
      // numeric indices — that made args.amount undefined.)
      const args = {};
      parsed.fragment.inputs.forEach((input, i) => {
        const v = parsed.args[i];
        args[input.name] = typeof v === "bigint" ? v.toString() : v;
      });
      found.push({ name: parsed.name, args });
    } catch { /* not a policy event */ }
  }
  return found;
}

// --- Nonce tracking (defect fix) -------------------------------------------
// Immediately after tx.wait() returns, Anvil's getTransactionCount("pending")
// can still return the PRE-tx nonce (verified 7 Dec 2026: mined tx, nonce
// still 8), so ethers re-uses the nonce and the next tx fails "nonce too
// low". The harness therefore tracks operator/sender nonces LOCALLY: fetch
// once from "latest" at start, increment per send, release on BROADCAST
// failure only (a wait() failure does NOT release — the tx may be mined).
const nonceTrackers = new Map();
async function nextNonce(addr) {
  if (!nonceTrackers.has(addr)) {
    const base = await provider.getTransactionCount(addr, "latest");
    nonceTrackers.set(addr, base);
    console.log(`    (nonce tracker for ${addr.slice(0, 10)}… starts at ${base})`);
  }
  const n = nonceTrackers.get(addr);
  nonceTrackers.set(addr, n + 1);
  return n;
}
function releaseNonce(addr) {
  nonceTrackers.set(addr, (nonceTrackers.get(addr) ?? 1) - 1);
}
// Send a tx with an explicitly tracked nonce. `fn` receives the nonce and
// must return the sent tx (not yet waited on).
async function sendTracked(addr, fn) {
  const nonce = await nextNonce(addr);
  try {
    return await fn(nonce);
  } catch (e) {
    releaseNonce(addr);
    throw e;
  }
}
// Admin (operator) tx: tracked nonce + wait for the receipt.
let lastMinedBlock = 0;
async function operatorTx(fn) {
  const tx = await sendTracked(operator.address, fn);
  const rc = await tx.wait();
  lastMinedBlock = Math.max(lastMinedBlock, rc.blockNumber);
  return rc;
}

// Voucher signing (EIP-712; domain must match the deployed policy).
let nonceCounter = 0;
async function signVoucher(senderAddr, targetAddr, selector, maxGas) {
  const voucher = {
    sender: senderAddr, target: targetAddr, selector,
    maxGas: BigInt(maxGas),
    expiry: (await policy.currentEpoch()) + 1n, // epoch expiry (fix 3)
    nonce: BigInt(++nonceCounter),
  };
  const domain = { name: "QuotaPolicy", version: "1", chainId: CHAIN_ID, verifyingContract: POLICY_ADDRESS };
  const types = { Voucher: [
    { name: "sender", type: "address" }, { name: "target", type: "address" },
    { name: "selector", type: "bytes4" }, { name: "maxGas", type: "uint256" },
    { name: "expiry", type: "uint256" }, { name: "nonce", type: "uint256" },
  ] };
  const sig = await operator.signTypedData(domain, types, voucher);
  const payerData = ethers.AbiCoder.defaultAbiCoder().encode(
    ["tuple(address sender,address target,bytes4 selector,uint256 maxGas,uint256 expiry,uint256 nonce)", "bytes"],
    [[voucher.sender, voucher.target, voucher.selector, voucher.maxGas, voucher.expiry, voucher.nonce], sig]
  );
  return { voucher, payerData };
}

function makeCtx(senderAddr, targetAddr, selector, gas, payerData, callData) {
  // Real Atlantic PaymentContext (starter kit, selector 0x1e0cf379): the
  // call goes in `calls[0]`; `data` carries at least the 4-byte selector
  // (the direct transport never executes the target call — willPay only
  // reads the selector — so the bare selector is enough here).
  return {
    chainId: BigInt(CHAIN_ID),
    sender: senderAddr,
    nonce: 0n,
    gasLimit: BigInt(gas),
    maxFeePerGas: 1_000_000_000n,
    effectivePriorityFeePerGas: 0n,
    calls: [{ to: targetAddr, value: 0n, data: callData ?? selector }],
    payerData,
  };
}

// Epoch-cooldown guard (fix 3): cooldown is epoch-granular and the demo
// config disables it (0). If a deployment enables it, scenarios would be
// denied COOLDOWN_ACTIVE until the owner bumps the epoch — fail loudly
// here instead of masking the real reason.
async function waitCooldownChain(senderAddr) {
  const remaining = await policy.cooldownRemaining(senderAddr);
  if (remaining !== 0n) {
    throw new Error(`cooldownRemaining(${senderAddr}) = ${remaining} epochs; owner must bumpEpoch() between scenarios`);
  }
}

// Submit a sponsored request via the DIRECT transport: the SENDER calls
// willPay on-chain (fix 1: msg.sender must equal ctx.sender) with an
// explicitly tracked nonce, paying the transport gas itself. Transport
// cost is accumulated per sender on the scenario for exact balance checks.
// `scenario` accumulates the willPay tx gasUsed (real, live-chain cost:
// each call is its own tx, so EIP-2929 cold-access applies — unlike the
// Foundry profile, where setUp pre-warms the slots). Recorded in the JSON
// report as scenario.gasUsed (sum over the scenario's willPay txs).
const walletByAddr = new Map();
async function submitSponsored(ctx, senderAddr, scenario) {
  await waitCooldownChain(senderAddr);
  if (walletByAddr.size === 0) {
    walletByAddr.set(senderA.address, senderA);
    walletByAddr.set(senderB.address, senderB);
    walletByAddr.set(operator.address, operator);
  }
  const wallet = walletByAddr.get(senderAddr);
  if (!wallet) throw new Error(`no wallet for sender ${senderAddr}`);
  const tx = await sendTracked(senderAddr, (n) => policy.connect(wallet).willPay(ctx, { nonce: n }));
  const receipt = await tx.wait();
  lastMinedBlock = Math.max(lastMinedBlock, receipt.blockNumber);
  const events = parsePolicyEvents(receipt);
  const denied = events.find((e) => e.name === "SponsorshipDenied");
  if (denied) console.log(`    (willPay denied on-chain: ${REASON_NAME[Number(denied.args.reason)] ?? denied.args.reason})`);
  const transportCostWei = receipt.fee ?? receipt.gasUsed * (receipt.gasPrice ?? 0n);
  if (scenario) {
    scenario.gasUsed = (BigInt(scenario.gasUsed ?? "0") + receipt.gasUsed).toString();
    scenario.transportByAddr = scenario.transportByAddr ?? {};
    scenario.transportByAddr[senderAddr] =
      (BigInt(scenario.transportByAddr[senderAddr] ?? "0") + transportCostWei).toString();
  }
  return { tx, receipt, events, transportCostWei };
}

// Exact direct-transport balance check: the sender's balance must drop by
// precisely the transport gas it paid submitting willPay txs.
function checkTransportDelta(scenario, addr, before, after, label) {
  const expected = BigInt(scenario.transportByAddr?.[addr] ?? "0");
  const delta = BigInt(before[addr]) - BigInt(after[addr]);
  check(delta === expected, `${label} (delta ${fmtEth(delta)} == transport ${fmtEth(expected)})`, scenario);
}

async function preview(ctx) {
  await waitCooldownChain(ctx.sender);
  const [reason, amount] = await policy.previewWillPay(ctx);
  return { reason: Number(reason), amount };
}

async function usageOf(addr) {
  const [gasUsed, txCount] = await policy.usage(addr);
  return { gasUsed: BigInt(gasUsed), txCount: Number(txCount) };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  console.log(`\n=== Track 1 proof run — mode=${MODE} transport=${TRANSPORT} chain=${CHAIN_ID} ===`);
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== CHAIN_ID) throw new Error(`chainId mismatch: provider ${net.chainId} != expected ${CHAIN_ID}`);
  console.log(`Connected: ${RPC_URL} (chain ${net.chainId})`);

  // --- Estimate + reserve gate (reads on-chain caps when possible) ---
  let onChain = null;
  try {
    onChain = {
      daily: (await policy.dailyGasQuota()).toString(),
      cap: (await policy.perTxGasCap()).toString(),
      budget: (await policy.globalBudget()).toString(),
      maxTx: (await policy.maxTxPerWindow()).toString(),
      cooldown: (await policy.cooldownEpochs()).toString(),
      breaker: (await policy.breakerThreshold()).toString(),
    };
  } catch (e) { console.log(`(could not read on-chain caps: ${e.message})`); }
  console.log(estimateText(accountQuotaGas, onChain));
  const verdict = estimateVerdict(accountQuotaGas);
  report.estimate.verdict = verdict;
  console.log(`VERDICT: ${verdict}`);
  if (verdict !== "OK") { console.error("REFUSED: plan would eat into the reserve. Aborting before any tx."); process.exit(2); }
  if (accountQuotaGas == null && !ALLOW_UNKNOWN_QUOTA) {
    console.error("REFUSED: pack account quota is UNKNOWN. Set ACCOUNT_QUOTA_GAS or pass --allow-unknown-quota.");
    process.exit(2);
  }
  if (accountQuotaGas == null) console.log("WARNING: pack account quota unknown — proceeding (allowed flag set); policy-budget bound only.");

  // --- Preflight: policy owner/voucher signer must be the operator ---
  const owner = await policy.owner();
  if (owner.toLowerCase() !== operator.address.toLowerCase()) throw new Error(`policy owner ${owner} != operator ${operator.address}; deploy with this operator key`);
  const signer = await policy.voucherSigner();
  if (signer.toLowerCase() !== operator.address.toLowerCase()) throw new Error("voucher signer is not the operator; vouchers would fail");

  const sel = SUBMIT_SELECTOR;
  const results = [];
  const runScenario = async (id, name, fn) => {
    console.log(`\n--- ${id}: ${name} ---`);
    const s = { id, name, expected: "", actual: "", pass: true, txHash: null, reasonCode: null, balancesBefore: null, balancesAfter: null, notes: [] };
    results.push(s);
    try { await fn(s); } catch (e) { s.pass = false; failures++; console.log(`    *** ERROR ${e.message} ***`); s.notes.push(`ERROR: ${e.message}`); }
    report.scenarios.push(s);
    console.log(`--- ${id}: ${s.pass ? "PASS" : "FAIL"} ---`);
  };

  // ================= S1 — Control tx (B, self-paid) =================
  await runScenario("S1", "Control tx (B, self-paid)", async (s) => {
    s.expected = "Direct submit(5) from B succeeds; B balance decreases by exactly gasUsed*gasPrice; policy usage(B)==0; target state changes.";
    const startBlock = lastMinedBlock; // explicit block; getBlockNumber lags on Anvil
    const u0 = await usageOf(senderB.address);
    const g0 = await policy.globalGasUsed();
    const tx = await sendTracked(senderB.address, (n) => targetAsB.submit(5, { nonce: n }));
    const rc = await tx.wait();
    lastMinedBlock = Math.max(lastMinedBlock, rc.blockNumber);
    s.txHash = rc.hash;
    s.controlTxGasUsed = rc.gasUsed.toString();
    const balBefore = await balAt([senderB.address], startBlock);
    const balAfter = await balAt([senderB.address], rc.blockNumber);
    const balB0 = BigInt(balBefore[senderB.address]);
    const balB1 = BigInt(balAfter[senderB.address]);
    const cost = rc.gasUsed * (rc.gasPrice ?? 0n);
    s.balancesBefore = balBefore;
    s.balancesAfter = { ...balAfter, transportCostWei: cost.toString() };
    check(rc.status === 1, "control tx succeeded", s);
    check(balB0 - balB1 === cost, `B paid exactly gasUsed*gasPrice (${fmtEth(cost)}; delta ${fmtEth(balB0 - balB1)})`, s);
    check((await target.lastValue()) === 5n, "target lastValue == 5", s);
    const u1 = await usageOf(senderB.address);
    check(u1.gasUsed === u0.gasUsed && u1.txCount === u0.txCount, "control tx consumed NO sponsorship quota", s);
    check((await policy.globalGasUsed()) === g0, "globalGasUsed unchanged", s);
    s.actual = `status=${rc.status}, B paid ${fmtEth(cost)}, usage(B) unchanged`;
  });

  // ================= S2 — Gasless within quota (A) =================
  await runScenario("S2", "Gasless within quota (A)", async (s) => {
    s.expected = "willPay approves; A pays only direct-transport gas; SponsorshipApproved emitted with amount=gasLimit*maxFeePerGas; quotas decrease by exactly 50,000.";
    const startBlock = lastMinedBlock; // explicit block; getBlockNumber lags on Anvil
    const { payerData } = await signVoucher(senderA.address, TARGET_ADDRESS, sel, 50_000);
    const ctx = makeCtx(senderA.address, TARGET_ADDRESS, sel, 50_000, payerData);
    const pre = await preview(ctx);
    check(pre.reason === REASON.OK, `preflight reason OK (got ${REASON_NAME[pre.reason]})`, s);
    check(pre.amount === 50_000n * 1_000_000_000n, "preflight amount == 50,000 * 1 gwei", s);
    const { receipt, events } = await submitSponsored(ctx, senderA.address, s);
    s.txHash = receipt.hash;
    s.reasonCode = REASON.OK;
    const balBefore = await balAt([senderA.address], startBlock);
    const balAfter = await balAt([senderA.address], receipt.blockNumber);
    s.balancesBefore = balBefore;
    s.balancesAfter = balAfter;
    check(receipt.status === 1, "willPay tx succeeded", s);
    checkTransportDelta(s, senderA.address, balBefore, balAfter, "sender A paid only direct-transport gas");
    const appr = events.find((e) => e.name === "SponsorshipApproved");
    check(!!appr, "SponsorshipApproved event emitted", s);
    if (appr) check(BigInt(appr.args.amount) === 50_000n * 1_000_000_000n, "event amount == 50,000 * 1 gwei", s);
    const u = await usageOf(senderA.address);
    check(u.gasUsed === 50_000n, "usage(A) == 50,000", s);
    check((await policy.remainingDailyQuota(senderA.address)) === 150_000n, "remainingDailyQuota(A) == 150,000", s);
    s.actual = `approved, A delta 0, usage(A)=50,000`;
  });

  // ================= S4 — Per-tx cap bracket (B) =================
  await runScenario("S4", "Per-tx cap bracket (B)", async (s) => {
    s.expected = "Cap lowered to 60,000: 59,999 approved, 60,000 approved, 60,001 denied with PER_TX_GAS_CAP_EXCEEDED; usage(B) == 119,999; cap restored to 150,000.";
    const startBlock = lastMinedBlock; // explicit block; getBlockNumber lags on Anvil
    await operatorTx((n) => policyAsOperator.setPerTxGasCap(60_000, { nonce: n }));
    const step = async (gas, expectOk, expectReason) => {
      const { payerData } = await signVoucher(senderB.address, TARGET_ADDRESS, sel, gas);
      const ctx = makeCtx(senderB.address, TARGET_ADDRESS, sel, gas, payerData);
      const pre = await preview(ctx);
      check(pre.reason === expectReason, `preflight ${gas} gas -> ${REASON_NAME[expectReason]} (got ${REASON_NAME[pre.reason]})`, s);
      const { receipt, events } = await submitSponsored(ctx, senderB.address, s);
      const denied = events.find((e) => e.name === "SponsorshipDenied");
      const appr = events.find((e) => e.name === "SponsorshipApproved");
      if (expectOk) check(!!appr && !denied, `${gas} gas approved`, s);
      else { check(!!denied && Number(denied.args.reason) === expectReason, `${gas} gas denied with ${REASON_NAME[expectReason]}`, s); s.reasonCode = expectReason; }
      return receipt;
    };
    await step(59_999, true, REASON.OK);
    await step(60_000, true, REASON.OK);
    const denyRc = await step(60_001, false, REASON.PER_TX_GAS_CAP_EXCEEDED);
    s.txHash = denyRc.hash;
    const u = await usageOf(senderB.address);
    check(u.gasUsed === 119_999n, "usage(B) == 119,999 (denial consumed nothing)", s);
    const balBefore = await balAt([senderB.address], startBlock);
    const balAfter = await balAt([senderB.address], denyRc.blockNumber);
    checkTransportDelta(s, senderB.address, balBefore, balAfter, "sender B paid only direct-transport gas across bracket");
    s.balancesBefore = balBefore;
    s.balancesAfter = balAfter;
    await operatorTx((n) => policyAsOperator.setPerTxGasCap(150_000, { nonce: n }));
    check((await policy.perTxGasCap()) === 150_000n, "cap restored to 150,000", s);
    s.actual = "59,999 + 60,000 approved; 60,001 denied (cap); usage(B)=119,999";
  });

  // ================= S5 — Allowlist, two directions (A) =================
  await runScenario("S5", "Allowlist two directions + admin add (A)", async (s) => {
    s.expected = "Same target + wrong selector denied; other target + right selector denied; after admin adds otherTarget, the same tx succeeds; usage(A) grows only by the approved 10,000; A pays only transport gas.";
    const startBlock = lastMinedBlock; // explicit block; getBlockNumber lags on Anvil
    const wrongSel = "0xdeadbeef";
    const deny = async (tgt, selector, label) => {
      const { payerData } = await signVoucher(senderA.address, tgt, selector, 10_000);
      const ctx = makeCtx(senderA.address, tgt, selector, 10_000, payerData);
      const pre = await preview(ctx);
      check(pre.reason === REASON.TARGET_NOT_ALLOWLISTED, `preflight ${label} -> TARGET_NOT_ALLOWLISTED`, s);
      const { events } = await submitSponsored(ctx, senderA.address, s);
      const d = events.find((e) => e.name === "SponsorshipDenied");
      check(!!d && Number(d.args.reason) === REASON.TARGET_NOT_ALLOWLISTED, `${label} denied on-chain`, s);
      s.reasonCode = REASON.TARGET_NOT_ALLOWLISTED;
    };
    await deny(TARGET_ADDRESS, wrongSel, "same target + wrong selector");
    await deny(TARGET2_ADDRESS, sel, "other target + right selector");
    const u0 = await usageOf(senderA.address);
    await operatorTx((n) => policyAsOperator.setAllowlist(TARGET2_ADDRESS, sel, true, { nonce: n }));
    check(await policy.isAllowlisted(TARGET2_ADDRESS, sel), "otherTarget now allowlisted", s);
    const { payerData } = await signVoucher(senderA.address, TARGET2_ADDRESS, sel, 10_000);
    const ctx = makeCtx(senderA.address, TARGET2_ADDRESS, sel, 10_000, payerData);
    const pre = await preview(ctx);
    check(pre.reason === REASON.OK, "preflight after admin-add -> OK", s);
    const { receipt, events } = await submitSponsored(ctx, senderA.address, s);
    s.txHash = receipt.hash;
    check(!!events.find((e) => e.name === "SponsorshipApproved"), "same tx now approved after admin-add", s);
    const u1 = await usageOf(senderA.address);
    check(u1.gasUsed - u0.gasUsed === 10_000n, "only the approved 10,000 consumed quota", s);
    const balBefore = await balAt([senderA.address], startBlock);
    const balAfter = await balAt([senderA.address], receipt.blockNumber);
    checkTransportDelta(s, senderA.address, balBefore, balAfter, "sender A paid only direct-transport gas");
    s.balancesBefore = balBefore;
    s.balancesAfter = balAfter;
    s.actual = "both directions denied, then approved after admin-add; usage(A) +10,000";
  });

  // ================= S7 — Micro-pool live (A+B) =================
  await runScenario("S7", "Micro-pool live, 3-4 senders x rounds (A+B)", async (s) => {
    s.expected = "A+B alternate 20,000 x 3 rounds (120,000 total): per-sender usage sums == global delta; no double-counting; totals asserted, NOT timing/order; A+B pay only transport gas.";
    const startBlock = lastMinedBlock; // explicit block; getBlockNumber lags on Anvil
    const g0 = await policy.globalGasUsed();
    const uA0 = await usageOf(senderA.address);
    const uB0 = await usageOf(senderB.address);
    let approved = 0;
    const txHashes = [];
    for (let r = 0; r < 3; r++) {
      for (const [who, addr] of [["A", senderA.address], ["B", senderB.address]]) {
        const { payerData } = await signVoucher(addr, TARGET_ADDRESS, sel, 20_000);
        const ctx = makeCtx(addr, TARGET_ADDRESS, sel, 20_000, payerData);
        const pre = await preview(ctx);
        check(pre.reason === REASON.OK, `preflight round ${r + 1} sender ${who} -> OK`, s);
        const { receipt, events } = await submitSponsored(ctx, addr, s);
        txHashes.push(receipt.hash);
        if (events.find((e) => e.name === "SponsorshipApproved")) approved++;
      }
    }
    s.txHash = txHashes[0] ?? null;
    s.notes.push(`tx hashes (6): ${txHashes.join(", ")}`);
    const uA1 = await usageOf(senderA.address);
    const uB1 = await usageOf(senderB.address);
    const g1 = await policy.globalGasUsed();
    check(approved === 6, "6/6 micro-pool requests approved", s);
    check(uA1.gasUsed - uA0.gasUsed === 60_000n, "usage(A) +60,000", s);
    check(uB1.gasUsed - uB0.gasUsed === 60_000n, "usage(B) +60,000", s);
    check(g1 - g0 === 120_000n, "global delta == 120,000", s);
    check((uA1.gasUsed - uA0.gasUsed) + (uB1.gasUsed - uB0.gasUsed) === g1 - g0, "per-sender sum == global delta (no double-counting)", s);
    check(g1 <= (await policy.globalBudget()), "spend never exceeds the pool", s);
    const balBefore = await balAt([senderA.address, senderB.address], startBlock);
    const balAfter = await balAt([senderA.address, senderB.address], lastMinedBlock);
    checkTransportDelta(s, senderA.address, balBefore, balAfter, "A paid only direct-transport gas");
    checkTransportDelta(s, senderB.address, balBefore, balAfter, "B paid only direct-transport gas");
    s.balancesBefore = balBefore;
    s.balancesAfter = balAfter;
    s.actual = `6 approved, per-sender +60,000/+60,000, global +120,000`;
    s.notes.push("Live run uses the senders available (A+B); the Foundry test is the concurrency proof (8 senders). Extra activated senders can be added via env in future runs.");
  });

  // ================= S3 — Daily quota bracket + fresh sender =================
  await runScenario("S3", "Daily quota bracket + fresh sender", async (s) => {
    s.expected = "A drains to exactly 0 (79,999 + 1 after 60,000 used); next 1-gas denied with DAILY_GAS_QUOTA_EXCEEDED (usage unchanged); same 1-gas call from B (fresh quota) SUCCEEDS; A+B pay only transport gas.";
    const startBlock = lastMinedBlock; // explicit block; getBlockNumber lags on Anvil
    const uA0 = await usageOf(senderA.address); // expect 120,000 used (S2 50k + S5 10k + S7 60k)
    check(uA0.gasUsed === 120_000n, `usage(A) before drain == 120,000 (got ${uA0.gasUsed})`, s);
    const approve = async (addr, gas) => {
      const { payerData } = await signVoucher(addr, TARGET_ADDRESS, sel, gas);
      const ctx = makeCtx(addr, TARGET_ADDRESS, sel, gas, payerData);
      const pre = await preview(ctx);
      check(pre.reason === REASON.OK, `preflight ${gas} gas -> OK`, s);
      const { events } = await submitSponsored(ctx, addr, s);
      check(!!events.find((e) => e.name === "SponsorshipApproved"), `${gas} gas approved`, s);
    };
    await approve(senderA.address, 79_999);
    check((await policy.remainingDailyQuota(senderA.address)) === 1n, "remainingDailyQuota(A) == 1", s);
    await approve(senderA.address, 1);
    check((await policy.remainingDailyQuota(senderA.address)) === 0n, "quota drained to exactly 0", s);
    // One more gas unit: denied, usage unchanged.
    const { payerData } = await signVoucher(senderA.address, TARGET_ADDRESS, sel, 1);
    const denyCtx = makeCtx(senderA.address, TARGET_ADDRESS, sel, 1, payerData);
    const preDeny = await preview(denyCtx);
    check(preDeny.reason === REASON.DAILY_GAS_QUOTA_EXCEEDED, "preflight -> DAILY_GAS_QUOTA_EXCEEDED", s);
    const { receipt, events } = await submitSponsored(denyCtx, senderA.address, s);
    s.txHash = receipt.hash;
    s.reasonCode = REASON.DAILY_GAS_QUOTA_EXCEEDED;
    check(!!events.find((e) => e.name === "SponsorshipDenied"), "denial emitted on-chain", s);
    const uA1 = await usageOf(senderA.address);
    check(uA1.gasUsed === 200_000n, "denial consumed nothing (usage still 200,000)", s);
    // Fresh sender B, same call: SUCCEEDS.
    const { payerData: pdB } = await signVoucher(senderB.address, TARGET_ADDRESS, sel, 1);
    const ctxB = makeCtx(senderB.address, TARGET_ADDRESS, sel, 1, pdB);
    const preB = await preview(ctxB);
    check(preB.reason === REASON.OK, "preflight fresh sender B -> OK", s);
    const rB = await submitSponsored(ctxB, senderB.address, s);
    check(!!rB.events.find((e) => e.name === "SponsorshipApproved"), "fresh sender B approved", s);
    const uB = await usageOf(senderB.address);
    check(uB.gasUsed === 180_000n, "usage(B) == 180,000 (119,999 + 60,000 + 1)", s);
    const balBefore = await balAt([senderA.address, senderB.address], startBlock);
    const balAfter = await balAt([senderA.address, senderB.address], rB.receipt.blockNumber);
    checkTransportDelta(s, senderA.address, balBefore, balAfter, "A paid only direct-transport gas");
    checkTransportDelta(s, senderB.address, balBefore, balAfter, "B paid only direct-transport gas");
    s.balancesBefore = balBefore;
    s.balancesAfter = balAfter;
    s.actual = "A drained to exactly 0, next 1-gas denied; B fresh-sender 1-gas approved";
  });

  // ================= S6 — App revert consumes quota (B) =================
  await runScenario("S6", "App revert consumes quota + fee-rule pair (B)", async (s) => {
    s.expected = "willPay approves 10,000 for submit(0); usage(B) grows by 10,000 even though the app call reverts; the revert tx still costs gas; paired with S3 (denial consumes 0) this proves the fee rule both ways.";
    const startBlock = lastMinedBlock; // explicit block; getBlockNumber lags on Anvil
    const uB0 = await usageOf(senderB.address); // expect 180,000
    check(uB0.gasUsed === 180_000n, `usage(B) before == 180,000 (got ${uB0.gasUsed})`, s);
    const { payerData } = await signVoucher(senderB.address, TARGET_ADDRESS, sel, 10_000);
    const ctx = makeCtx(senderB.address, TARGET_ADDRESS, sel, 10_000, payerData);
    const pre = await preview(ctx);
    check(pre.reason === REASON.OK, "preflight -> OK", s);
    const { receipt, events } = await submitSponsored(ctx, senderB.address, s);
    s.txHash = receipt.hash;
    check(!!events.find((e) => e.name === "SponsorshipApproved"), "willPay approved before the app call", s);
    // The app call itself reverts (submit(0)), exactly like the reference app.
    // Sent with an explicit gasLimit (no estimation — estimation throws on
    // reverting calls) and a tracked nonce.
    const lastBefore = await target.lastValue();
    const callCountBefore = await target.callCount();
    const revertTx = await sendTracked(senderB.address, (n) => targetAsB.submit(0, { gasLimit: 100_000, nonce: n }));
    // ethers v6 throws on tx.wait() when the receipt status is 0 — but the
    // revert IS the expected outcome here (the app-level revert we prove),
    // so take the receipt off the error instead of failing the run.
    let revertReceipt;
    try {
      revertReceipt = await revertTx.wait();
    } catch (e) {
      revertReceipt = e.receipt;
      if (!revertReceipt) throw e;
    }
    lastMinedBlock = Math.max(lastMinedBlock, revertReceipt.blockNumber);
    check(revertReceipt.status === 0, "submit(0) reverted (status 0)", s);
    check((await target.lastValue()) === lastBefore, "revert changed no target state", s);
    check((await target.callCount()) === callCountBefore, "revert did not count as a call", s);
    const uB1 = await usageOf(senderB.address);
    check(uB1.gasUsed === 190_000n, "quota STILL consumed: usage(B) == 190,000 despite revert", s);
    s.revertTxGasUsed = revertReceipt.gasUsed.toString();
    const revertCost = revertReceipt.fee ?? revertReceipt.gasUsed * (revertReceipt.gasPrice ?? 0n);
    check(revertCost > 0n, `revert tx still cost gas (${fmtEth(revertCost)}) — payer is billed`, s);
    const balBefore = await balAt([senderB.address], startBlock);
    const balAfter = await balAt([senderB.address], revertReceipt.blockNumber);
    const paidByB = BigInt(balBefore[senderB.address]) - BigInt(balAfter[senderB.address]);
    check(paidByB === revertCost + BigInt(s.transportByAddr?.[senderB.address] ?? "0"), `B paid exactly revert + transport cost (paid ${fmtEth(paidByB)}, revert ${fmtEth(revertCost)}, transport ${fmtEth(BigInt(s.transportByAddr?.[senderB.address] ?? "0"))})`, s);
    s.balancesBefore = balBefore;
    s.balancesAfter = balAfter;
    s.notes.push("Fee rule, side A (this scenario): approval-then-revert consumes quota. Side B (S3): willPay denial consumes 0. Together they prove the Notion fee rule both ways.");
    s.notes.push("In direct transport the revert tx is paid by B; in the real 0x53 flow the same gas is billed to the sponsor (payer).");
    s.actual = "approved 10,000, submit(0) reverted, usage(B)=190,000, revert cost gas";
  });

  // ================= Summary =================
  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  const totalSponsored = (await policy.globalGasUsed()).toString();
  report.summary = {
    passed, failed,
    totalSponsoredGasLimit: totalSponsored,
    usageA: (await usageOf(senderA.address)).gasUsed.toString(),
    usageB: (await usageOf(senderB.address)).gasUsed.toString(),
    reserveRemainingVsPolicyBudget: (BigInt(DEMO.globalBudget) - BigInt(totalSponsored)).toString(),
    finishedAt: new Date().toISOString(),
  };
  mkdirSync("reports", { recursive: true });
  const reportPath = process.env.REPORT ?? `reports/report-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`\n=== SUMMARY: ${passed}/${results.length} scenarios passed, ${failed} failed ===`);
  console.log(`Total sponsored gasLimit: ${totalSponsored} (planned ${PLANNED_TOTAL}; reserve left vs policy budget: ${report.summary.reserveRemainingVsPolicyBudget})`);
  console.log(`Report written to: ${reportPath}`);
  if (failed > 0) { console.error("RESULT: FAIL — see report for mismatches."); process.exit(1); }
  console.log("RESULT: ALL SCENARIOS PASSED");
}

main().catch((e) => { console.error(`FATAL: ${e.message}`); process.exit(1); });
