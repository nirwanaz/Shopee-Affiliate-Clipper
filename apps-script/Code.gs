/**
 * Google Apps Script Bridge untuk Sistem Shopee Affiliate Auto-Post
 * Mendukung Mode Single-User (Sheet1) dan Mode Tim Kecil (Master_Products + User_Queues).
 *
 * Cara Pasang / Update:
 * 1. Buka Google Sheets Anda -> Extensions -> Apps Script.
 * 2. Paste seluruh kode ini dan ubah SECRET_TOKEN menjadi kata sandi rahasia tim Anda.
 * 3. Klik Deploy -> New deployment (atau Manage deployments -> Edit -> New version).
 *    - Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. Salin Web App URL ke tab Pengaturan di Ekstensi Browser.
 */

const LEGACY_SHEET_NAME = "Sheet1";
const MASTER_SHEET_NAME = "Master_Products";
const USER_QUEUES_SHEET_NAME = "User_Queues";
const USERS_CONFIG_SHEET_NAME = "Users_Config";
const AUTO_CREATE_CATEGORY_SHEETS = true;
// Simpan SECRET_TOKEN & ENCRYPTION_KEY di Apps Script -> Project Settings -> Script Properties
const SECRET_TOKEN =
  PropertiesService.getScriptProperties().getProperty("SECRET_TOKEN") ||
  "GANTI_DENGAN_TOKEN_RAHASIA_ANDA";
const ENCRYPTION_KEY =
  PropertiesService.getScriptProperties().getProperty("ENCRYPTION_KEY") || "";

// Opsional: simpan GEMINI_API_KEY di Apps Script -> Project Settings -> Script Properties
// untuk mengaktifkan klasifikasi kategori massal berbasis AI (fallback otomatis ke kata kunci jika kosong/sibuk)
const GEMINI_API_KEY =
  PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY") || "";
const GEMINI_CATEGORIZER_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest"];

const ALLOWED_CATEGORIES = [
  "Makanan & Minuman",
  "Gadget & Elektronik",
  "Rumah Tangga & Dapur",
  "Fashion",
  "Skincare & Kecantikan",
  "Ibu & Bayi",
  "Otomotif",
  "Kesehatan & Olahraga",
  "Promo & Event",
  "Umum",
];

// Pengaturan notifikasi update ekstensi (Opsi 2)
// Ubah angka versi & link ZIP/GitHub Releases saat Anda merilis pembaruan untuk tim
const LATEST_EXTENSION_VERSION = "1.4.0";
const EXTENSION_DOWNLOAD_URL = "";
const EXTENSION_UPDATE_NOTES = "Mini-Dashboard Riset Produk (Rp/Penjualan, Komisi %, Rating, Momentum & Filter Top).";

const MASTER_HEADERS = [
  "product_id",
  "product_name",
  "origin_url",
  "image_url",
  "notes",
  "category",
  "created_at",
];

const USER_QUEUE_HEADERS = [
  "queue_id",
  "user_id",
  "product_id",
  "product_name",
  "shopee_link",
  "image_url",
  "notes",
  "category",
  "caption",
  "platforms",
  "status",
  "posted_at",
  "fb_post_id",
  "threads_post_id",
  "error_log",
];

const USERS_CONFIG_HEADERS = [
  "account_id",
  "owner_name",
  "display_name",
  "tone",
  "fb_page_id",
  "fb_token_enc",
  "threads_user_id",
  "threads_token_enc",
  "active",
  "updated_at",
];

function jsonResponse(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function getOrCreateSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0 && headers && headers.length > 0) {
    sheet.appendRow(headers);
  }
  return sheet;
}

function nowWibString() {
  return Utilities.formatDate(new Date(), "Asia/Jakarta", "yyyy-MM-dd HH:mm:ss") + " WIB";
}

/**
 * Enkripsi terotentikasi (SHA-256 CTR + HMAC-SHA256) kompatibel dengan Node.js crypto.
 * Format: enc:v1:<base64(nonce)>:<base64(ciphertext)>:<base64(hmac)>
 */
function sha256Bytes(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
}

function stringToUtf8Bytes(str) {
  return Utilities.newBlob(String(str), "text/plain; charset=utf-8").getBytes();
}

function uint32BeBytes(num) {
  return [
    (num >>> 24) & 0xff,
    (num >>> 16) & 0xff,
    (num >>> 8) & 0xff,
    num & 0xff,
  ].map((b) => (b > 127 ? b - 256 : b));
}

