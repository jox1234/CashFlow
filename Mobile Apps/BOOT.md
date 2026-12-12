# Panduan Lengkap: Instal, Pakai & Debug Cashflow FX (v2.8)

Tidak perlu login/daftar akun. Semua data tersimpan lokal di HP (aman saat offline, otomatis ambil kurs & harga saham/kripto live saat online).

---

## 1. Instalasi di Android (Aplikasi Mandiri `.apk`)

1. Kirim **`Cashflow-FX.apk`** (di folder `Mobile Apps/`) ke HP Android via USB / WhatsApp.
2. Ketuk **`Cashflow-FX.apk`** di HP → izinkan *Instal aplikasi tidak dikenal* jika diminta → ketuk **Instal**.
3. **Jika memperbarui versi (Update)**: Langsung instal menimpa aplikasi lama (**JANGAN di-uninstall dulu**) agar seluruh data transaksi, gaji, dan tabungan di HP tetap utuh 100%.

> **Alternatif tanpa APK**: Kirim 1 file **`Cashflow_App.html`** ke HP → buka dengan Chrome.

---

## 2. Instalasi di iOS (iPhone / iPad)

- **Langsung Pakai Tanpa Mac**:
  1. Jalankan **`RUN_APP.bat`** di PC (HP & PC di 1 Wi-Fi) → klik **`☰` → `📱 HP QR`** → scan dari kamera iPhone.
  2. Di Safari iPhone, ketuk **Share** → **Tambah ke Layar Utama / Add to Home Screen** → **Add**.
- **Build Native `.ipa` (macOS + Xcode)**:
  - Buka folder `Mobile Apps/ios-app/` (`CashflowFXApp.swift`, `Info.plist`, `index.html`) di **Xcode** → tekan **Run (▶)**.

---

## 3. Cara Rebuild `.apk` Setelah Edit Kode (1 Klik)

1. Edit file di `Mobile Apps/public/` (`index.html`, `app.css`, `js/engine.js`, `js/store.js`, `js/ui.js`).
2. Naikkan `versionCode` di `Mobile Apps/android-apk/app/build.gradle` jika ingin update menimpa APK lama.
3. Klik dua kali **`BUILD_APK.bat`** → otomatis sinkron `Cashflow_App.html`, `android-apk`, `ios-app`, dan menghasilkan **`Cashflow-FX.apk`** baru.

---

## 4. Cara Pakai Sehari-hari (v2.8)

### A. Beranda
- **Aman Hari Ini**: Batas belanja harian otomatis agar gaji cukup sampai tanggal gajian berikutnya.
- **Atur Gaji Default**: Ketuk **`✎ Ubah Gaji`** → isi gaji bulanan + tanggal gajian (`1–28`) → **Simpan**.
- **Catat Transaksi**: Pilih `Keluar / Masuk / Invest` → ketik angka atau ketuk chip **`+25rb / +50rb / +100rb / +250rb`** → **Simpan**.
  - Satuan 1 ketuk: **`Rp x1rb`** (`45` → Rp 45.000) · **`Rp Penuh`** (`50000`) · **`USD $`** (`$10`).
  - Ketuk **`▾ Bayar / CC / Promo`** hanya saat perlu pilih Tunai/CC/E-Wallet, Cicilan, atau Cashback.
- **Bayar CC & Pembatalan**: Klik **`Bayar`** (selalu ada konfirmasi). Jika salah pencet, ketuk **`↩ Batal Lunas`** kapan saja untuk mengembalikan tagihan CC & Uang Kas.
- **Grafik & Riwayat**:
  - Ketuk **`Tren 7h ▾`** untuk melihat grafik batang 7 hari terakhir.
  - Gunakan **`🔍`** (Cari), filter (`Semua / Keluar / Masuk / Invest / CC`), **`📅 Per Tanggal`** ↔ **`☰ Semua`**, dan **`☑ Pilih`** untuk hapus multi-data. Semua hapus selalu meminta konfirmasi + ada **UNDO 3 detik**.

### B. Tabungan (Emas, Bank/SBN, Saham Indo & US, Kripto)
- Ketuk **`+ Tambah Aset`** → pilih jenis aset di dropdown (kolom otomatis menyesuaikan, dukung modal **`Rupiah (Rp)`** & **`Dollar ($)`**).
- **Online**: Harga live saham Indo (`BBCA`, `BBRI`, `SUPA`), saham US (`VOO`, `SCHD`), dan kripto (`BTC`, `ETH`, `USDT`) otomatis dimuat (auto-refresh 1x/hari) lengkap dengan link bursa resmi (**`IDX Resmi ↗`** / **`Bursa US ↗`**).
- **Offline / Manual**: Ketuk kartu aset mana saja untuk **Update Manual** dalam **Rupiah (`Rp`)** atau **Dollar (`$`)**.
- Ganti tampilan dengan tombol **`Per Aset` ↔ `📅 Per Tanggal` ↔ `Per Bank`**.

### C. Saran, Notifikasi & Pengaturan
- **`🔔` Notifikasi Tenang**: Aksi langsung **Sudah Bayar CC**, **Tunda 1 Hari**, serta mode *Tenang / Penting Saja / Senyap* + Jam Tenang (21:00–08:00).
- **`⚙️ Pengaturan & Backup Data`**:
  - **Auto-Hapus Catatan Lama**: `Mati` / `Per Hari` / `Per Bulan` / `Per Tahun` *(tagihan CC belum lunas tetap dilindungi)*.
  - **Unduh Excel (CSV)**, **Simpan Backup (JSON)**, dan **Pulihkan Backup** untuk pindah HP.

---

## 5. Cara Debug Aplikasi (Android & iOS)

1. **PC Browser**: Jalankan **`RUN_APP.bat`** → buka `http://localhost:3080` → tekan **`F12`** (cek **Console** & **Application → Local Storage**).
2. **Live Android (`chrome://inspect`)**: Aktifkan **USB Debugging** di HP → colok USB ke PC → buka Cashflow FX di HP → buka **`chrome://inspect/#devices`** di Chrome PC → klik **`inspect`**.
3. **Log Error Android (`adb`)**:
   ```powershell
   C:\Android\Sdk\platform-tools\adb.exe logcat *:E
   ```
4. **iOS (Safari Web Inspector)**: Aktifkan *Settings → Safari → Advanced → Web Inspector* → buka Safari Mac → **Develop → iPhone → Cashflow FX**.
