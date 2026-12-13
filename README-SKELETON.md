# QuotaPolicy — Track 1 Skeleton (Pharos "Build Gasless")

> **STATUS: SKELETON — NOT DEPLOYED, NOT SUBMITTED.**
> The real `willPay` / `PaymentContext` spec is **UNVERIFIED** (see below).
> This skeleton proves the policy logic locally with Foundry tests and a
> full CLI harness run against a local Anvil fork; deployment waits for
> (a) the address pack A/B/C and (b) the real interface spec.

Challenge: Build Gasless on Pharos (Prosperity), Atlantic Testnet, 7–17 Dec 2026.
Track: **1 — Custom willPay Policy Contract**. Target submit: 15–16 Dec 2026.

## Files

| File | What it is |
|---|---|
| `contracts/interfaces/ISponsor.sol` | ⚠️ **PLACEHOLDER / UNVERIFIED** interface: `willPay(PaymentContext) → (bool, uint256)`, 8-field `PaymentContext`. Guessed from the Notion description only. |
| `contracts/QuotaPolicy.sol` | The policy contract: layered quotas + EIP-712 voucher + cooldown + circuit breaker + quota views. |
| `contracts/DemoTarget.sol` | Minimal target: `submit(n)` succeeds if `n > 0`, reverts if `n == 0` (mirrors the official reference app). |
| `test/QuotaPolicy.t.sol` | Foundry tests (27): all boundary rules + voucher + cooldown + breaker + views + concurrent micro-pool. |
| `test/StrengthenedScenarios.t.sol` | Foundry tests (8): the 7 STRENGTHENED proof scenarios — two-sided brackets, fresh-sender control, allowlist two directions, fee-rule pair, enlarged micro-pool. |
| `test/GasProfile.t.sol` | Foundry tests (20): per-decision gas measurements + regression bounds (see `GAS-REPORT.md`) + a minimal-mode approval test + a `checkVoucher` gas test. |
| `test/Round10.t.sol` | Foundry tests (10): the §10 check order (cap before stage 1), Yul stage 1, low-s behavior change, dirty-high-bits fail-closed, config packing + narrowed setter maxima. |
| `test/Invariants.t.sol` | Foundry invariant/fuzz tests (4 invariants, 256 runs × depth 64): quota accounting under random willPay sequences. |
| `GAS-REPORT.md` | Gas report: per-decision before/after table, optimizations, live Anvil costs, cap reasoning. |
| `THREAT-MODEL.md` | Threat model: what the policy defends against and what it does not. |
| `script/Deploy.s.sol` | Forge deploy script: QuotaPolicy + DemoTarget ×2, demo config (see below). Keys from env only, never committed. |
| `script/run-scenarios.mjs` | CLI proof harness (ethers 6): runs the 7 strengthened scenarios in quota-safe order, emits a machine-readable JSON report. |
| `script/harness-fork-test.sh` | One-command end-to-end test of the harness: Anvil → deploy → run → assert 7/7 + quota totals. |
| `reports/report-fork-test.json` | Latest harness run evidence (7/7 passed, 76 checks, totals below). Reports are evidence and are kept in the repo. |
| `package.json`, `node_modules/` | Harness dependency (`ethers` 6). `node_modules/` is gitignored. |
| `foundry.toml`, `lib/forge-std/` | Foundry config; forge-std vendored (plain copy, no git submodule). |
| `README-SKELETON.md` | This file. |

## What QuotaPolicy enforces (check order in `willPay` — cheapest first, see `GAS-REPORT.md` §10)

1. **Paused** — manual pause, or auto-paused by the circuit breaker.
2. **Active window** — optional policy validity period (default: always active).
3. **Allowlist** — target contract + function selector must be allowed.
4. **Per-tx gas cap** (default 300,000 gas — see `GAS-REPORT.md` §6 for
   why; the demo deploy pins 150,000). The cap runs before the voucher
   checks, so an over-cap request never pays for them (see
   `GAS-REPORT.md` §10).
5. **Voucher stage 1** — the cheap voucher checks, before any quota
   SLOAD: payerData shape, field binding (sender/target/selector/
   maxGas vs the call), and expiry. One Yul block accumulates a
   single flag (XOR-OR over the calldata fields) and branches once;
   the reason is classified lazily, only on the denial path. Reads
   the voucher straight from calldata (`calldataload`); no storage,
   no ecrecover. A request that fails here never pays for the quota
   checks. (See `GAS-REPORT.md` §10.)