function encryptToken(plaintext) {
  const clean = String(plaintext || "").trim();
  if (!clean) return "";
  if (clean.indexOf("enc:v1:") === 0) return clean;
  if (!ENCRYPTION_KEY) {
    throw new Error(
      "ENCRYPTION_KEY belum diatur di Apps Script -> Project Settings -> Script Properties."
    );
  }

  const encKey = sha256Bytes(stringToUtf8Bytes("enc:" + ENCRYPTION_KEY));
  const macKey = sha256Bytes(stringToUtf8Bytes("mac:" + ENCRYPTION_KEY));
  const nonceSeed = Utilities.getUuid() + "|" + Date.now() + "|" + Math.random();
  const nonce = sha256Bytes(stringToUtf8Bytes(nonceSeed)).slice(0, 16);

  const plainBytes = stringToUtf8Bytes(clean);
  const cipherBytes = [];

  for (let offset = 0, counter = 0; offset < plainBytes.length; offset += 32, counter++) {
    const blockInput = encKey.concat(nonce, uint32BeBytes(counter));
    const keystream = sha256Bytes(blockInput);
    const chunkLen = Math.min(32, plainBytes.length - offset);
    for (let i = 0; i < chunkLen; i++) {
      const p = plainBytes[offset + i] & 0xff;
      const k = keystream[i] & 0xff;
      const x = p ^ k;
      cipherBytes.push(x > 127 ? x - 256 : x);
    }
  }

  const macInput = nonce.concat(cipherBytes);
  const tag = Utilities.computeHmacSha256Signature(macInput, macKey);

  return (
    "enc:v1:" +
    Utilities.base64Encode(nonce) +
    ":" +
    Utilities.base64Encode(cipherBytes) +
    ":" +
    Utilities.base64Encode(tag)
  );
}

function sanitizeSheetName(name) {
  return String(name || "Umum")
    .replace(/[\[\]\*\?\/\\:]/g, "-")
    .trim()
    .slice(0, 90);
}

