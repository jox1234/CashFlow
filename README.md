# Cashflow & Invest FX (v2.8)

Aplikasi keuangan pribadi & investasi super ringan, cepat, ramah awam, **offline-first** (Android APK **56 KB**, Web/PWA, & iOS SwiftUI).

## Struktur Folder

- `cashflow_invest_model_draft.txt` — Dokumen model & aturan sistem (v1.7)
- `Mobile Apps/`
  - `Cashflow-FX.apk` — File instalasi Android mandiri (v2.8 · 56 KB)
  - `Cashflow_App.html` — Versi 1-file HTML mandiri (jalan offline/online di HP & PC)
  - `RUN_APP.bat` & `server.js` — Jalankan cepat di PC + QR Code Wi-Fi HP
  - `BUILD_APK.bat` & `build_standalone.js` — 1-klik sinkron & compile ulang `.apk`
  - `public/` — Kode sumber UI & engine (zero-dependency HTML/CSS/ES Modules)
  - `android-apk/` — Project native Android WebView (Gradle)
  - `ios-app/` — Project native iOS SwiftUI (`WKWebView`)
  - `BOOT.md` — Panduan lengkap instalasi, pemakaian, & debugging

## Fitur Utama (v2.8)

- **Beranda Super Ringkas**: Aman Hari Ini (auto-hitung dari **Gaji Default** + tanggal gajian), Uang Kas, Tagihan CC (s/d Tgl 5) dengan konfirmasi bayar & **`↩ Batal Lunas`** kapan saja.
- **Input Cepat 3 Mode**: `Rp x1rb` (`45` → Rp 45.000), `Rp Penuh` (`50000`), `USD $`, mini-math (`45+15`), serta chip nominal cepat (`+25rb` · `+50rb` · `+100rb` · `+250rb`).
- **Grafik & Riwayat Rapi**: Grafik arus kas bulanan + **Tren 7 Hari**, **Cari Cepat (`🔍`)**, filter (`Semua / Keluar / Masuk / Invest / CC`), grup **`📅 Per Tanggal`** ↔ **`☰ Semua`**, hapus multi-data (`☑ Pilih`), serta konfirmasi hapus + **UNDO 3 detik**.
- **Tabungan & Investasi (Rupiah & USD)**: Form Tambah Aset berbasis dropdown (**Emas, Bank/Deposito/SBN, Saham Indo IDX, Saham/ETF US, Kripto**), auto-load harga live saat online + link bursa resmi (**IDX / NYSE / Nasdaq**) + auto-refresh 1x/hari, dan update manual penuh dalam **Rp atau USD** saat offline.
- **Saran & Retensi**: Kondisi Ekonomi, Cek Belanja (`Minggu / Bulan / Tahun`), Pilihan Saham Aman, **Notifikasi Tenang (`🔔`)** dengan *Tunda 1 Hari* & Jam Tenang, **Auto-Hapus Catatan Lama** (`Per Hari / Bulan / Tahun`), serta **Export CSV** & **Backup/Restore JSON**.

Lihat panduan langkah demi langkah di [`Mobile Apps/BOOT.md`](Mobile%20Apps/BOOT.md).
