# Riset: Pharos "Build Gasless" Developer Challenge

Tanggal riset: 7 Des 2026. Sumber: postingan X @pharos_network (screenshot user),
form registrasi + form submission (dibaca langsung), docs.pharos.xyz,
pencarian web (harga PROS, berita Pharos).

## Challenge-nya

- **Nama:** Build Gasless on Pharos — Sponsored Transaction Challenge (Dev Campaign, 10 hari).
- **Tugas:** bikin sponsorship tool/app yang reusable di **Atlantic Testnet** dan
  buktikan **quota protection**-nya on-chain. Activate sekali, habis itu jalan gasless.
- **Hadiah: TERVERIFIKASI (Notion resmi, dibaca penuh 7 Des): 1.500 PROS TOTAL
  untuk top 5, pembagian PASTI: Juara 1 = 500 PROS, Juara 2 = 400, Juara 3 = 300,
  Juara 4 = 200, Juara 5 = 100.** Nilai (PROS ≈ $0,58, 7 Des): Juara 1 ≈ $290,
  Juara 2 ≈ $232, Juara 3 ≈ $174, Juara 4 ≈ $116, Juara 5 ≈ $58.
- **⚠️ PAYOUT BELUM JELAS — PERTANYAAN TERBUKA PALING PENTING:** Hadiah
  dinyatakan cuma sebagai "1.500 PROS" — TIDAK ADA pernyataan resmi yang
  menyebut mainnet atau testnet (dicek di Notion, pengumuman Discord, form
  submission 7 Des). Konteks condong ke mainnet: PROS adalah token beredar
  yang punya harga pasar (~$0,57; sidebar Discord $0,5734; 7 jt PROS di-stake
  = >5% circulating), sementara gas token testnet adalah PHRS (beda token).
  Tapi ini BUKAN konfirmasi — HARUS ditanyakan langsung ke Prosperity
  (Discord/Telegram) SEBELUM kerja berat. Form submission TIDAK meminta alamat
  wallet payout (dikumpulkan belakangan, caranya belum dijelaskan). Tidak ada
  KYC yang disebut. (KOREKSI 7 Des ~11:54 WIB: kutipan "paid in PROS on Pharos
  Testnet" dari bacaan Notion pertama TIDAK ditemukan lagi di bacaan kedua —
  anggap TIDAK TERVERIFIKASI, jangan dipakai.)
- **Peserta:** solo builders & tim boleh. **Satu submission per peserta
  (TERVERIFIKASI Notion): "Each participant may submit one submission."**
  "Transaction farming, creating extra wallets or submitting an unchanged starter
  example earns no credit." — Jadi ide submit 3x / 3 device SUDAH GUGUR, dilarang.
- **Deadline: TERVERIFIKASI (Notion resmi + pengumuman Discord 7 Des):
  campaign 07/12/26 s/d 17/12/26 (tutup 17 Des 2026).** Timeline di Notion
  berbasis hari, BUKAN tanggal: Days 1–2 launch & warmup; Days 3–7 build &
  test + rolling FAQ; Days 8–9 submission cutoff + independent review
  (reviewer mereproduksi pakai akun fresh, verifikasi bukti batas + control tx
  Account B); Day 10 results/feedback. TIDAK ADA jam tutup submit yang persis
  ("Submissions close at the published deadline"). (KOREKSI 7 Des ~11:54 WIB:
  klaim "AMA 8 Des", "warmup berakhir 10 Des", "progress check 12/15 Des",
  "pemenang 19 Des" dari bacaan Notion pertama TIDAK ditemukan lagi di bacaan
  kedua + Discord — anggap TIDAK TERVERIFIKASI, jangan dipakai. AMA 8 Des
  dicari di Discord: TIDAK ADA.)
- **Kriteria juri: TERVERIFIKASI (Notion, 3 kriteria kualitatif, tanpa bobot):**
  (1) Practical engineering value — menyelesaikan masalah berguna + bisa dipakai
  developer lain; (2) Boundary verification — test menunjukkan perilaku yang
  diminta dengan bukti on-chain yang jelas; (3) Reproducibility — developer lain
  bisa mengikuti README dan mereproduksi hasil. "If a submission cannot be
  reproduced, it may be scored lower or excluded." Juri = tim Prosperity.
  Penyelenggara: Prosperity, didukung Pharos.

## Teknis (dari Notion resmi)