function ensureCategoryFilterSheet(ss, categoryName) {
  const catSheetName = `Cat_${sanitizeSheetName(categoryName)}`;
  let catSheet = ss.getSheetByName(catSheetName);
  if (!catSheet) {
    catSheet = ss.insertSheet(catSheetName);
  }
  if (catSheet.getLastRow() === 0) {
    catSheet.appendRow(MASTER_HEADERS);
    const escapedCat = String(categoryName).replace(/"/g, '""');
    catSheet
      .getRange("A2")
      .setFormula(
        `=IFERROR(FILTER(${MASTER_SHEET_NAME}!A2:G, ${MASTER_SHEET_NAME}!F2:F="${escapedCat}"), "")`
      );
  }
}

function extractShopeeId(url) {
  if (!url) return "";
  const u = String(url).trim();
  let m = u.match(/\/offer\/product_offer\/(\d+)/i);
  if (m) return `ITEM-${m[1]}`;
  m = u.match(/shopee\.co\.id\/product\/\d+\/(\d+)/i);
  if (m) return `ITEM-${m[1]}`;
  m = u.match(/-i\.\d+\.(\d+)/i);
  if (m) return `ITEM-${m[1]}`;
  m = u.match(/(?:\/shop\/|\/offer\/brand_offer\/)(\d+)/i);
  if (m) return `SHOP-${m[1]}`;
  m = u.match(/-cat\.(\d+)/i);
  if (m) return `CAT-${m[1]}`;
  m = u.match(/\/offer\/shopee_offer\/(\d+)/i);
  if (m) return `OFFER-${m[1]}`;
  return "";
}

function detectCategory(productName, notes) {
  const text = `${productName || ""} ${notes || ""}`.toLowerCase();
  const rules = [
    {
      category: "Promo & Event",
      pattern: /\[(promo|event)\]|\b(promo|misi|voucher|gratis ongkir|cashback|campaign|flash sale)\b/i,
    },
    {
      category: "Makanan & Minuman",
      pattern:
        /\b(minyak goreng|telor|telur|beras|kopi|teh|susu|snack|keripik|coklat|cokelat|madu|bumbu|sambal|mie|kecap|gula|tepung|kue|biskuit|kurma|frozen|daging|ayam|ikan|sosis|nugget|abon|sirup|minuman|cemilan|camilan|makanan|sunco|bimoli|indomie)\b/i,
    },
    {
      category: "Gadget & Elektronik",
      pattern:
        /\b(tws|headset|earphone|headphone|charger|kabel data|powerbank|power bank|casing|case hp|tripod|speaker|mouse|keyboard|kipas|lampu led|smartwatch|usb|bluetooth|kamera|laptop|ssd|router|modem|hp|handphone|smartphone|tablet|webcam|mic|mikrofon|adaptor|tv|monitor)\b/i,
    },
    {
      category: "Skincare & Kecantikan",
      pattern:
        /\b(serum|sunscreen|sunblock|facial wash|face wash|toner|moisturizer|pelembab|bedak|lipstik|lipstick|liptint|lip cream|parfum|body lotion|lotion|sabun mandi|shampo|shampoo|conditioner|masker wajah|skincare|makeup|make up|eyebrow|mascara|cushion|micellar|deodorant|kolagen|collagen|retinol|niacinamide|cleanser)\b/i,
    },
    {
      category: "Fashion",
      pattern:
        /\b(baju|kaos|kemeja|celana|rok|gamis|hijab|jilbab|kerudung|jaket|hoodie|sweater|jas hujan|raincoat|sepatu|sandal|sendal|tas|ransel|slingbag|dompet|topi|jam tangan|kacamata|dress|daster|mukena|sarung|kaos kaki|ikat pinggang|kardigan|cardigan|blouse|tunik|pakaian|outfit|jeans|chino)\b/i,
    },
    {
      category: "Rumah Tangga & Dapur",
      pattern:
        /\b(panci|wajan|teflon|gelas|piring|botol minum|tumbler|termos|rak|sapu|pel|keset|sprei|bantal|guling|selimut|handuk|wadah|toples|blender|chopper|pisau|kompor|organizer|deterjen|sabun cuci|tisu|tissue|gantungan|hanger|timbangan dapur|ember|gayung|dispenser|rice cooker|air fryer|oven|kursi|meja|lemari|gorden|karpet)\b/i,
    },
    {
      category: "Ibu & Bayi",
      pattern:
        /\b(popok|diapers|pampers|stroller|dot bayi|botol susu|baju bayi|mainan anak|gendongan|selimut bayi|bedak bayi|minyak telon|mpasi|pompa asi|kasur bayi|perlengkapan bayi|susu formula)\b/i,
    },
    {
      category: "Otomotif",
      pattern:
        /\b(helm|oli|motor|mobil|spion|lampu motor|sarung tangan motor|wiper|parfum mobil|karpet mobil|ban motor|rantai|holder hp motor|kampas rem|aki|busi|velg|cover motor|cover mobil)\b/i,
    },
    {
      category: "Kesehatan & Olahraga",
      pattern:
        /\b(vitamin|suplemen|herbal|masker medis|matras yoga|dumbbell|barbel|skipping|sepatu lari|jersey|raket|timbangan badan|tensimeter|oximeter|alat pijat|korset|whey|protein|olahraga|fitness|gym)\b/i,
    },
  ];

  for (const rule of rules) {
    if (rule.pattern.test(text)) return rule.category;
  }
  return "Umum";
}

/**
 * Klasifikasi massal (1 request untuk seluruh batch) menggunakan Gemini AI.
 * Mengembalikan map { index: category } atau null jika API key kosong / gagal.
 */
function classifyBatchWithGemini(itemsToClassify) {
  if (!GEMINI_API_KEY || !itemsToClassify || itemsToClassify.length === 0) {
    return null;
  }

  const lines = itemsToClassify.map((entry) => {
    const notePart = entry.notes ? ` | Catatan: ${entry.notes}` : "";
    return `${entry.idx}. ${entry.productName}${notePart}`;
  });

  const prompt = [
    "Klasifikasikan setiap produk Shopee berikut ke TEPAT SATU kategori dari daftar ini:",
    ALLOWED_CATEGORIES.join(", "),
    "",
    "Aturan:",
    "- Pilih berdasarkan produk UTAMA (misal 'Helm + Headset Bluetooth' adalah Otomotif, bukan Gadget).",
    "- Gunakan hanya nama kategori persis seperti di daftar.",
    '- Balas HANYA JSON object valid dengan key berupa nomor index string, contoh: {"0":"Otomotif","1":"Makanan & Minuman"}.',
    "",
    "Daftar produk:",
    lines.join("\n"),
  ].join("\n");

  const payload = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
    },
  });

  for (const modelName of GEMINI_CATEGORIZER_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelName
      )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

      const res = UrlFetchApp.fetch(url, {
        method: "post",
        contentType: "application/json",
        payload,
        muteHttpExceptions: true,
      });

      if (res.getResponseCode() !== 200) continue;

      const data = JSON.parse(res.getContentText());
      const rawText =
        data &&
        data.candidates &&
        data.candidates[0] &&
        data.candidates[0].content &&
        data.candidates[0].content.parts &&
        data.candidates[0].content.parts[0] &&
        data.candidates[0].content.parts[0].text;

      if (!rawText) continue;

      const cleaned = String(rawText)
        .replace(/^```json\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed === "object") {
        return parsed;
      }
    } catch (_err) {
      // Lanjut ke model fallback berikutnya
    }
  }

  return null;
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (params.token !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: "Token tidak valid." });
    }

    const action = String(params.action || "ping").trim();
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === "ping") {
      const masterSheet = getOrCreateSheet(ss, MASTER_SHEET_NAME, MASTER_HEADERS);
      getOrCreateSheet(ss, USER_QUEUES_SHEET_NAME, USER_QUEUE_HEADERS);
      getOrCreateSheet(ss, USERS_CONFIG_SHEET_NAME, USERS_CONFIG_HEADERS);

      // Kumpulkan daftar kategori unik yang sudah ada di Master_Products
      const categories = new Set();
      const lastRow = masterSheet.getLastRow();
      if (lastRow >= 2) {
        const catValues = masterSheet.getRange(2, 6, lastRow - 1, 1).getValues();
        for (const row of catValues) {
          const cat = String(row[0] || "").trim();
          if (cat) categories.add(cat);
        }
      }

      return jsonResponse({
        ok: true,
        message: "Koneksi Google Sheets (Mode Tim) berhasil!",
        sheetName: `${MASTER_SHEET_NAME} & ${USER_QUEUES_SHEET_NAME}`,
        categories: Array.from(categories),
        latestVersion: LATEST_EXTENSION_VERSION,
        downloadUrl: EXTENSION_DOWNLOAD_URL,
        updateNotes: EXTENSION_UPDATE_NOTES,
      });
    }

    if (action === "get_master") {
      const userId = String(params.user_id || "").trim().toLowerCase();
      const categoryFilter = String(params.category || "").trim().toLowerCase();
      const limit = Math.min(Math.max(Number(params.limit || 50) || 50, 1), 100);

      const masterSheet = getOrCreateSheet(ss, MASTER_SHEET_NAME, MASTER_HEADERS);
      const queueSheet = getOrCreateSheet(ss, USER_QUEUES_SHEET_NAME, USER_QUEUE_HEADERS);

      // Cari product_id yang sudah pernah diambil user ini agar tidak dobel
      const takenProductIds = new Set();
      const queueLastRow = queueSheet.getLastRow();
      if (userId && queueLastRow >= 2) {
        const qRows = queueSheet.getRange(2, 2, queueLastRow - 1, 2).getValues(); // B=user_id, C=product_id
        for (const r of qRows) {
          const rowUser = String(r[0] || "").trim().toLowerCase();
          const rowProdId = String(r[1] || "").trim();
          if (rowUser === userId && rowProdId) {
            takenProductIds.add(rowProdId);
          }
        }
      }

      const masterLastRow = masterSheet.getLastRow();
      const items = [];
      const categories = new Set();

      if (masterLastRow >= 2) {
        const mRows = masterSheet.getRange(2, 1, masterLastRow - 1, 7).getValues();
        for (const r of mRows) {
          const productId = String(r[0] || "").trim();
          const productName = String(r[1] || "").trim();
          const originUrl = String(r[2] || "").trim();
          const imageUrl = String(r[3] || "").trim();
          const notes = String(r[4] || "").trim();
          const category = String(r[5] || "Umum").trim() || "Umum";

          if (!productId || !productName) continue;
          categories.add(category);

          if (userId && takenProductIds.has(productId)) continue;
          if (
            categoryFilter &&
            categoryFilter !== "all" &&
            categoryFilter !== "semua" &&
            category.toLowerCase() !== categoryFilter
          ) {
            continue;
          }

          items.push({
            productId,
            productName,
            originUrl,
            imageUrl,
            notes,
            category,
          });

          if (items.length >= limit) break;
        }
      }

      return jsonResponse({
        ok: true,
        items,
        categories: Array.from(categories),
      });
    }

    return jsonResponse({ ok: false, error: `Action GET '${action}' tidak dikenal.` });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function doPost(e) {
  try {
    const rawBody = (e && e.postData && e.postData.contents) || "{}";
    const body = JSON.parse(rawBody);

    if (body.token !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: "Token tidak valid." });
    }

    const action = String(body.action || "legacy_add").trim();
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    // =========================================================================
    // 0. MULTI-AKUN TIM: Simpan / perbarui 1 akun medsos ke Users_Config (terenkripsi)
    // =========================================================================
    if (action === "upsert_account") {
      const acc = body.account || {};
      const accountId = String(acc.accountId || "").trim().toLowerCase();
      if (!accountId || !/^[a-z0-9_-]{2,40}$/.test(accountId)) {
        return jsonResponse({
          ok: false,
          error: "Account ID wajib 2-40 karakter (huruf kecil, angka, _ atau -).",
        });
      }

      const sheet = getOrCreateSheet(ss, USERS_CONFIG_SHEET_NAME, USERS_CONFIG_HEADERS);
      const lastRow = sheet.getLastRow();
      let existingRowIndex = -1;
      let existingFbEnc = "";
      let existingThreadsEnc = "";

      if (lastRow >= 2) {
        const rows = sheet.getRange(2, 1, lastRow - 1, USERS_CONFIG_HEADERS.length).getValues();
        for (let i = 0; i < rows.length; i++) {
          if (String(rows[i][0] || "").trim().toLowerCase() === accountId) {
            existingRowIndex = i + 2;
            existingFbEnc = String(rows[i][5] || "").trim();
            existingThreadsEnc = String(rows[i][7] || "").trim();
            break;
          }
        }
      }

      const fbTokenRaw = String(acc.fbPageAccessToken || "").trim();
      const threadsTokenRaw = String(acc.threadsAccessToken || "").trim();

      const fbTokenEnc = fbTokenRaw ? encryptToken(fbTokenRaw) : existingFbEnc;
      const threadsTokenEnc = threadsTokenRaw ? encryptToken(threadsTokenRaw) : existingThreadsEnc;

      const rowValues = [
        accountId,
        String(acc.ownerName || accountId).trim(),
        String(acc.displayName || accountId).trim(),
        String(acc.tone || "").trim(),
        String(acc.fbPageId || "").trim(),
        fbTokenEnc,
        String(acc.threadsUserId || "").trim(),
        threadsTokenEnc,
        acc.active === false ? "FALSE" : "TRUE",
        nowWibString(),
      ];

      if (existingRowIndex >= 2) {
        sheet.getRange(existingRowIndex, 1, 1, USERS_CONFIG_HEADERS.length).setValues([rowValues]);
      } else {
        sheet.appendRow(rowValues);
      }

      return jsonResponse({
        ok: true,
        accountId,
        updated: existingRowIndex >= 2,
        hasFbToken: Boolean(fbTokenEnc),
        hasThreadsToken: Boolean(threadsTokenEnc),
      });
    }

    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return jsonResponse({ ok: false, error: "Tidak ada item yang dikirim." });
    }

    // =========================================================================
    // 1. KURATOR: Tambah produk ke Master_Products (dengan kategori)
    // =========================================================================
    if (action === "add_master") {
      const sheet = getOrCreateSheet(ss, MASTER_SHEET_NAME, MASTER_HEADERS);
      const lastRow = sheet.getLastRow();

      const existingKeys = new Set();
      if (lastRow >= 2) {
        const existing = sheet.getRange(2, 1, lastRow - 1, 3).getValues(); // A=product_id, B=name, C=origin_url
        for (const r of existing) {
          const id = String(r[0] || "").trim().toLowerCase();
          const name = String(r[1] || "").trim().toLowerCase();
          const url = String(r[2] || "").trim().toLowerCase();
          const parsedId = extractShopeeId(url).toLowerCase();
          if (id) existingKeys.add(`id:${id}`);
          if (parsedId) existingKeys.add(`id:${parsedId}`);
          if (url) existingKeys.add(`url:${url}`);
          if (!parsedId && !url && name) existingKeys.add(`name:${name}`);
        }
      }

      const pendingNew = [];
      let skipped = 0;
      let seq = lastRow;
      const createdAt = nowWibString();

      for (const item of items) {
        const productName = String(item.productName || "").trim();
        const originUrl = String(item.originUrl || item.productUrl || "").trim();
        const notes = String(item.notes || "").trim();
        if (!productName) {
          skipped++;
          continue;
        }

        const shopeeId =
          String(item.productId || "").trim() || extractShopeeId(originUrl);
        const idKey = shopeeId ? `id:${shopeeId.toLowerCase()}` : "";
        const urlKey = originUrl ? `url:${originUrl.toLowerCase()}` : "";
        const nameKey = `name:${productName.toLowerCase()}`;

        if (
          (idKey && existingKeys.has(idKey)) ||
          (urlKey && existingKeys.has(urlKey)) ||
          (!idKey && !urlKey && existingKeys.has(nameKey))
        ) {
          skipped++;
          continue;
        }

        if (idKey) existingKeys.add(idKey);
        if (urlKey) existingKeys.add(urlKey);
        if (!idKey && !urlKey) existingKeys.add(nameKey);
        seq++;

        const rawCategory = String(item.category || "").trim();
        const needsAuto = !rawCategory || rawCategory.toUpperCase() === "AUTO";

        pendingNew.push({
          idx: pendingNew.length,
          id: shopeeId || `PRD-${seq}`,
          productName,
          originUrl,
          imageUrl: String(item.imageUrl || "").trim(),
          notes,
          rawCategory,
          needsAuto,
        });
      }

      // Klasifikasi batch via Gemini AI (1 request untuk semua item AUTO), fallback ke kata kunci
      const autoItems = pendingNew.filter((p) => p.needsAuto);
      const aiMap = autoItems.length > 0 ? classifyBatchWithGemini(autoItems) : null;
      const allowedSet = new Set(ALLOWED_CATEGORIES);
      const categorizedBy = aiMap ? "gemini" : "keyword";

      const rowsToAppend = [];
      const rowsByCategory = {};

      for (const p of pendingNew) {
        let category = p.rawCategory;
        if (p.needsAuto) {
          const aiCat = aiMap && aiMap[String(p.idx)] ? String(aiMap[String(p.idx)]).trim() : "";
          category = allowedSet.has(aiCat) ? aiCat : detectCategory(p.productName, p.notes);
        }

        const rowData = [
          p.id,
          p.productName,
          p.originUrl,
          p.imageUrl,
          p.notes,
          category,
          createdAt,
        ];
        rowsToAppend.push(rowData);

        if (!rowsByCategory[category]) rowsByCategory[category] = [];
        rowsByCategory[category].push(rowData);
      }

      if (rowsToAppend.length > 0) {
        sheet
          .getRange(sheet.getLastRow() + 1, 1, rowsToAppend.length, MASTER_HEADERS.length)
          .setValues(rowsToAppend);

        // Otomatis buat tab sheet kategori berbasis formula FILTER (tanpa duplikasi data)
        if (AUTO_CREATE_CATEGORY_SHEETS) {
          for (const catName of Object.keys(rowsByCategory)) {
            ensureCategoryFilterSheet(ss, catName);
          }
        }
      }

      return jsonResponse({
        ok: true,
        added: rowsToAppend.length,
        skipped,
        categories: Object.keys(rowsByCategory),
        categorizedBy,
      });
    }

    // =========================================================================
    // 2. ANGGOTA TIM: Tambah produk + link affiliate milik user ke User_Queues
    // =========================================================================
    if (action === "add_user_queue") {
      const userId = String(body.userId || "").trim().toLowerCase();
      if (!userId) {
        return jsonResponse({ ok: false, error: "userId wajib diisi di Pengaturan ekstensi." });
      }

      const sheet = getOrCreateSheet(ss, USER_QUEUES_SHEET_NAME, USER_QUEUE_HEADERS);
      const lastRow = sheet.getLastRow();

      const existingKeys = new Set();
      if (lastRow >= 2) {
        // B=user_id, C=product_id, E=shopee_link
        const existing = sheet.getRange(2, 2, lastRow - 1, 4).getValues();
        for (const r of existing) {
          const rUser = String(r[0] || "").trim().toLowerCase();
          const rProd = String(r[1] || "").trim();
          const rLink = String(r[3] || "").trim();
          if (rUser === userId) {
            if (rProd) existingKeys.add(`prod:${rProd}`);
            if (rLink) existingKeys.add(`link:${rLink}`);
          }
        }
      }

      const rowsToAppend = [];
      let skipped = 0;
      let seq = lastRow;

      for (const item of items) {
        const productName = String(item.productName || "").trim();
        const shopeeLink = String(item.shopeeLink || "").trim();
        const productId = String(item.productId || "").trim();

        if (!productName || !shopeeLink) {
          skipped++;
          continue;
        }
        if (
          (productId && existingKeys.has(`prod:${productId}`)) ||
          existingKeys.has(`link:${shopeeLink}`)
        ) {
          skipped++;
          continue;
        }

        if (productId) existingKeys.add(`prod:${productId}`);
        existingKeys.add(`link:${shopeeLink}`);
        seq++;

        rowsToAppend.push([
          `Q-${seq}`,
          userId,
          productId || `MANUAL-${seq}`,
          productName,
          shopeeLink,
          String(item.imageUrl || "").trim(),
          String(item.notes || "").trim(),
          String(item.category || "Umum").trim() || "Umum",
          String(item.caption || "").trim(),
          String(item.platforms || "facebook,threads").trim(),
          "pending",
          "",
          "",
          "",
          "",
        ]);
      }

      if (rowsToAppend.length > 0) {
        sheet
          .getRange(sheet.getLastRow() + 1, 1, rowsToAppend.length, USER_QUEUE_HEADERS.length)
          .setValues(rowsToAppend);
      }

      return jsonResponse({ ok: true, added: rowsToAppend.length, skipped });
    }

    // =========================================================================
    // 3. LEGACY SINGLE-USER: Tambah langsung ke Sheet1
    // =========================================================================
    const sheet = getOrCreateSheet(ss, LEGACY_SHEET_NAME, [
      "id",
      "product_name",
      "shopee_link",
      "image_url",
      "notes",
      "caption",
      "platforms",
      "status",
      "posted_at",
      "fb_post_id",
      "threads_post_id",
      "error_log",
    ]);

    const lastRow = sheet.getLastRow();
    const existingLinks = new Set();
    if (lastRow >= 2) {
      const linkValues = sheet.getRange(2, 3, lastRow - 1, 1).getValues();
      for (const row of linkValues) {
        const link = String(row[0] || "").trim();
        if (link) existingLinks.add(link);
      }
    }

    const rowsToAppend = [];
    let skipped = 0;
    let nextId = lastRow;

    for (const item of items) {
      const productName = String(item.productName || "").trim();
      const shopeeLink = String(item.shopeeLink || "").trim();
      if (!productName || !shopeeLink || existingLinks.has(shopeeLink)) {
        skipped++;
        continue;
      }

      existingLinks.add(shopeeLink);
      nextId++;

      rowsToAppend.push([
        String(item.id || `EXT-${nextId}`),
        productName,
        shopeeLink,
        String(item.imageUrl || "").trim(),
        String(item.notes || "").trim(),
        String(item.caption || "").trim(),
        String(item.platforms || "facebook,threads").trim(),
        "pending",
        "",
        "",
        "",
        "",
      ]);
    }

    if (rowsToAppend.length > 0) {
      sheet
        .getRange(sheet.getLastRow() + 1, 1, rowsToAppend.length, 12)
        .setValues(rowsToAppend);
    }

    return jsonResponse({ ok: true, added: rowsToAppend.length, skipped });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

/**
 * Memicu GitHub Actions (`workflow_dispatch`) tepat waktu agar tidak kena delay cron GitHub.
 * Wajib isi di Apps Script -> Project Settings -> Script Properties:
 *   - GITHUB_PAT           : Fine-grained PAT dengan izin Actions (Read and write) pada repo autopost
 *   - GITHUB_AUTOPOST_REPO : (opsional) default "nirwanaz/Shopee-Affiliate-AutoPost"
 */
function triggerGitHubAutoPost() {
  const props = PropertiesService.getScriptProperties();
  const pat = (props.getProperty("GITHUB_PAT") || "").trim();
  const repo = (props.getProperty("GITHUB_AUTOPOST_REPO") || "nirwanaz/Shopee-Affiliate-AutoPost").trim();

  if (!pat) {
    throw new Error("GITHUB_PAT belum diisi di Apps Script -> Project Settings -> Script Properties.");
  }

  // Hemat kuota GitHub Actions: cek dulu apakah ada minimal 1 baris 'pending' di User_Queues
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const queueSheet = ss.getSheetByName(USER_QUEUES_SHEET_NAME);
  let hasPending = false;
  if (queueSheet && queueSheet.getLastRow() >= 2) {
    const statuses = queueSheet.getRange(2, 11, queueSheet.getLastRow() - 1, 1).getValues(); // Kolom K = status
    for (const row of statuses) {
      const s = String(row[0] || "").trim().toLowerCase();
      if (s === "" || s === "pending") {
        hasPending = true;
        break;
      }
    }
  }

  if (!hasPending) {
    Logger.log("[Trigger] Tidak ada antrean 'pending' di User_Queues. Skip trigger GitHub Actions.");
    return;
  }

  const url = `https://api.github.com/repos/${repo}/actions/workflows/autopost.yml/dispatches`;
  const res = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: {
      Authorization: "Bearer " + pat,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    payload: JSON.stringify({
      ref: "main",
      inputs: {
        dry_run: "false",
        check_tokens: "false",
        engagement_only: "false",
      },
    }),
    muteHttpExceptions: true,
  });

  const code = res.getResponseCode();
  if (code !== 204) {
    throw new Error(`Gagal memicu GitHub Actions (HTTP ${code}): ${res.getContentText()}`);
  }
  Logger.log(`[Trigger] Berhasil memicu GitHub Actions (${repo}) pada ${nowWibString()}`);
}

