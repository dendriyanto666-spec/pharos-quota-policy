To: code@pharos.xyz
Subject: Re: Track 1 funding: Slamet Kopling

Hi Code,

Thank you for the review. All three critical issues are fixed, tested, and deployed on Atlantic testnet.

Deployed QuotaPolicy: 0xbF09F90517dF29B8e65deC23FB84C0701639C8FF
Deploy tx: 0x91f328a8558ea389587cbf9b680f4c0dd9b9d96e0d50ece86163306eb90f2fdf
Explorer: https://atlantic.pharosscan.xyz/address/0xbF09F90517dF29B8e65deC23FB84C0701639C8FF
DemoTarget: 0x3BDc611Db58bdA7Bb875cb2daBA9fF988dB65aC4

What changed, per issue:

1. Sender binding. willPay now declines unless ctx.sender == msg.sender (new reason code REASON_SENDER_MISMATCH = 14), so a direct caller can describe only itself and cannot drain another user's quota or trip their breaker bucket. previewWillPay still evaluates the context as if ctx.sender sent it, like ChallengeSponsor.checkPayment.

2. SponsorRegistry wiring. The registry is an immutable constructor argument (0x6971878D08a820dCd2ac83a879752788aDE4F6C5). Owner-only vault functions mirror ChallengeSponsor: setVaultMaxGasPrice, fundAndLock (lockFor), requestVaultExit (withdraw of the full locked balance), and claimVaultExit (claim plus sweep to owner), with lockedBalance and vaultStatus views. The deployed contract already has its cap set to 2 gwei (setVaultMaxGasPrice tx 0x3593c2c5b26b6fd4653952b472117e17ac2586153e5e12ea2602dc65d55cbd3f, vaultStatus reads locked 0, cap 2000000000, no pending exit). withdraw(amount) now only moves the contract's own balance; registry funds exit through request and claim.

3. Determinism and hot slots. willPay reads no block timestamp, block number, or block hash, and makes no external calls. Every time-shaped rule is now an owner-bumped epoch rule: per-sender quota and tx count, cooldown, the active window, voucher expiry, and the breaker window are all measured in epochs, and the owner calls bumpEpoch() once per day. The global budget and breaker threshold are bucketed across 16 accounting buckets (uint160(sender) % 16, one packed slot per bucket), so an approval writes only the sender's usage slot, its voucher-nonce bitmap slot, and its bucket slot. Nothing shared by every sender is written, so sponsored transactions no longer serialise on this payer. The breaker no longer auto-pauses, since denial writes roll back under the native frame; an exhausted bucket simply declines until its epoch window rolls over. Two honest trade-offs: sub-epoch pacing such as a 60-second cooldown is not deterministic, so the cooldown is epoch-granular and disabled by default, and a single bucket can exhaust while others still have room, which is the accepted cost of removing the shared slot. Totals still bound aggregate spend, and the defaults are pre-scaled by 16 so per-bucket limits match the original design.

Verification: 77 Foundry tests pass, 0 failures, including new tests for sender-mismatch denial, attacker-cannot-drain-victim, registry cap/lock/exit/claim against a mock registry, determinism across warped time and rolled blocks, and bucket isolation. The local Anvil harness also passes 7/7 scenarios. On-chain I verified the deployed state directly: owner, registry, epoch 1, demo config (daily quota 200000, per-tx cap 150000, budget 16000000 total, breaker 14400000 total, max 10 tx per epoch), allowlist, and the 2 gwei vault cap.

Funding: the locked balance is still 0 because our pack wallets hold about 0.02 PROS each, far below the roughly 45 PROS water level at a 2 gwei cap. Deployment and configuration cost about 0.0053 PROS from Account A. Please fund the lock for 0xbF09F90517dF29B8e65deC23FB84C0701639C8FF, or tell me where the funding should be sent so I can call fundAndLock. Once the locked balance is above the water level, the policy can sponsor immediately.

The updated source and tests are in the repository (contracts/QuotaPolicy.sol, test/CodeReviewFixes.t.sol). Happy to walk through any of the changes.

Best,
Slamet Kopling (GitHub: SlametKoplingg, Discord: oxenryo, Telegram: @Enryo999)