6. **Per-sender cooldown** (contract default 60 s between sponsored txs,
   owner-settable; the demo deploy sets **5 s** so the proof run is short).
7. **Per-sender daily gas quota** (default 1,000,000 gas / 24 h — see
   `GAS-REPORT.md` §6; the demo deploy pins 200,000).
8. **Per-sender tx-count window** (default max 3 sponsored txs / 24 h;
   the demo deploy sets **10** so the 7-scenario run fits).
9. **Global sponsor budget** (default 10,000,000 gas total — see
   `GAS-REPORT.md` §6; the demo deploy pins 1,000,000).
10. **Voucher stage 2** (when `voucherRequired`, default ON) — signature
    well-formedness (v ∈ {27,28}, r/s non-zero, r < n, s ≤ n/2 low-s),
    then nonce replay check (bitmap SLOAD), then ecrecover signature
    verification. Nonce runs before ecrecover so a replayed voucher is
    denied without paying for the recovery. The voucher binds sender,
    target, selector, `maxGas`, `expiry` and a `nonce` (replay
    protection). Denials: invalid signature / field mismatch / gas over
    `maxGas` → `VOUCHER_INVALID`; past expiry → `VOUCHER_EXPIRED`;
    nonce already used → `VOUCHER_REPLAYED`. Malformed `payerData` is
    a denial, never a revert. Stage 2 runs AFTER the quota rules on
    purpose (cheapest first): a request that fails a quota rule never
    pays for ecrecover. When a request violates several rules at once,
    the reported reason is the first violated rule in this order;
    single-fault requests are unaffected. Note: the low-s rule rejects
    a valid high-s signature (ecrecover would accept it) — a
    deliberate behavior change from §8, kept because our signer only
    issues low-s and the nonce burns on approval anyway; see
    `GAS-REPORT.md` §10.6.
11. **Circuit breaker** — if spend inside the rolling window (default 1 h)
    would exceed the threshold (contract default 500,000 gas; the demo
    deploy sets **900,000** so the planned 390,000 spend never trips it),
    the request is denied with `CIRCUIT_BREAKER`, the contract auto-pauses,
    and `CircuitBreakerTripped` is emitted. The owner resumes with `unpause()`
    (which resets the breaker window). Threshold `0` disables the breaker —
    and a disabled breaker costs no SLOAD and no SSTORE in `willPay`.

Every decision emits `SponsorshipApproved` or `SponsorshipDenied` with a
reason code (0–12) — quota protection is provable from on-chain logs.
**Denied requests never consume quota** (per the Notion fee rules).
The contract defaults are production-shaped (see `GAS-REPORT.md` §6 for
the reasoning); the **demo deploy pins deliberately LOW caps**
(200k daily / 150k per-tx / 1M budget) so every boundary is easy to hit
without burning the challenge quota (whose size is still unknown).

### On-chain quota views (read-only)

- `remainingDailyQuota(sender)` — gas quota left this 24 h window.
- `remainingGlobalBudget()` — global budget left.
- `remainingTxCount(sender)` — sponsored txs left this window.
- `cooldownRemaining(sender)` — seconds until the sender may be sponsored again.
- `isAllowlisted(target, selector)` — allowlist check.
- `paused()` — pause status.
- `previewWillPay(ctx)` — read-only preflight: the exact reason code
  `willPay` would return, without changing state.
- `checkVoucher(ctx)` — voucher-only preflight (same voucher code path
  as `willPay`): the voucher-specific reason (OK / INVALID / EXPIRED /
  REPLAYED). A relayer calls it off-chain (free) to drop bad vouchers
  before submitting; `willPay` stays authoritative.

### EIP-712 voucher details (OUR design — placeholder)

- Domain: name `QuotaPolicy`, version `1`, chainId of the deployment chain,
  verifying contract = the deployed `QuotaPolicy` address.
  On Atlantic Testnet the chainId is **688689** — vouchers must be signed
  with that domain or verification fails.