/**
 * Memicu posting konten ORGANIK / ENGAGEMENT (tanpa link jualan) untuk semua akun aktif
 * guna menaikkan reach & monetisasi Facebook Content Monetization.
 */
function triggerGitHubEngagement() {
  const props = PropertiesService.getScriptProperties();
  const pat = (props.getProperty("GITHUB_PAT") || "").trim();
  const repo = (props.getProperty("GITHUB_AUTOPOST_REPO") || "nirwanaz/Shopee-Affiliate-AutoPost").trim();

  if (!pat) {
    throw new Error("GITHUB_PAT belum diisi di Apps Script -> Project Settings -> Script Properties.");
  }

  const url = `https://api.github.com/repos/${repo}/actions/workflows/autopost.yml/dispatches`;
  const res = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: {
      Authorization: "Bearer " + pat,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    payload: JSON.stringify({
      ref: "main",
      inputs: {
        dry_run: "false",
        check_tokens: "false",
        engagement_only: "true",
      },
    }),
    muteHttpExceptions: true,
  });

  const code = res.getResponseCode();
  if (code !== 204) {
    throw new Error(`Gagal memicu Engagement GitHub Actions (HTTP ${code}): ${res.getContentText()}`);
  }
  Logger.log(`[Trigger] Berhasil memicu Engagement Post (${repo}) pada ${nowWibString()}`);
}