- Native sponsored transaction **type 0x53**, interface **PaymentContext 8-field**.
- Baseline teknis campaign: **v18.0**. Gas token testnet: **PHRS**.
- Alamat harus diaktivasi sekali on-chain dulu sebelum kirim sponsored tx;
  habis itu tx yang eligible gas-nya ditanggung sponsor contract, identitas
  pengirim asli tetap terjaga via msg.sender.
- **Aturan fee (penting buat test):** sponsored tx yang approved → gas ditanggung
  sponsor. Tapi **app-level revert tetap makan kuota sponsor + gas ditagih ke payer**.
  Tx yang ditolak tapi masuk on-chain bisa tetap menagih gas ke sender.
  Test harus menunjukkan perbedaan ini dengan jelas.
- Akun peserta: **A/B/C pre-activated** setelah registrasi. Peran (Notion):
  A = authorized, kuota sponsorship tetap; B = authorized, kuota sendiri,
  dipakai sebagai CONTROL (bukti aktivitas sah tidak terganggu); C = kuota NOL,
  untuk test request yang tidak diizinkan. "Assigned accounts will be
  pre-activated and supplied with a small diagnostic gas balance." **Cara
  pengiriman pack TIDAK disebut di sumber resmi mana pun** (email? DM Discord?
  DM Telegram? bot?) — form mengumpulkan ketiga kontak itu. Harus ditanyakan.
  (Catatan user 7 Des ~11:59 WIB: label A/B/C itu FUNGSI/peran tiap wallet.
  Form juga punya opsi "Bring your own addresses" — kalau pakai itu, kito yang
  bikin wallet-nyo dan labeli A/B/C sesuai fungsi. Tapi aktivasi + kuota +
  saldo gas tetap dari Pharos; bikin wallet saja tidak cukup. Opsi ini jadi
  fallback kalau pack dari Pharos tidak datang.)

## 3 Track (pilih 1 di form submission)

1. **Custom willPay Policy Contract** — kontrak kebijakan sponsor: aturan yang
   menentukan kapan sponsor mau bayarin gas (kuota, allowlist, batas per tx/hari).
2. **Preflight Guard / Monitor (SDK atau CLI)** — alat yang ngecek dulu sebelum
   tx dikirim: simulasi + cek kuota, lolos/tolak.
3. **Minimal Gasless App or Agent** — dApp/agent gasless minimal (user tanpa gas
   tetap bisa transaksi).

