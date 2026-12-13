# Pharos submission form answers (ready to paste, user approved submit 13 Dec 2026 08:05 WIB)

Form: https://forms.gle/MZh3wVj4VYKg8qb36
Deadline: 19 Dec 2026 23:59 UTC+8 (22:59 WIB)

- Email: dendriyanto666@gmail.com
- Name/Team: Slamet Kopling
- Discord: oxenryo
- Telegram: @Enryo999
- Assigned Account B Public Address: 0x7ccB6910B0F5b6f6a7F0b069BF1BAb78E4bB2a70
- Track: Custom willPay Policy Contract
- Public GitHub Repo URL & Commit Hash: https://github.com/SlametKoplingg/pharos-quota-policy commit d1cd987ddff4f528875355686ecf28a5050e56b0
- What Did You Build: QuotaPolicy is a reusable sponsor policy contract for Pharos Atlantic that enforces layered quota protection in willPay: sender binding, per-sender per-epoch quotas, per-transaction gas caps, allowlist, bucketed global budget, cooldowns, EIP-712 vouchers, and a circuit breaker, with every decision logged on-chain with a reason code. It is verified by 77 Foundry tests, deployed at 0xbF09F90517dF29B8e65deC23FB84C0701639C8FF with a 2 gwei registry cap and 45 PROS locked, and its boundary rules are proven on-chain against ChallengeSponsor.
- On-Chain Proof: Account B control (gasless, sponsor paid, sender paid 0): https://atlantic.pharosscan.xyz/tx/0x22f9533d091adf38c41d6dfc22a6ee739de40f16660753d7af7d9c54324b0b26 Boundary 1 C spoof declined, sender paid own gas: https://atlantic.pharosscan.xyz/tx/0x72413729c24849c75282fe739888757d3b9226a21d8d5fac0dd9900ab1137c7f Boundary 1 A value tamper declined: https://atlantic.pharosscan.xyz/tx/0x48ce89777944af771abf194af727f7cd98bfa2ddee04c24793671671670b8475 Boundary 2 approved-then-reverts still spends quota: https://atlantic.pharosscan.xyz/tx/0x1f4d43adb7c5f867b92f945e25fc049959e0b5b700fe331a2e367c21a6afdab7 QuotaPolicy deploy: https://atlantic.pharosscan.xyz/tx/0x91f328a8558ea389587cbf9b680f4c0dd9b9d96e0d50ece86163306eb90f2fdf 45 PROS lock for QuotaPolicy 0xbF09F90517dF29B8e65deC23FB84C0701639C8FF: https://atlantic.pharosscan.xyz/tx/0x166aaddb5782010b4252c1258dbc0bda88731c8c13bda2c99c3c2470f459c614
- Confirmation repo free of private keys/.env: yes (secret scan passed, see SUBMISSION_PROOF.md)
- Confirmation Pharos may merge code into PharosNetwork/examples with credit: yes

Note: repo README funding note still says locked balance 0 / funding requested (written 11 Dec before Code locked 45 PROS on 12 Dec 23:01 WIB). Ideally update that paragraph via GitHub web UI before submitting, then use the new commit hash in the form. If not updated, the On-Chain Proof field above already states the 45 PROS lock with tx link.