/**
 * Jalankan fungsi ini SEKALI di editor Apps Script (pilih setupAutoPostTriggers -> Run)
 * untuk memasang jadwal rasio 70/30 otomatis:
 * - Engagement organik (tanpa link): 08:00 & 16:00 WIB
 * - Affiliate produk: 12:00 & 19:00 WIB
 */
function setupAutoPostTriggers() {
  const existing = ScriptApp.getProjectTriggers();
  for (const t of existing) {
    const fn = t.getHandlerFunction();
    if (fn === "triggerGitHubAutoPost" || fn === "triggerGitHubEngagement") {
      ScriptApp.deleteTrigger(t);
    }
  }

  for (const h of [8, 16]) {
    ScriptApp.newTrigger("triggerGitHubEngagement")
      .timeBased()
      .everyDays(1)
      .atHour(h)
      .inTimezone("Asia/Jakarta")
      .create();
  }
  for (const h of [12, 19]) {
    ScriptApp.newTrigger("triggerGitHubAutoPost")
      .timeBased()
      .everyDays(1)
      .atHour(h)
      .inTimezone("Asia/Jakarta")
      .create();
  }
  Logger.log("Berhasil memasang 4 trigger harian: Engagement (08:00, 16:00) + Affiliate (12:00, 19:00) WIB.");
}