- Type: `Voucher(address sender,address target,bytes4 selector,uint256 maxGas,uint256 expiry,uint256 nonce)`.
- Helpers on-chain: `domainSeparator()`, `voucherDigest(voucher)`,
  `decodeVoucher(payerData)`.
- The signing key is the owner's; the authorized signer is settable via
  `setVoucherSigner()`. If the real spec has no voucher support, the owner
  can set `voucherRequired = false` and the policy enforces quotas alone.

## Gas — what willPay costs (full report: `GAS-REPORT.md`)

willPay runs once per sponsored tx and the sponsor pays for it, so it is
optimized for execution gas: no reentrancy guard on willPay (it makes no
external calls — the guard stays on `withdraw`), inlined cooldown +
voucher decode (no external self-calls), cached EIP-712 domain separator
(immutable), per-sender usage / breaker / config packed into single slots
(config is ONE word, 232 bits, since §10), voucher nonces in a
256-per-slot bitmap, stage 1 as a single Yul block, and the optimizer on
(10000 runs).

| | Before (no optimizer) | After (§4) | Minimized (§8) | Split (§9) | Claude round (§10) |
|---|---|---|---|---|---|
| Warm approval (Foundry) | ~157,000 | **81,710** | **76,606** | **76,038** (−0.7%) | **74,882** (−1.5%) |
| First approval, cold init (Foundry) | 228,667 | **98,695** | **93,591** | **93,023** (−0.6%) | **91,867** (−1.2%) |
| Approve, voucher disabled (Foundry) | — | 60,933 | **54,402** | **54,559** (+0.3%) | **53,698** (−1.6%) |
| Approve, minimal mode (Foundry) | — | — | **48,352** | **48,509** (+0.3%) | **47,659** (−1.8%) |
| Deny VOUCHER_EXPIRED (Foundry) | — | 46,304 | 51,500 | **42,157** (−18.1%) | **41,784** (−0.9%) |
| Deny VOUCHER_INVALID, malformed (Foundry) | — | 40,964 | 46,534 | **38,106** (−18.1%) | **37,815** (−0.8%) |
| Deny VOUCHER_INVALID, bad sig (Foundry) | — | 52,905 | 60,049 | **59,464** (−1.0%) | **56,327** (−5.3%) |
| Deny VOUCHER_REPLAYED (Foundry) | — | — | 49,228 | **48,362** (−1.8%) | **45,173** (−6.6%) |
| Deny PER_TX_GAS_CAP_EXCEEDED (Foundry) | — | 55,077 | 43,004 | **44,587** (+3.7%) | **40,686** (−8.8%; −5.4% vs §8) |
| Deny COOLDOWN_ACTIVE (Foundry) | — | 60,004 | 48,257 | **49,840** (+3.3%) | **44,970** (−9.8%; −6.8% vs §8) |
| Deny DAILY_GAS_QUOTA_EXCEEDED (Foundry) | — | 60,670 | 48,406 | **49,989** (+3.3%) | **45,022** (−9.9%; −7.0% vs §8) |
| Deny GLOBAL_BUDGET_EXHAUSTED (Foundry) | — | 63,232 | 48,861 | **50,444** (+3.3%) | **47,375** (−6.1%; −3.0% vs §8) |
| willPay median, forge gas-report | 107,161 (166 calls) | **75,075** | **64,161** | — | **~38–47k** (varies run to run — fuzz calls random) |
| willPay max, forge gas-report | 258,407 | **126,686** | **104,407** | — | **102,571** (stable across runs) |
| Live steady-state approval (Anvil, exec) | — | **~76,169** | **~70,738** | **44,253** | **43,097** (warm; 77,182 first/cold) |
| Live first approval tx (Anvil) | — | **127,130** | **104,724** | **104,122** (tx gas; exec 78,318) | **102,950** (tx gas; exec 77,182) |
| Live bad-sig denial (Anvil, exec) | — | — | — | **27,543** (cold) / 27,681 (warm) | **24,564** |