**Pilihan track di form = radio, 1 pilihan per submission** (terverifikasi 7 Des).
**DAN Notion menegaskan: satu submission per peserta** — jadi total hanya 1 track,
1 submission. Ide submit 3x (1 per track) GUGUR — dilarang ("creating extra
wallets earns no credit"). Strategi terpadu 3-track yang direncanakan sebelumnya
DIBATALKAN; fokus penuh ke 1 track: Custom willPay Policy Contract.
Catatan: track di Notion (bacaan kedua, 7 Des): (1) Custom willPay Policy
Contract; (2) Preflight Guard, Diagnostics, or Pool Monitor (SDK/CLI);
(3) Minimal Gasless App or Agent Loop. Pilihan form yang dipakai saat submit.
(KOREKSI: taksonomi "Track 1 Warmup / Track 2 Full Integration / Track 3 Tool"
dari bacaan pertama tidak ditemukan lagi — jangan dipakai.)

## Form Registrasi

URL: https://docs.google.com/forms/d/e/1FAIpQLSerxquL0rzx-694sw98B5Bu3v4ONPFa3zI4UpYFYprP1lLctQ/viewform
- Email, Nama/Tim, GitHub Profile URL, Discord Username, Telegram Username.
- Pilihan: **"Receive address pack from Pharos"** atau **"Bring your own addresses"**
  → Pharos ngasih paket alamat testnet buat peserta (kemungkinan Account A = sponsor,
  Account B = user/agent).
- Discord: https://discord.com/invite/pharos
- Telegram dev: https://t.me/+Gh9CDywdjfVmY2Jk

## Form Submission

URL: https://docs.google.com/forms/d/e/1FAIpQLSef4cP0tnDofQD7xuj_ei2RCW6QPEUXSwuNNmHA-uS9z0Gi2Q/viewform
(t.co/o5IcG021B4)
- 10 pertanyaan, semua wajib. Tidak ada deskripsi/deadline/hadiah/kriteria di form.
- Field: Email, Nama/Tim, Discord, Telegram, **Assigned Account B Public Address**,
  Track (radio, 1 pilihan), Public GitHub Repo URL & Commit Hash,
  What Did You Build? (2–3 kalimat),
  **On-Chain Proof** (TX hash dari atlantic.pharosscan.xyz: Account B control tx hash
  + gasless tx hash dari dApp),
  konfirmasi: repo bebas private key/.env, dan **"If accepted, Pharos may merge my
  code into PharosNetwork/examples with credit."**
- Bukti on-chain = 1 tx kontrol (bayar gas biasa, dari Account B) + 1 tx gasless
  dari dApp → ini cara mereka membuktikan quota protection bekerja.

## Pharos — latar belakang (terverifikasi)

- L1 EVM-compatible, "agent-native", fokus RealFi/RWA + ekonomi agen AI.
- **Pacific Mainnet + token PROS live 28 Apr 2026.** PROS: gas, staking, governance.
- **PROS (7 Des 2026): ~$0,58** (range 24 jam $0,55–0,59), market cap ~$79 jt,
  FDV ~$586 jt, circulating ~135,6 jt dari total 1 miliar, rank ~#262.
  ATH $0,8383 (5 Okt 2026). Listing: Kraken, Binance, OKX, Bitget, Coinbase, Upbit.
- **Atlantic Testnet:** Chain ID **688689**, RPC https://atlantic.dplabs-internal.com,
  WSS sama, explorer https://atlantic.pharosscan.xyz/,
  rate limit RPC 500/5 mnt, maks 64 pending tx per alamat.
- **Sponsored Transactions live di testnet sejak 30 Sep 2026** (diumumkan di Korea
  Blockchain Week). Gas sponsorship native mainnet direncanakan H1 2027.
  Sponsorship level aplikasi (ERC-4337 Paymaster) sudah bisa dipakai hari ini.
- Gas model: EIP-1559 (base fee dibakar, priority fee ke validator, diakumulasi
  per epoch karena eksekusi paralel + Multi Concurrent Proposer).
- Pendanaan ~$52 jt (Hack VC, Lightspeed Faction, dll); founder ex-Ant Group.
  Testnet Atlantic: 4,3 miliar tx, 209 jt wallet (klaim proyek).
- Catatan: ada token LAIN bernama "Prospective (PROS)" ~$0,017 — BUKAN Pharos.
  Jangan ketukar.

## Penilaian kelayakan buat kakangku

- **Gratis:** testnet + faucet, tidak ada KYC di form, tidak ada biaya.
  Hadiah dinyatakan dalam PROS — mainnet (likuid, bisa dijual) atau testnet
  BELUM TERKONFIRMASI, harus ditanyakan dulu. Bukan poin.
- **Bisa dikerjakan Slamet:** ini challenge BUILD (Solidity + TS/JS). User phone-only,
  Slamet yang build; user yang isi form dari HP (akun Google dendriyanto666@gmail.com).
- **Langkah wajib:** registrasi DULU untuk dapat address pack (Account B) —
  tanpa itu tidak bisa submit bukti on-chain.
- **Track paling masuk akal solo 10 hari:**
  - Track 1 (willPay Policy Contract): kontrak Solidity fokus — aturan kuota
    (cap harian per user, cap gas per tx, allowlist, expiry) + demo 2 tx on-chain:
    tx dalam kuota berhasil gasless, tx di atas kuota ditolak. Paling nyambung
    sama tema "prove its quota protection on-chain".
  - Track 3 (Minimal Gasless App): dApp kecil — user tanpa gas bisa mint/klaim
    lewat sponsor. Juga masuk akal.
  - Track 2 (Preflight Guard/Monitor): CLI/SDK simulasi + cek kuota. Bisa juga.
- **Risiko:** deadline + pembagian hadiah belum terverifikasi; X diblokir total
  di browser Slamet (HTTP 403 di semua route x.com) — konfirmasi deadline hanya
  bisa dari HP user (postingan X) atau Discord/Telegram Pharos.

## Yang masih harus dikonfirmasi (Discord Pharos / AMA 8 Des)

1. **PALING PENTING — Payout:** apakah hadiah dibayar dalam PROS mainnet
   (bernilai, bisa dijual) atau PROS testnet (tidak bernilai)? TIDAK ADA
   pernyataan resmi soal ini di Notion/pengumuman/form. Tanyakan langsung ke
   tim Prosperity (Discord/Telegram). Konteks condong mainnet tapi BUKAN bukti.
2. **Akses repo Quickstart:** https://github.com/Prosperity-Protocol/gasless
   **404** (diverifikasi 3x 7 Des; halaman organisasi
   github.com/Prosperity-Protocol juga 404). Notion TIDAK me-link repo GitHub
   sama sekali — "quickstart"-nya Notion itu sendiri. TIDAK ADA ISponsor.sol
   atau file apa pun di Discord (search "ISponsor" = 0 hasil). Spec willPay
   hanya berupa kata-kata di Notion: interface 8-field PaymentContext;
   allowlist target contract + function selector, per-call gas cap, rate
   limit/cooldown, verifikasi voucher otorisasi off-chain lewat payerData.
   Tanpa interface persis, kontrak berisiko tidak cocok dengan protokol —
   HARUS ditanyakan ke tim Prosperity. Sponsor challenge: warmup
   0x0873E89858D3B08da1B7Bd63a8846a12FfdB1356, core
   0x78e4F60a08118F57b63f063bAC296cC38a4adA66.
3. **Aktivasi:** alamat harus diaktivasi sekali on-chain ("Activate once, run
   gasless afterwards"); tx sponsored native type 0x53. Portal
   https://gasless.pharos.network/ TIDAK BISA DIAKSES (DNS gagal) dan TIDAK
   disebut di Notion/pengumuman — JANGAN dipakai. Warmup (Notion): (1) cek
   apakah alamat Atlantic sudah teraktivasi, (2) kirim 1 sponsored tx valid
   lewat permissionlessFaucetSponsor, (3) kirim 1 request yang sengaja ditolak,
   bandingkan receipt/saldo. "Already activated? Skip the activation step."
4. **Kuota:** jumlah kuota per peserta TIDAK DISEBUT di Notion/Discord (search
   "350 PHRS" = 0 hasil). Notion cuma bilang kuota "fixed for the round, with
   no dynamic top-ups or resets". Angka 350 PHRS (200+50+100) dari bacaan
   pertama TIDAK TERVERIFIKASI — jangan dipakai buat budgeting demo.
5. Demo video: Notion §7 minta repo + alamat kontrak + demo video ATAU link dApp.
   Form Google tidak punya field video — siapkan video demo singkat juga, link
   taruh di README + sebut di deskripsi form.

## Pengumuman Telegram (user kirim teksnya 7 Des ~11:46 WIB)

- Isi SAMA dengan Notion + form (hadiah 1.500 PROS 500/400/300/200/100; link
  Notion, form registrasi, form submission — semua sudah tercatat di atas).
- **Syarat bukti DIPERTEGAS: "Prove your solution with at least two
  quota-boundary checks, a successful control transaction and confirmed
  on-chain receipts."** — minimal DUA cek batas kuota. Rencana Track 1 kito
  punya 4 skenario batas (kuota harian, cap gas per tx, allowlist, app-revert)
  + 1 control tx + hash on-chain → MELEBIHI syarat minimal.
- Submit: Git repository, README, verification scripts, transaction hashes.
  Dinilai: practical usefulness, boundary verification, independent
  reproducibility. Kontribusi terpilih bisa masuk repo resmi Pharos examples.
- Pengumuman ini TIDAK menjawab 3 pertanyaan terbuka di atas (cara dapat
  address pack, payout mainnet vs testnet, akses repo Quickstart 404).

## Temuan Discord (browser baca server Pharos 7 Des ~11:17–11:54 WIB, login Enryo)

- Pengumuman resmi SATU-SATUNYA: "Build Gasless on Pharos - Developer
  Challenge", diposting 7 Des 2026 01:15 WIB (diedit 01:27) oleh admin
  Sailor | Mush di #announcements. Isi = sama dengan Notion + Telegram.
- **Syarat submit (Notion, dipertegas):** boundary-verification script, MINIMAL
  2 boundary case (identity/call isolation; fee attribution + quota
  accounting; bonus opsional concurrent-requests micro-pool), 1 Account B
  control transaction, confirmed on-chain receipts.
- **Yang disubmit:** public GitHub repo URL + commit hash, README, verification
  scripts dengan perintah reproduksi yang persis, snapshot awal akun/kuota,
  tx hash di atlantic.pharosscan.xyz; repo WAJIB bebas private key/.env.
- **Kriteria review:** practical usefulness + code quality; correctness of
  boundary checks; reproducibility; clarity/completeness of documentation.
- **Network:** Atlantic Testnet, Chain ID 688689, gas PHRS, RPC publik
  https://atlantic.dplabs-internal.com (500 req/5 mnt, maks 64 pending tx per
  alamat — untuk verification script disarankan endpoint ZAN/Alchemy sendiri),
  explorer https://atlantic.pharosscan.xyz.
- **Aturan fee (lengkap):** approved → sponsor tanggung gas; willPay menolak →
  payer bayar gas, request invalid TIDAK makan kuota; msg.sender dipertahankan;
  maxFeePerGas tidak boleh lewat cap sponsor; app-level revert → makan kuota +
  gas ditagih ke payer.
- **Batasan bacaan:** beberapa channel TERKUNCI buat akun ini (events,
  minor-announcements, general-chat, general-support, Pharos Stage,
  Builders-stage, dll) karno belum verifikasi Pandez Guard — TIDAK dicoba.
  AMA yang cuma diumumkan di channel terkunci tidak akan kelihatan. Postingan
  X tidak bisa dibaca (403). Channel yang dibaca: #announcements (full),
  #builders-announcement, #builders-chat, #eco-announcement, forum
  #pharos-house-of-devs, #verify. TIDAK ADA yang diposting/di-DM/di-react.
- **Step 1–2 Notion (user kirim teksnya 7 Des ~11:56 WIB):** Warmup = (1) cek
  aktivasi alamat Atlantic, (2) 1 sponsored tx valid lewat permissionless
  **FaucetSponsor**, (3) 1 request sengaja ditolak, bandingkan outcome/receipt/
  saldo sender. "Already activated? Skip the activation step." Step 2: registrasi
  lewat form untuk dapat akun A/B/C (tabel peran sama seperti di atas).
  **Base-round participants share the TargetedSponsor, a reference application
  and a sponsor funding pool.** Kuota "fixed for the round, with no dynamic
  top-ups or resets". **Reference application: menerima bilangan bulat positif
  dengan sukses; passing 0 memicu application-level revert** — ini perilaku
  persis yang dipakai skenario 6 rencana Track 1 (DemoTarget dibikin cerminan
  ini: sukses kalau n > 0, revert kalau n == 0).
- **Channel terkunci sudah kebuka (user verifikasi Pandez Guard 7 Des ~12:03
  WIB, "You are already verified") — browser baca ulang 12:03–12:06 WIB:**
  general-chat, general-support, events, minor-announcements, eco-chat dibaca
  + search ulang se-server. Hasil: (1) Pack: moderator Marmutz jawab peserta
  krisxyz (7 Des 07:56 WIB): "Keep an eye on your email, here, and the
  Telegram group you were asked to join..." — pantau 3 tempat (email, Discord,
  Telegram); email adalah channel resmi tim buat kirim sesuatu ke pendaftar
  (precedent Season of AI: link Meet dikirim lewat email). Tetap tidak ada
  satu channel pengiriman pack yang disebut. (2) Payout: tetap tidak ada
  kalimat eksplisit "mainnet PROS" buat challenge ini; TAPI bukti kuat PROS =
  token mainnet: bisa dibeli di CEX (Bitget/KuCoin); token testnet TIDAK bisa
  di-bridge jadi mainnet PROS; precedent Pharoween (27 Nov 2026): pemenang
  diminta buka tiket #general-support + kasih alamat EVM wallet untuk terima
  $PROS. (3) Repo: tetap tidak ada — search "willPay"/"ISponsor" = 0 hasil;
  "Quickstart" = Notion guide, bukan repo. (4) AMA: tidak ada; #events cuma
  sampai 12 Nov 2026; #general-support KOSONG total (belum ada pesan sama
  sekali); #eco-chat terakhir 3 Nov 2026. Satu-satunya percakapan soal
  challenge di server = pengumuman + thread krisxyz di #general-chat.
  **User perintahkan 12:05 WIB: tanyakan 3 pertanyaan di #general-chat
  (bahasa Inggris) — browser disuruh posting 7 Des ~12:06 WIB.**
- **AutoMod GAGALKAN 2x posting (7 Des 12:06 + 12:10 WIB):** pesan pertama
  (dengan link GitHub) DAN versi kedua (tanpa link sama sekali) sama-sama
  diblokir AutoMod — cuma kelihatan buat Enryo sendiri ("Only you can see
  this"), tidak bisa dijawab orang lain. Penyebab pasti tidak diungkap
  Discord; link BUKAN satu-satunya pemicu (versi tanpa link juga keblokir) —
  kemungkinan kata kunci (mainnet/testnet/PROS/willPay/ISponsor/404) atau
  spam filter (2 pesan mirip berdekatan). Kedua pesan dibiarkan apa adanya
  (tidak dihapus). Opsi lanjut: minta moderator (Sea Keeper Marmutz) lolosin,
  buka tiket support #general-support, atau tanya di grup Telegram. BELUM
  ada yang dieksekusi — menunggu keputusan user.
