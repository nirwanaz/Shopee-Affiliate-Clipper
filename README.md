# Shopee Affiliate Auto-Post (Facebook Page & Threads)

Sistem automasi berbasis **Node.js (TypeScript)** + **Google Sheets** + **Gemini AI (Hybrid Caption)** + **GitHub Actions** (Gratis Rp 0) untuk menyebarkan konten affiliate Shopee ke **Facebook Page** dan **Threads**.

## Fitur Utama
* **Input Manual Mudah via Google Sheets:** Cukup paste link Shopee, nama produk, dan URL gambar dari HP/browser.
* **Hybrid Caption (Manual / AI Gemini):** Isi kolom `caption` jika ingin pakai tulisan sendiri, atau kosongkan agar dibuatkan otomatis oleh Gemini AI (berbeda gaya untuk Facebook dan Threads).
* **Ramah Algoritma (`LINK_IN_COMMENT=true`):** Postingan utama berisi foto + copywriting tanpa link, lalu sistem otomatis membalas di **komentar pertama (FB)** dan **reply pertama (Threads)** dengan link Shopee Anda.
* **Penjadwalan Otomatis Gratis:** Menggunakan GitHub Actions (default 3x sehari: 09.00, 13.00, 19.00 WIB).
* **Mode Dry-Run:** Bisa tes simulasi lokal maupun di GitHub Actions sebelum posting ke akun live.

---

## 1. Struktur Kolom Google Sheets

Buat Google Sheets baru dengan nama tab `Sheet1`, lalu isi **baris 1 (Header)** persis seperti ini (Kolom `A` sampai `L`):

| Kolom | Header | Wajib? | Keterangan |
|---|---|---|---|
| `A` | `id` | Opsional | Nomor urut / kode item (mis. `1`, `PRD-01`) |
| `B` | `product_name` | **Wajib** | Nama produk |
| `C` | `shopee_link` | **Wajib** | Link Shopee Affiliate dari dashboard Shopee |
| `D` | `image_url` | Opsional | Link langsung gambar produk (`.jpg`/`.png`, harus bisa diakses publik) |
| `E` | `notes` | Opsional | Keunggulan / promo singkat sebagai bahan untuk AI Gemini |
| `F` | `caption` | Opsional | Isi manual, atau **kosongkan** agar dibuatkan AI Gemini |
| `G` | `platforms` | Opsional | `facebook,threads` (default keduanya jika dikosongkan) |
| `H` | `status` | Opsional | Isi `pending` atau kosongkan. Script akan ubah ke `posted` / `partial` / `failed` |
| `I` | `posted_at` | Otomatis | Waktu posting (WIB) |
| `J` | `fb_post_id` | Otomatis | ID postingan Facebook |
| `K` | `threads_post_id` | Otomatis | ID postingan Threads |
| `L` | `error_log` | Otomatis | Pesan error jika ada kegagalan |

---

## 2. Persiapan Kredensial (Sekali Setup)

