# Warmup Step 1 — Status 9 Des 2026 ~19:50 WIB (aktivasi + warmup SELESAI, 1 penyimpangan di warmup-2)

## Wallet warmup (BARU, khusus warmup — bukan pack A/B/C, bukan wallet agen)
- Alamat: 0x1e7c9953a2e21d8c8f9abCCd461E82Ce66d8726E
- Saldo: **0.009979 PHRS** (awal 0.01, aktivasi makan 0.000021), nonce **3**, **TERAKTIVASI**.
- Private key: HANYA di `starter-kit/.env` (mode 600, gitignored). TIDAK PERNAH
  ditampilkan/dicatat di mana pun. Pack A/B/C TIDAK disalin ke `.env` ini.

## SELESAI 9 Des 2026 ~19:50 WIB — aktivasi + warmup broadcast

- **Aktivasi** (`./lab activate --account warmup --broadcast`): `ACTIVATED_OK`.
  - Tx: `0x3d368fc41ec5d8871fcd0368b1d9e4fa10f3911431e6abe6b009278acfcacd4d`
  - Explorer: https://atlantic.pharosscan.xyz/tx/0x3d368fc41ec5d8871fcd0368b1d9e4fa10f3911431e6abe6b009278acfcacd4d
  - Receipt (RPC): blok 34252373, status 0x1, gasUsed 21000, type 0x2.
  - Saldo sesudah: 0.009979 PHRS, nonce 1.
  - Laporan: `starter-kit/reports/2026-12-09T12-49-51-332Z-activate.json`
- **Warmup-1, valid sponsored tx** (`./lab warmup --account warmup --broadcast`):
  - Tx: `0x45a72a745a5a3c2b06afc7c15cd150ba160192dc29770386403afbaa4343363f`
  - Explorer: https://atlantic.pharosscan.xyz/tx/0x45a72a745a5a3c2b06afc7c15cd150ba160192dc29770386403afbaa4343363f
  - Receipt (RPC): blok 34252395, status 0x1, gasUsed 60527, type 0x53.
  - Klasifikasi: `SPONSORED_EXECUTION_SUCCESS`, sponsorApproved true,
    fee ditanggung FaucetSponsor `0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356`,
    sender delta 0 PHRS. Target: `FaucetSponsor.currentPeriod()` (view).
- **Warmup-2, penolakan over-quota — TIDAK TERKONFIRMASI (penyimpangan, lihat bawah)**:
  - Tx: `0x5fc7e39c4e39f31c1e0172efb7f3f6bd97cc43e9cdd56027fb64a6f3641b3eeb`
  - Explorer: https://atlantic.pharosscan.xyz/tx/0x5fc7e39c4e39f31c1e0172efb7f3f6bd97cc43e9cdd56027fb64a6f3641b3eeb
  - Receipt (RPC): blok 34252409, status 0x1, gasUsed 43792, type 0x53.
  - Klasifikasi: `SPONSORED_EXECUTION_SUCCESS`, sponsorApproved **true** —
    sponsor justru MENYETUJUI tx ini, bukan menolak. Saldo sender tetap
    0.009979 PHRS (delta 0). Lab keluar exit code 1 dengan catatan
    "Sponsor decline unconfirmed."
  - Laporan: `starter-kit/reports/2026-12-09T12-50-21-279Z-warmup.json`
- **Sisa kuota faucet** (periode 20796): 0.00840668 PHRS dari 0.01 awal.
- **Verifikasi explorer:** halaman tx di atlantic.pharosscan.xyz TIDAK bisa
  dibaca lewat text-fetch (HTTP 403, proteksi bot) — BUKAN bukti tx tidak ada.
  Semua receipt terverifikasi langsung via RPC Atlantic (sumber otoritatif);
  URL explorer tercatat di atas untuk dicek manual lewat browser.

### Akar penyimpangan warmup-2 (diselidiki, bukan ditebak)
- Lab menyusun warmup-2 dengan gasLimit = 0.015 PHRS / harga gas live —
  asumsi harga gas ~10 gwei sehingga upfront 0.015 PHRS > sisa kuota 0.01
  dan sponsor menolak. Nyatanya harga gas efektif saat broadcast **1 gwei**,
  jadi gasLimit yang terkirim cuma 1.500.000 dan upfront reserve sebenarnya
  0.0015 PHRS — jauh di bawah sisa kuota 0.00990668 — sponsor menyetujui.
- Ini cacat sizing lab (asumsi harga gas), BUKAN cacat protokol: sponsor
  bekerja benar (menyetujui tx yang memang masih dalam kuota).
- **Tidak diulang** (perintah: ikuti prosedur yang disiapkan, jangan karang
  prosedur baru). Opsi lanjutan untuk parent: ulangi penolakan dengan
  gasLimit yang dihitung dari harga gas live 1 gwei (butuh >8.406.680 gas
  supaya upfront > sisa kuota 0.00840668), atau biarkan — bukti penolakan
  yang sesungguhnya akan didemokan di Step 2 dengan QuotaPolicy sendiri.

## BLOCKER LAMA (selesai): faucet sudah masuk 0.01 PHRS
- Klaim faucet via Pharos Port https://port.pharos.xyz/faucet oleh user dari HP.
  Saldo terverifikasi on-chain sebelum aktivasi: 0.01 PHRS, nonce 0.

## JANGAN
- Jangan pakai dana pack A/B/C untuk warmup (B harus tetap bersih untuk
  control tx; Step 2 dilarang sebelum email sponsorship-ready).
- Jangan commit `.env` (sudah di .gitignore starter-kit).