The §9 two-stage voucher split (7 Dec 2026) fixed the §8.4
regression: the voucher check is now split into stage 1 (cheap
calldata checks — shape, field binding, expiry — before the quota
checks) and stage 2 (sig well-formedness, nonce + ecrecover — after
the quota checks). Expired and malformed denials fell −18% each;
approvals got slightly cheaper; quota denials rose +3.2–3.7% (the
price of stage 1 — see `GAS-REPORT.md` §9.3 for the bisection and
why it is accepted). A voucher-first order (ecrecover before quota)
and a stage-1 nonce were both measured and rejected (§9.4).
**Foundry numbers run ~1.2–2.2× the live cost** (bad-sig 59,464
Foundry vs 27,543 live) — test-env inflation, proven by the live
Anvil measurement + opcode decomposition in `GAS-REPORT.md` §9.5;
quote the live numbers, use Foundry only for before/after.

The §10 Claude review round (7 Dec 2026) recovered the quota
denials: the per-tx cap now runs before stage 1, stage 1 is a
single Yul block (XOR-OR flag, one branch, lazy classification),
sig well-formedness moved to stage 2, and the config is packed
into ONE word (232 bits, incl. `voucherRequired` at bit 232). All
hard constraints now pass — quota denials are BELOW their §8
values (cap −5.4%, cooldown −6.8%, daily −7.0%, tx-count −7.2%,
budget −3.0%) while the §9 voucher wins are kept (expired −18.9%
vs §8, malformed −18.7%, bad-sig −6.2%). The first §10 cut broke
three bounds because `voucherRequired` sat in a separate slot
(+2,100 cold SLOAD on every voucher path); the fix moved it into
the config word — see `GAS-REPORT.md` §10.3. The digest path was
also investigated (§10.4): no avoidable cost — the domain
separator is immutable since §8, and an assembly digest would save
at most ~100–200 gas for a mismatch risk, so it was not done. The
live bad-sig vs replayed gap is 6,609, fully decomposed. One
disclosed change: setter maxima narrowed from 2^128−1 to 2^32−1
for cap/quota/cooldown/tx-count (§10.7); getters keep their ABI.

The §8 minimization round (7 Dec 2026) pushed willPay further:
cheapest-first check order (quota rules before the voucher),
config packed into fewer slots, a disabled breaker that costs no
SLOAD and no SSTORE, the usage slot loaded once, the voucher nonce
(not the whole struct) carried in the decision, the voucher header
read from calldata, and optimizer runs 1000 → 10000. The §9
two-stage split then fixed the one honest regression from §8
(voucher denials cost ~12–14% MORE, because they now pay for the
quota checks that run first) — see `GAS-REPORT.md` §8.4 and §9.
The §10 round packed the config into a single word and moved the
cap before stage 1 — see `GAS-REPORT.md` §10. No `minimalMode`
flag was added: the three existing toggles
(`voucherRequired = false` + `cooldownSeconds = 0` +
`breakerThreshold = 0`) already compose it, and a flag would save
~0.

**Cap reasoning (short version; full version in `GAS-REPORT.md` §6).**
The per-tx cap must comfortably exceed willPay's own cost (~75k
Foundry warm / ~103k live first tx) + a typical target call
(~21–67k): the old 150k cap left almost no room on a first approval
(103k + 21k ≈ 124k, and 127k + 21k ≈ 148k before §10), so it is now
**300,000**.
The daily quota must allow several txs/day/sender: 200k allowed ~2,
so it is now **1,000,000** (~13 steady-state approvals). The global
budget is a backstop that must not bind before the per-sender quotas:
1M bound after ~13 approvals total, so it is now **10,000,000**.
The demo deploy still pins the LOW caps (200k / 150k / 1M) so the
7-scenario proof run (390,000 total) stays frugal — that is deliberate,
not an oversight. `test/GasProfile.t.sol` (20 tests) asserts regression
bounds ~25% above the optimized values (tightened §10 to measured ×
1.25); `test/Round10.t.sol` (10 tests) covers the §10 check order,
the Yul stage 1, the low-s behavior change, and the config packing.

**Method honesty.** Foundry profile numbers are warm-state (setUp warms
the slots) and run high in the test env — use them only for before/after
comparison. The Anvil fork-test numbers are the live ground truth (real
separate txs, cold EIP-2929 access, real calldata) and reconcile exactly
with EVM gas accounting (S2 − S7 = 50,961 ≈ 3 × (22,100 − 5,100) =
51,000 for the three cold-init SSTOREs). See `GAS-REPORT.md` §1.

## Invariant / fuzz tests (`test/Invariants.t.sol`)

