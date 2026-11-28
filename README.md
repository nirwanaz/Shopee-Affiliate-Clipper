# Shopee Affiliate Batch Clipper (Chrome / Edge Extension)

Ekstensi Chrome/Edge (Manifest V3) dengan **Floating Overlay** otomatis di `https://affiliate.shopee.co.id/*` untuk menangkap katalog produk, toko, dan promo Shopee secara massal ke Google Sheets (Mode Tim: Kurator + Anggota Tim).

## Fitur Utama
* **Floating Overlay di `affiliate.shopee.co.id`:** Tetap terbuka saat pindah halaman 1 → 2 → 3 atau saat klik *Buat Link*.
* **Auto-Deteksi Kategori & Shopee ID:** Otomatis mengenali kategori produk (`Makanan & Minuman`, `Gadget & Elektronik`, `Fashion`, `Skincare`, dll.) dan mengekstrak ID asli Shopee (`ITEM-...`, `SHOP-...`) untuk anti-duplikat akurat.
* **Link Produk Asli (`shopee.co.id/product/...`):** Mengubah link offer menjadi URL produk asli agar seluruh anggota tim bisa langsung mengonversi massal di menu **Link Khusus (`/offer/custom_link`)**.
* **Cek Update Otomatis:** Memeriksa rilis terbaru dari [GitHub Releases](https://github.com/nirwanaz/Shopee-Affiliate-Clipper/releases) setiap 6 jam.

---

## 1. Pasang Jembatan Google Apps Script (Sekali Setup Admin)
1. Buka Google Sheets tim Anda → **Extensions → Apps Script**.
2. Salin seluruh isi [apps-script/Code.gs](apps-script/Code.gs).
3. Masuk ke **Project Settings → Script Properties** → tambahkan property `SECRET_TOKEN` berisi kata sandi rahasia tim Anda.
4. Klik **Deploy → New deployment → Type: Web app** (`Execute as: Me`, `Who has access: Anyone`) → salin **Web App URL**.

## 2. Pasang Ekstensi di Chrome / Edge
1. Unduh file `.zip` terbaru dari halaman **Releases** lalu ekstrak (atau gunakan folder `extension/` langsung).
2. Buka `chrome://extensions` (atau `edge://extensions`) → aktifkan **Developer mode** → klik **Load unpacked** → pilih folder hasil ekstrak (`extension/`).
3. Buka `https://affiliate.shopee.co.id/offer/product_offer` → klik tombol oranye **Shopee Clipper** di pojok kanan bawah → tab **Setting**.
4. Isi **User ID** (`user_a`, `user_b`, dst.), **Webhook URL**, dan **Secret Token** → klik **Simpan** lalu **Tes Koneksi**.

## 3. Rilis Versi Baru untuk Tim
1. Naikkan `"version"` di `extension/manifest.json` (mis. `1.2.0`).
2. Commit & push tag versi baru:
   ```bash
   git add .
   git commit -m "Release v1.2.0"
   git push origin main
   git tag v1.2.0
   git push origin v1.2.0
   ```
3. GitHub Actions (`.github/workflows/release-extension.yml`) otomatis menerbitkan file `.zip` di **Releases** dan overlay anggota tim akan menampilkan badge **`Update!`**.