### A. Google Sheets Service Account
1. Buka [Google Cloud Console](https://console.cloud.google.com/), buat project baru.
2. Aktifkan **Google Sheets API**.
3. Masuk ke **IAM & Admin → Service Accounts → Create Service Account**.
4. Buat key baru (**Keys → Add Key → Create new key → JSON**), simpan filenya sebagai `service-account.json` di folder proyek ini (file ini otomatis diabaikan oleh `.gitignore`).
5. Buka Google Sheets Anda, klik **Share**, lalu masukkan alamat email Service Account (`...@...iam.gserviceaccount.com`) dengan akses **Editor**.

### B. Gemini API Key (Opsional, Gratis)
1. Buka [Google AI Studio](https://aistudio.google.com/apikey) dan buat API Key.
2. Masukkan ke `GEMINI_API_KEY`.

### C. Facebook Page Token (Meta Graph API)
1. Buka [Meta for Developers](https://developers.facebook.com/), buat App tipe **Business**.
2. Gunakan **Graph API Explorer** dengan permission: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `pages_manage_engagement`.
3. Tukar menjadi **Long-Lived Page Access Token** (tidak kedaluwarsa selama izin tidak dicabut) dan ambil `FB_PAGE_ID` Anda.

### D. Threads API Token
1. Di App Meta yang sama (atau App khusus Threads), tambahkan produk **Threads API**.
2. Berikan izin `threads_basic`, `threads_content_publish`, dan `threads_manage_replies`.
3. Ambil `THREADS_USER_ID` dan **Long-Lived Threads Access Token** (berlaku 60 hari, bisa di-refresh via endpoint `/refresh_access_token`).

---

## 3. Menjalankan Secara Lokal

1. Salin `.env.example` menjadi `.env` lalu isi kredensial Anda:
   ```bash
   cp .env.example .env
   ```
2. Tes simulasi cepat tanpa perlu Google Sheets (pakai data contoh):
   ```bash
   npm run dry-run:sample
   ```
3. Tes simulasi dengan membaca Google Sheets asli Anda (tanpa posting ke medsos):
   ```bash
   npm run dry-run
   ```
4. Jalankan posting sungguhan:
   ```bash
   npm start
   ```

---

## 4. Deploy Gratis ke GitHub Actions

1. Push proyek ini ke repository **private** GitHub Anda.
2. Buka **Settings → Secrets and variables → Actions → New repository secret**, lalu tambahkan:
   * `GOOGLE_SPREADSHEET_ID`
   * `GOOGLE_SERVICE_ACCOUNT_JSON` *(isi langsung seluruh isi file `service-account.json`)*
   * `GEMINI_API_KEY`
   * `FB_PAGE_ID`
   * `FB_PAGE_ACCESS_TOKEN`
   * `THREADS_USER_ID`
   * `THREADS_ACCESS_TOKEN`
3. Buka tab **Actions → Shopee Affiliate Auto-Post → Run workflow** untuk tes manual pertama kali (centang `dry_run` dulu untuk memastikan semua kredensial terbaca dengan benar).
4. Setelah sukses, workflow akan berjalan otomatis 3x sehari sesuai jadwal di `.github/workflows/autopost.yml`.

---

## 5. Ekstensi Browser: Tangkap Massal Produk Shopee (`extension/`)

Agar Anda tidak perlu mengetik manual judul dan URL foto produk ke Google Sheets, proyek ini dilengkapi ekstensi Chrome/Edge **Shopee Affiliate Batch Clipper** di folder `extension/`.

### A. Pasang Jembatan Google Apps Script (Sekali Setup)
1. Buka Google Sheets Anda → klik menu **Extensions → Apps Script**.
2. Hapus isi editor bawaan, lalu salin seluruh isi file `apps-script/Code.gs`.
3. Ganti `SECRET_TOKEN` dengan kata sandi acak buatan Anda sendiri.
4. Klik **Deploy → New deployment → Type: Web app**:
   * **Execute as:** `Me`
   * **Who has access:** `Anyone`
5. Klik **Deploy**, berikan izin akses, lalu salin **Web App URL**-nya.

### B. Pasang Ekstensi di Chrome / Edge
1. Buka `chrome://extensions` (atau `edge://extensions`).
2. Aktifkan **Developer mode** (pojok kanan atas).
3. Klik **Load unpacked**, lalu pilih folder `d:\affiliate\extension`.
4. Klik ikon ekstensi → masuk ke tab **Pengaturan** → isi **Webhook URL** dan **Secret Token** → klik **Simpan** lalu **Tes Koneksi**.

### C. Cara Pakai Cepat (Mode Tim Kecil: Kurator + Anggota Tim)
Begitu Anda membuka `https://affiliate.shopee.co.id/*`, tombol oranye **Shopee Clipper** akan muncul otomatis di pojok kanan bawah (Floating Overlay).

1. **Kurator (1 orang):**
   * Buka tab **1. Kurator** → pilih **Kategori** (mis. *Gadget & Elektronik*, *Rumah Tangga*, *Fashion*, atau ketik kategori baru).
   * Buka halaman **Penawaran Produk**, **Komisi XTRA**, **Penawaran Shopee**, atau **Promosi Affiliate** → klik **Tangkap Halaman Ini** → klik **Kirim ke Master** (`Master_Products`).
2. **Anggota Tim (`user_a`, `user_b`, dst. — cukup 15 detik):**
   * Pastikan sudah mengisi `User ID` masing-masing di tab **Setting** overlay.
   * Buka halaman `https://affiliate.shopee.co.id/offer/custom_link` (**Link Khusus**).
   * Di overlay tab **2. Ambil Tim**: pilih filter **Kategori** → klik **1. Tarik Master** (otomatis hanya menarik produk yang belum pernah diambil user tersebut).
   * Klik **2. Salin URL shopee.co.id** → paste ke kotak **Link Khusus** Shopee → klik *Dapatkan Tautan*.
   * Paste daftar link `s.shopee.co.id/...` hasil Shopee ke overlay → klik **3. Pasangkan Link** → klik **4. Kirim ke Antrean Saya (`User_Queues`)**.
3. **Auto-Post Multi-User:**
   * Isi secret `USERS_CONFIG_JSON` (lihat format di `.env.example`) berisi token FB Page, Threads, dan gaya bahasa (`tone`) masing-masing anggota tim.
   * GitHub Actions akan otomatis memposting antrean tiap anggota tim ke akun FB Page & Threads miliknya dengan caption Gemini yang unik per akun.