A handler fuzzes sequences of `willPay` calls (random senders, targets,
selectors, gas amounts, voucher on/off, time warps) and asserts the
accounting holds. Config: **256 runs × depth 64** (16,384 handler calls),
`fail_on_revert = true` (see `foundry.toml` `[invariant]`).

Proved: **(a)** total approved gas never exceeds the global budget;
**(b)** per-sender daily usage never exceeds the daily quota;
**(c)** approved txs never exceed the per-tx cap; **(d)** denied requests
never change usage/budget state — checked per call in the handler
(usage + `globalGasUsed` + the voucher-nonce bit are snapshotted before
the call and asserted unchanged on denial; voucher nonces burn on
approval only); **(e)** sum of per-sender usage equals `globalGasUsed`;
**(f)** cooldown respected — checked per approval in the handler (no two
approvals for the same sender within the cooldown).

Scope notes: the handler caps total time warp at 12h so no 24h daily
window ever resets mid-run (that is what makes (e) meaningful —
`globalGasUsed` is cumulative while per-sender usage is per-window; the
daily reset itself is unit-tested). The circuit breaker is disabled
(threshold 0) so it never pauses mid-run and starves approval coverage;
the breaker is unit-tested separately. The fuzzer is restricted via
`targetSelector` to the handler's three state-changing functions.
Verified 7 Dec 2026: all 4 invariants pass; a direct coverage drive
(40 calls) produced 21 approvals, ghost total 617,021 = on-chain
`globalGasUsed`, so the invariants are meaningfully exercised, not
trivially satisfied.

## Threat model (`THREAT-MODEL.md`)

What the policy defends against: quota drain by one sender, griefing via
revert spam, voucher replay, sponsor insolvency / budget exhaustion,
allowlist bypass, and the (limited) front-running surface — with the
front-running note that quotas are per-sender and vouchers are bound to
one sender, so the only race is first-come-first-served for the last
budget, where the loser pays nothing. What it does NOT defend against:
a quantum / ECDSA break (whole-chain issue, not fixable by one policy
contract), protocol-level issues (the 0x53 transport and PaymentContext
layout belong to Pharos), a compromised owner key (the owner is trusted;
no timelock/multisig by design for this testnet challenge), and owner
DoS via pause. No oracles are used, so there is no oracle risk. No
independent audit — do not fund it with mainnet value.

## Strengthened proof scenarios

Principle: every boundary is tested **two-sided** (just below passes, just
above fails) + **balance snapshots before/after** + **reason code asserted**.
The Foundry suite (`test/StrengthenedScenarios.t.sol`, 8 tests) is the
concurrency/edge-case proof; the CLI harness (`script/run-scenarios.mjs`)
is the same 7 scenarios designed for the live Atlantic run, with
machine-readable evidence per scenario. Run order is success-first,
boundaries-after, with a reserve (see Quota budget).

| # | Scenario | Expected (strengthened) | Actual evidence — where to find it |
|---|---|---|---|
| S1 | Control tx (B, self-paid) | Same `submit(5)` via B self-paid vs via A sponsored gives the same result, different payer; B's balance decreases by exactly `gasUsed × gasPrice`; control consumes **no** sponsorship quota. | `reports/report-fork-test.json` → scenarios[0]: PASS, tx hash, `balancesBefore/After` delta == gas cost, usage(B) unchanged. |
| S2 | Gasless within quota (A) | Sender A balance **unchanged** (0 gas paid); `SponsorshipApproved` emitted with `amount == 50,000 × 1 gwei`; usage(A) == 50,000; `remainingDailyQuota(A)` == 150,000. | scenarios[1]: PASS, event amount asserted, A balance delta 0. |
| S3 | Over daily quota (A) | Bracket: 79,999 + 1 drains A to **exactly 0** (after 60,000 used in S2+S5+S7); next 1-gas tx denied with `DAILY_GAS_QUOTA_EXCEEDED`, usage stays 200,000; the **same** 1-gas call from fresh sender B **succeeds** (proves the denial was quota, not a broken contract). | scenarios[5]: PASS, denial event + reason code, usage(A) == 200,000, usage(B) == 180,000. |
| S4 | Over per-tx cap (B) | Bracket with cap lowered to 60,000: 59,999 approved, 60,000 approved, 60,001 denied with `PER_TX_GAS_CAP_EXCEEDED`; usage(B) == 119,999 (denial consumed nothing); cap restored to 150,000 afterwards. | scenarios[2]: PASS, both sides of the bracket + reason code. |
| S5 | Allowlist, two directions (A) | Same target + **different selector** denied; same selector + **different target** denied (both `TARGET_NOT_ALLOWLISTED`); owner adds the other target → the same tx **succeeds**; only the approved 10,000 consumed quota. | scenarios[3]: PASS, both denial directions + admin-add success. |
| S6 | App-level revert (B) | `willPay` approves 10,000 for `submit(0)`; the app call reverts (status 0, no state change); quota is **still consumed** (usage(B) 180,000 → 190,000) and B pays the revert tx gas. Paired with S3 (denial consumes 0) this is the **two-sided proof of the Notion fee rule**: approval-then-revert consumes, denial consumes nothing. | scenarios[6]: PASS, revert receipt status 0, usage(B) == 190,000, B paid exactly the revert cost. |
| S7 | Micro-pool (A+B live; 8 senders Foundry) | Live: A+B alternate 20,000 × 3 rounds = 120,000; per-sender usage sums **exactly** to the global delta (no double-counting); spend never exceeds the pool; A+B balances unchanged. Foundry: 8 senders × 4 rounds × 50,000 = 1,600,000 requested vs a 500,000 pool → exactly 10 approvals / 500,000 spend; plus a heterogeneous variant (30k/40k/50k/60k/70k, pool 400,000 → 9 approvals / exactly 400,000). Totals asserted, **not** timing/order. | scenarios[4]: PASS (live design), all 6 tx hashes in `notes`; Foundry: `test_S7_MicroPoolEnlarged` + `test_S7_MicroPoolHeterogeneous` PASS. |

Scenarios 3–7 are the boundary evidence (the challenge requires at least 2;
this skeleton proves 5, two-sided).

## Quota budget (Part B defect #1 — the account quota is FIXED, no top-ups)

The full strengthened live run under the low default caps consumes
**390,000 gas units** of sponsored gas (gasLimit sums; denials consume 0):

| Scenario | Sponsored gas |
|---|---|
| S1 control (B, self-paid) | 0 |
| S2 gasless within quota (A) | 50,000 |
| S4 per-tx cap bracket (B) | 119,999 (59,999 + 60,000; denied 60,001 = 0) |
| S5 allowlist (A) | 10,000 (denials = 0) |
| S7 micro-pool (A+B, 6 × 20,000) | 120,000 |
| S3 daily drain (A) | 80,001 (79,999 + 1, then fresh-sender B: 1) |
| S6 app revert (B) | 10,000 |
| **TOTAL planned** | **390,000** |
| Policy global budget | 1,000,000 → **reserve left: 610,000** |
| Per sender: A | 200,000 (exactly the daily quota) |
| Per sender: B | 190,000 |
| Breaker threshold (demo) | 900,000 — planned spend stays below it |

The harness prints this estimate **before any live run** and **refuses**
(exit 2) if the plan would eat into the reserve (`RESERVE_GAS`, default
100,000): planned ≤ policy budget − reserve, and if `ACCOUNT_QUOTA_GAS` is
set, worst sender ≤ account quota − reserve. Live runs with an unknown
account quota need `--allow-unknown-quota`. Bracketing uses minimal deltas
(±1 gas) so the proof costs almost nothing extra. Run order is
success-first, boundaries-after, reserve protected. Admin/config txs are
paid by the operator from its own balance, not from sponsorship quota.

## Defect mitigations (Part B — implemented, not just documented)

1. **Quota burn (fixed, no top-ups)** — caps kept LOW; quota-budget plan +
   estimate gate + reserve (see above); minimal bracketing deltas (±1).
2. **Longer run time** — single-command CLI (`bash script/harness-fork-test.sh`
   for the fork, `node script/run-scenarios.mjs --live` for Atlantic), clear
   progress output per scenario, batch setup where possible (deploy script
   does policy + targets + config in one run).
3. **Harness complexity / bugs** — the harness is tested end-to-end against
   a local Anvil fork **before any live run** (`harness-fork-test.sh`
   asserts 7/7 + totals); every scenario self-checks expected vs actual
   (reason codes, usage deltas, balances, events) and fails loudly
   (exit 1, run continues to collect all evidence). Three real harness bugs
   were found and fixed during fork-testing (all harness bugs, not contract
   bugs): (a) **nonce re-use** — right after `tx.wait()`, Anvil's
   `getTransactionCount("pending")` can still return the PRE-tx nonce, so
   ethers re-used the nonce and the next tx failed "nonce too low"; the
   harness now tracks operator/sender nonces locally; (b) **stale balance
   reads** — balances are read at explicit block numbers (scenario start
   block / receipt block), never "latest"; (c) **chain-time cooldown** —
   the cooldown is measured in block timestamps, and on Anvil (demand
   mining) wall time does not advance chain time, so preflights still saw
   `COOLDOWN_ACTIVE` after a 6 s wall sleep; the harness now waits on the
   contract's own `cooldownRemaining()` and pushes chain time forward with
   `evm_increaseTime` + `evm_mine` in anvil mode (live chains advance on
   their own, so it just polls). Also fixed: event args are built from
   `fragment.inputs` (ethers' `Result` drops named keys via
   `Object.entries`), and `tx.wait()` throwing on a status-0 receipt is
   caught for the expected S6 app revert (the receipt is taken off the
   error). Anvil test keys in the scripts were copied from the Anvil banner
   (verified with `cast wallet address`), never typed from memory.
4. **Reviewer clarity** — this README's strengthened-scenario table +
   one-command reproduction + JSON report schema below; every scenario in
   the JSON report carries expected vs actual, tx hash, reason code and
   balances before/after.
5. **Micro-pool live flakiness** — live run is 3–4 senders, one run; the
   local Foundry test (8 senders, 1,600,000 requested vs a 500,000 pool)
   is the concurrency proof and the live run confirms accounting; the
   harness asserts **totals** (spend, per-sender sums), not timing/order.

## Run the tests

```bash
export PATH="$PATH:$HOME/.foundry/bin"
forge test
```

Expected: **55 tests pass, 0 fail, 0 skipped** (27 unit + 8 strengthened
+ 19 gas-profile + 1 invariant suite with 4 invariant checks).
Verified 7 Dec 2026: `55 tests passed, 0 failed, 0 skipped`.

## One-command reproduction (harness vs local Anvil fork)

```bash
bash script/harness-fork-test.sh
```

This starts Anvil (chain 31337), deploys QuotaPolicy + DemoTarget ×2 via
`script/Deploy.s.sol`, runs the full 7-scenario harness
(`script/run-scenarios.mjs --anvil`), and asserts: **7/7 scenarios pass**,
total sponsored gasLimit **390,000**, usage A **200,000**, usage B
**190,000**. Exit 0 = all assertions held. Verified 7 Dec 2026:
`7/7 scenarios passed, 0 failed`, 67 individual checks, exit 0.
The report is written to `reports/report-fork-test.json` (overwrites the
previous run).

Other harness modes:

```bash
node script/run-scenarios.mjs --estimate            # quota budget only, no chain (exit 2 = REFUSED)
node script/run-scenarios.mjs --anvil               # full run vs local Anvil fork
node script/run-scenarios.mjs --live                # full run vs Atlantic (needs spec + pack)
node script/run-scenarios.mjs --live --transport direct   # "live policy check" (see below)
```

### Transports

- **direct** — the operator submits `policy.willPay(ctx)` as a normal tx.
  The SENDERS' balances stay untouched (the operator pays the transport
  gas, recorded as such), which matches the 0x53 semantics for the sender.
  Used by `--anvil`. NOTE: a direct `willPay` call is **NOT** a gasless tx
  — it proves the POLICY logic on a live chain, not the sponsored flow.
  It is labelled as such in the report.
- **sponsored-0x53** — the real gasless flow (type 0x53 tx). **NOT
  IMPLEMENTED**: it needs the real PaymentContext tx-format spec, which is
  blocked on the missing Quickstart repo (404) and Notion Section 6. This
  transport throws a clear error until the spec arrives. The scenario
  logic, assertions and reporting are transport-independent, so the swap is
  one function (`submitSponsored`) when the spec lands.

## JSON report schema

One report per run: `reports/report-<timestamp>.json` (the fork test writes
`reports/report-fork-test.json`). Top level:

```json
{
  "challenge": "Pharos Build Gasless — Track 1",
  "mode": "anvil | live",
  "transport": "direct | sponsored-0x53",
  "transportNote": "what this transport actually proves",
  "chainId": 31337,
  "rpc": "http://127.0.0.1:8545",
  "policy": "0x…", "target": "0x…", "target2": "0x…",
  "operator": "0x…", "senderA": "0x…", "senderB": "0x…",
  "startedAt": "2026-12-07T07:00:33.158Z",
  "estimate": { "planned": "390000", "reserve": "610000", "perSender": {"A": "200000", "B": "190000"} },
  "scenarios": [ { "id": "S1", "name": "…", "expected": "…", "actual": "…",
                   "pass": true, "txHash": "0x…", "reasonCode": null,
                   "gasUsed": "127130",
                   "balancesBefore": {"0x…": "10000000000000000000"},
                   "balancesAfter": {"0x…": "…"}, "notes": ["…"] } ],
  "summary": { "passed": 7, "failed": 0, "totalSponsoredGasLimit": "390000",
               "usageA": "200000", "usageB": "190000",
               "reserveRemainingVsPolicyBudget": "610000",
               "finishedAt": "2026-12-07T07:00:57.058Z" }
}
```

Balances are wei strings; gas figures are gas-unit strings. `reasonCode`
is the numeric reason (0–12) when a scenario's point is a denial, else
null. `gasUsed` is the sum of the scenario's willPay tx receipts (real
live-chain cost per willPay call; S1 reports `controlTxGasUsed` instead,
S6 also reports `revertTxGasUsed`). S7 carries all 6 tx hashes in `notes`
(`txHash` holds the first).

## What to swap when the real spec arrives

1. **`contracts/interfaces/ISponsor.sol`** — replace the placeholder
   `PaymentContext` fields (names, types, order) and the `willPay` signature
   with the real ones. This is the ONLY file that must change for the
   interface; `QuotaPolicy` reads fields by name.
2. **`payerData` voucher layout** — if the real spec defines its own voucher
   format (or none), replace `Voucher` + `decodeVoucher` + `_verifyVoucher`
   accordingly, or set `voucherRequired = false`.
3. **EIP-712 domain** — if the real sponsor flow uses a different domain
   (name/version/verifying contract), update `EIP712_NAME` / `EIP712_VERSION`
   and re-sign vouchers.
4. **`amount` semantics** — the skeleton returns `gasLimit * maxFeePerGas`
   (max sponsorship value in wei). Confirm against the real spec.
5. **View vs state-changing `willPay`** — the skeleton's `willPay` records
   usage and emits events (non-view). If the real protocol calls `willPay`
   via STATICCALL, state writes won't persist: move quota accounting to a
   separate hook called during sponsored execution.
6. **Re-run `forge test`** after every swap; then deploy to Atlantic and run
   the 7 proof scenarios with the CLI harness (`--live`, transport
   `sponsored-0x53` once the spec lands).

## Known limitations (honest notes for reviewers)

- **`block.timestamp` lints:** all time-based rules (24 h quota window, 60 s
  cooldown, 1 h breaker window, voucher expiry) use `block.timestamp`.
  Validator drift of a few seconds is irrelevant at these timescales.
- **ECDSA malleability:** `ecrecover` accepts malleable signatures. That is
  not a practical issue here: a malleated signature still recovers to the
  same authorized signer, and the voucher's nonce is burned on approval, so
  a malleated copy cannot be replayed for a second sponsorship.
- **Anvil-only test keys:** the harness's default keys in `--anvil` mode are
  the well-known Anvil test accounts (copied from the Anvil banner). They
  are never used for `--live`; live runs require env keys only.

## Deployment status: NOT DONE

- No contract is deployed. No address pack A/B/C has arrived yet (registered
  7 Dec 2026; waiting for Pharos to send it — email / Discord / Telegram).
- The Quickstart repo is still 404 and Notion Section 6 is still missing,
  so the real `willPay` interface + 0x53 tx format are still unverified.
- No wallet or private key is used anywhere in this skeleton (live runs
  take keys from env only). Do not put keys or `.env` files in this repo.
- The GitHub repo is created by the user from his phone; this folder is
  pushed to it when ready.
