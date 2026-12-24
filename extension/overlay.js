(() => {
  if (document.getElementById("shopee-affiliate-clipper-root")) return;

  const STORAGE_KEYS = {
    QUEUE: "affiliate_queue_v1",
    SETTINGS: "affiliate_settings_v1",
    ACCOUNTS: "affiliate_accounts_v1",
    UPDATE_CACHE: "affiliate_update_cache_v1",
  };
  const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 jam
  const CUSTOM_LINK_BATCH_SIZE = 5;
  const CURRENT_VERSION =
    (typeof chrome !== "undefined" && chrome.runtime?.getManifest?.()?.version) || "1.1.0";

  function compareVersions(a, b) {
    const pa = String(a || "0").split(".").map((n) => Number.parseInt(n, 10) || 0);
    const pb = String(b || "0").split(".").map((n) => Number.parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const va = pa[i] || 0;
      const vb = pb[i] || 0;
      if (va > vb) return 1;
      if (va < vb) return -1;
    }
    return 0;
  }

  const DEFAULT_CATEGORIES = [
    "Umum",
    "Makanan & Minuman",
    "Gadget & Elektronik",
    "Rumah Tangga & Dapur",
    "Fashion",
    "Skincare & Kecantikan",
    "Ibu & Bayi",
    "Otomotif",
    "Kesehatan & Olahraga",
    "Promo & Event",
  ];

  let activeTab = "curator";
  let capturedItems = [];
  let teamItems = [];
  let queueItems = [];
  let availableCategories = [...DEFAULT_CATEGORIES];
  let accounts = [];
  let settings = {
    webhookUrl: "",
    token: "",
    userId: "seankycookies",
    platforms: "facebook,threads",
  };
  let extractorModulePromise = null;

  function getExtractor() {
    if (!extractorModulePromise) {
      extractorModulePromise = import(chrome.runtime.getURL("extractor.js"));
    }
    return extractorModulePromise;
  }

  function formatTypeLabel(itemType) {
    switch (itemType) {
      case "shop":
        return "Toko XTRA";
      case "promo":
        return "Promo Shopee";
      case "campaign":
        return "Event";
      default:
        return "Produk";
    }
  }

  function isCustomLinkEligible(url) {
    if (!url) return false;
    return /^https?:\/\/(www\.)?shopee\.co\.id\//i.test(url);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const hostEl = document.createElement("div");
  hostEl.id = "shopee-affiliate-clipper-root";
  hostEl.style.all = "initial";
  hostEl.style.position = "fixed";
  hostEl.style.zIndex = "2147483647";
  document.documentElement.appendChild(hostEl);

  const shadow = hostEl.attachShadow({ mode: "open" });

  shadow.innerHTML = `
    <style>
      * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }

      .fab {
        position: fixed;
        right: 20px;
        bottom: 20px;
        display: flex;
        align-items: center;
        gap: 8px;
        background: #ee4d2d;
        color: #ffffff;
        border: none;
        border-radius: 999px;
        padding: 10px 16px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 6px 20px rgba(238, 77, 45, 0.38);
      }
      .fab-badge {
        background: rgba(255, 255, 255, 0.25);
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 11px;
      }

      .drawer {
        position: fixed;
        top: 12px;
        right: 12px;
        bottom: 12px;
        width: 420px;
        max-width: calc(100vw - 24px);
        background: #f9fafb;
        color: #1f2937;
        border: 1px solid #e5e7eb;
        border-radius: 12px;
        box-shadow: 0 14px 40px rgba(0, 0, 0, 0.22);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        font-size: 13px;
      }
      .hidden { display: none !important; }

      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 11px 14px;
        background: #ee4d2d;
        color: #ffffff;
      }
      .header h2 { margin: 0; font-size: 14px; font-weight: 700; }
      .header-sub { margin: 4px 0 0; font-size: 11px; opacity: 0.95; display: flex; align-items: center; gap: 6px; }
      .header-account-select {
        width: auto;
        max-width: 170px;
        padding: 2px 6px;
        font-size: 11px;
        font-weight: 600;
        border-radius: 4px;
        border: 1px solid rgba(255,255,255,0.4);
        background: rgba(255,255,255,0.18);
        color: #ffffff;
        cursor: pointer;
      }
      .header-account-select option { color: #111827; background: #ffffff; }
      .header-right { display: flex; align-items: center; gap: 8px; }
      .close-btn {
        background: rgba(255, 255, 255, 0.2);
        color: #ffffff;
        border: none;
        border-radius: 6px;
        width: 26px;
        height: 26px;
        font-size: 15px;
        font-weight: 700;
        cursor: pointer;
        line-height: 1;
      }

      .tabs {
        display: flex;
        background: #ffffff;
        border-bottom: 1px solid #e5e7eb;
      }
      .tab {
        flex: 1;
        padding: 9px 4px;
        border: none;
        background: transparent;
        cursor: pointer;
        font-size: 11.5px;
        font-weight: 600;
        color: #6b7280;
        border-bottom: 2px solid transparent;
      }
      .tab.active { color: #ee4d2d; border-bottom-color: #ee4d2d; }

      .status-banner {
        margin: 8px 12px 0;
        padding: 8px 10px;
        border-radius: 6px;
        font-size: 12px;
        line-height: 1.4;
      }
      .status-banner.info { background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; }
      .status-banner.success { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
      .status-banner.error { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }

      .update-banner {
        margin: 8px 12px 0;
        padding: 8px 10px;
        border-radius: 6px;
        background: #fef3c7;
        color: #92400e;
        border: 1px solid #fcd34d;
        font-size: 11.5px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .update-banner a {
        color: #b45309;
        font-weight: 700;
        text-decoration: underline;
        white-space: nowrap;
      }
      .fab-update-dot {
        background: #facc15;
        color: #78350f;
        padding: 2px 6px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 800;
      }

      .panel {
        display: none;
        flex: 1;
        overflow-y: auto;
        padding: 10px 12px 12px;
      }
      .panel.active { display: flex; flex-direction: column; gap: 10px; }

      .card {
        background: #ffffff;
        border: 1px solid #e5e7eb;
        border-radius: 8px;
        padding: 10px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .section-title { font-weight: 700; font-size: 12px; color: #111827; }
      .hint { margin: 0; font-size: 11.5px; color: #4b5563; line-height: 1.45; }

      .toolbar { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
      .row { display: flex; align-items: center; }
      .gap-xs { gap: 6px; }
      .gap-sm { gap: 8px; }
      .flex-1 { flex: 1; }
      .checkbox-label { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; cursor: pointer; }

      .btn {
        border: none;
        border-radius: 6px;
        padding: 8px 10px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .btn:disabled { opacity: 0.55; cursor: not-allowed; }
      .btn-full { width: 100%; }
      .btn-sm { padding: 6px 10px; font-size: 11.5px; }
      .btn-xs { padding: 4px 8px; font-size: 11px; }
      .btn-primary { background: #ee4d2d; color: #ffffff; }
      .btn-success { background: #059669; color: #ffffff; }
      .btn-indigo { background: #4f46e5; color: #ffffff; }
      .btn-secondary { background: #e5e7eb; color: #1f2937; }
      .btn-danger { background: #fee2e2; color: #b91c1c; }

      select, textarea, input[type="text"], input[type="url"], input[type="password"] {
        width: 100%;
        padding: 7px 8px;
        border: 1px solid #d1d5db;
        border-radius: 6px;
        font-size: 12px;
        color: #111827;
        background: #ffffff;
      }
      select:focus, textarea:focus, input:focus { outline: none; border-color: #ee4d2d; }

      .form-stack label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12px;
        font-weight: 600;
        color: #374151;
      }

      .item-list { display: flex; flex-direction: column; gap: 8px; }
      .item-card {
        display: flex;
        gap: 8px;
        background: #ffffff;
        border: 1px solid #e5e7eb;
        border-radius: 8px;
        padding: 8px;
        align-items: flex-start;
      }
      .item-thumb {
        width: 48px;
        height: 48px;
        border-radius: 6px;
        object-fit: cover;
        background: #f3f4f6;
        flex-shrink: 0;
      }
      .item-body {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .item-title {
        font-weight: 600;
        font-size: 12px;
        color: #111827;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .item-meta {
        font-size: 11px;
        color: #6b7280;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .pill {
        display: inline-block;
        font-size: 10px;
        font-weight: 600;
        padding: 2px 6px;
        border-radius: 4px;
      }
      .pill-type { background: #e0e7ff; color: #3730a3; }
      .pill-cat { background: #f3e8ff; color: #6b21a8; }
      .pill-ready { background: #d1fae5; color: #065f46; }
      .pill-warn { background: #fef3c7; color: #92400e; }
      .pill-comm { background: #dcfce7; color: #166534; font-weight: 700; }
      .pill-top { background: #ffedd5; color: #c2410c; font-weight: 700; }
      .pill-metric { background: #f3f4f6; color: #374151; }
      .kpi-strip {
        display: flex;
        justify-content: space-between;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 6px;
        padding: 6px 8px;
        font-size: 11px;
        color: #334155;
      }
      .kpi-strip b { color: #0f172a; }
      .metric-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }

      .sticky-footer {
        padding: 10px 12px;
        background: #ffffff;
        border-top: 1px solid #e5e7eb;
      }
      .empty-state {
        text-align: center;
        padding: 22px 12px;
        color: #6b7280;
        font-size: 12px;
      }
    </style>

    <button id="fab" class="fab" title="Buka Shopee Batch Clipper">
      <span>Shopee Clipper</span>
      <span id="fab-badge" class="fab-badge">0</span>
      <span id="fab-update-dot" class="fab-update-dot hidden">Update!</span>
    </button>

    <aside id="drawer" class="drawer hidden">
      <div class="header">
        <div>
          <h2>Shopee Batch Clipper <span style="font-weight:400;font-size:11px;opacity:0.85;">v${escapeHtml(CURRENT_VERSION)}</span></h2>
          <div class="header-sub">
            <span>Akun:</span>
            <select id="header-account-select" class="header-account-select" title="Ganti akun aktif"></select>
          </div>
        </div>
        <div class="header-right">
          <span id="header-badge" class="fab-badge">0 antrean</span>
          <button id="btn-close" class="close-btn" title="Tutup panel">×</button>
        </div>
      </div>

      <div class="tabs">
        <button class="tab active" data-tab="curator">1. Kurator</button>
        <button class="tab" data-tab="team">2. Ambil Tim</button>
        <button class="tab" data-tab="queue">3. Antrean</button>
        <button class="tab" data-tab="settings">Setting</button>
      </div>

      <div id="update-banner" class="update-banner hidden">
        <span id="update-text">Tersedia versi baru!</span>
        <a id="update-link" href="#" target="_blank" rel="noopener noreferrer" class="hidden">Download</a>
      </div>

      <div id="status-banner" class="status-banner hidden"></div>

      <!-- TAB 1: KURATOR -->
      <section id="panel-curator" class="panel active">
        <div class="card">
          <div class="section-title">Tangkap Produk ke Katalog Bersama</div>
          <p class="hint">
            Pilih kategori lalu tangkap produk/toko/promo di layar. Kurator bisa kirim langsung ke <b>Master_Products</b> agar anggota tim tinggal ambil.
          </p>
          <div class="row gap-xs">
            <select id="curator-category" class="flex-1"></select>
            <input type="text" id="curator-category-custom" class="flex-1" placeholder="Atau ketik kategori baru..." />
          </div>
          <button id="btn-capture" class="btn btn-primary btn-full">
            Tangkap Halaman Ini
          </button>
        </div>

        <div id="research-bar" class="card hidden">
          <div class="section-title">Filter &amp; Sortir Riset Produk</div>
          <div class="row gap-xs">
            <select id="filter-sort" class="flex-1" title="Urutkan produk">
              <option value="score">Urut: Skor Terbaik</option>
              <option value="comm_rp">Urut: Rp/Jual Tertinggi</option>
              <option value="comm_pct">Urut: Komisi % Tertinggi</option>
              <option value="sold">Urut: Terjual Terbanyak</option>
              <option value="rating">Urut: Rating Tertinggi</option>
            </select>
            <select id="filter-min-comm" class="flex-1" title="Minimal Rp/Penjualan">
              <option value="0">Min Rp/Jual: Semua</option>
              <option value="3000">≥ Rp3.000</option>
              <option value="5000">≥ Rp5.000</option>
              <option value="10000">≥ Rp10.000</option>
              <option value="20000">≥ Rp20.000</option>
            </select>
            <select id="filter-min-rating" style="width:92px;" title="Minimal Rating">
              <option value="0">Rating: All</option>
              <option value="4.7">≥ ★4.7</option>
              <option value="4.8">≥ ★4.8</option>
              <option value="4.9">≥ ★4.9</option>
            </select>
          </div>
          <div id="kpi-strip" class="kpi-strip">
            <span>Lolos: <b id="kpi-pass">0/0</b></span>
            <span>Rata2 Rp/Jual: <b id="kpi-avg-comm">Rp0</b></span>
          </div>
        </div>

        <div id="capture-toolbar" class="toolbar hidden">
          <label class="checkbox-label">
            <input type="checkbox" id="chk-select-all" checked />
            <span>Pilih (<span id="capture-count">0</span>)</span>
          </label>
          <div class="row gap-xs">
            <button id="btn-send-master" class="btn btn-indigo btn-xs">
              Kirim ke Master
            </button>
            <button id="btn-add-selected" class="btn btn-success btn-xs">
              + Antrean Lokal
            </button>
          </div>
        </div>

        <div id="capture-list" class="item-list"></div>
      </section>

      <!-- TAB 2: AMBIL TIM (ANGGOTA TIM) -->
      <section id="panel-team" class="panel">
        <div class="card">
          <div class="section-title">Alur Cepat Anggota Tim (15 Detik)</div>
          <p class="hint">
            Tarik produk baru dari <b>Master_Products</b> yang belum pernah Anda ambil, ubah URL di <b>Link Khusus</b> Shopee, lalu kirim ke <b>User_Queues</b> Anda.
          </p>
          <div class="row gap-xs">
            <select id="team-category-filter" class="flex-1">
              <option value="all">Semua Kategori</option>
            </select>
            <button id="btn-fetch-master" class="btn btn-indigo btn-sm">
              1. Tarik Master
            </button>
          </div>
          <button id="btn-team-copy-urls" class="btn btn-secondary btn-sm btn-full">
            2. Salin 5 URL Berikutnya (sisa <span id="team-url-count">0</span>)
          </button>
          <textarea
            id="team-links-input"
            rows="3"
            placeholder="3. Paste hasil link s.shopee.co.id/... dari Link Khusus Shopee (1 per baris)"
          ></textarea>
          <button id="btn-team-apply-links" class="btn btn-primary btn-sm btn-full">
            3. Pasangkan Link ke Daftar
          </button>
        </div>

        <div class="toolbar">
          <span class="hint">Siap dikirim ke antrean Anda: <b id="team-ready-count">0</b></span>
        </div>

        <div id="team-list" class="item-list"></div>
      </section>

      <!-- TAB 3: ANTREAN LOKAL -->
      <section id="panel-queue" class="panel">
        <div class="card">
          <div class="section-title">Antrean Lokal &amp; Tautan Massal</div>
          <button id="btn-copy-urls" class="btn btn-secondary btn-sm btn-full">
            1. Salin 5 URL Berikutnya (sisa <span id="need-link-count">0</span>)
          </button>
          <textarea
            id="mass-links-input"
            rows="3"
            placeholder="2. Paste link s.shopee.co.id/... di sini (1 link per baris)"
          ></textarea>
          <button id="btn-apply-links" class="btn btn-primary btn-sm btn-full">
            2. Pasangkan Link ke Antrean
          </button>
        </div>

        <div class="toolbar">
          <span class="hint">Siap kirim: <b id="ready-count">0</b></span>
          <div class="row gap-xs">
            <button id="btn-export-csv" class="btn btn-secondary btn-xs">CSV</button>
            <button id="btn-clear-queue" class="btn btn-danger btn-xs">Hapus Semua</button>
          </div>
        </div>

        <div id="queue-list" class="item-list"></div>
      </section>

      <!-- TAB 4: PENGATURAN & MULTI-AKUN -->
      <section id="panel-settings" class="panel">
        <div class="card form-stack">
          <div class="section-title">1. Koneksi Google Sheets (Server)</div>
          <label>
            <span>Google Apps Script Webhook URL</span>
            <input type="url" id="setting-webhook" placeholder="https://script.google.com/macros/s/.../exec" />
          </label>
          <label>
            <span>Secret Token (sama dengan Script Properties)</span>
            <input type="password" id="setting-token" placeholder="Token rahasia tim" />
          </label>
          <div class="row gap-sm">
            <button id="btn-save-settings" class="btn btn-primary flex-1">Simpan Koneksi</button>
            <button id="btn-test-webhook" class="btn btn-secondary flex-1">Tes Koneksi</button>
          </div>
        </div>

        <div class="card form-stack">
          <div class="toolbar">
            <div class="section-title">2. Kelola Multi-Akun Medsos</div>
            <div class="row gap-xs">
              <button id="btn-account-new" class="btn btn-indigo btn-xs">+ Akun Baru</button>
              <button id="btn-account-del" class="btn btn-danger btn-xs">Hapus</button>
            </div>
          </div>
          <p class="hint">
            1 anggota tim bisa punya banyak akun (mis. <b>budi_gadget</b>, <b>budi_rumah</b>). Token dienkripsi otomatis saat disimpan ke <b>Users_Config</b> — tidak perlu ubah GitHub Secrets.
          </p>
          <label>
            <span>Pilih Akun untuk Diedit</span>
            <select id="account-selector"></select>
          </label>
          <label>
            <span>Account ID (unik, huruf kecil/angka/_/-)</span>
            <input type="text" id="acc-id" placeholder="mis: seankycookies_gadget" />
          </label>
          <div class="row gap-xs">
            <label class="flex-1">
              <span>Nama Pemilik / Tim</span>
              <input type="text" id="acc-owner" placeholder="mis: seankycookies" />
            </label>
            <label class="flex-1">
              <span>Nama Tampilan</span>
              <input type="text" id="acc-display" placeholder="mis: Trek Java Gadget" />
            </label>
          </div>
          <label>
            <span>Gaya Bahasa Caption AI (Tone)</span>
            <input type="text" id="acc-tone" placeholder="Santai & informatif seperti teman merekomendasikan barang" />
          </label>
          <label>
            <span>Platform Default</span>
            <input type="text" id="setting-platforms" value="facebook,threads" placeholder="facebook,threads" />
          </label>
          <label>
            <span>Facebook Page ID</span>
            <input type="text" id="acc-fb-id" placeholder="496730820199999" />
          </label>
          <label>
            <span>Facebook Page Access Token (kosongkan jika tidak diubah)</span>
            <input type="password" id="acc-fb-token" placeholder="EAA..." />
          </label>
          <label>
            <span>Threads User ID</span>
            <input type="text" id="acc-threads-id" placeholder="29904715132468010" />
          </label>
          <label>
            <span>Threads Access Token (kosongkan jika tidak diubah)</span>
            <input type="password" id="acc-threads-token" placeholder="THAA..." />
          </label>
          <label class="checkbox-label">
            <input type="checkbox" id="acc-active" checked />
            <span>Aktifkan akun ini di jadwal auto-post</span>
          </label>
          <div class="row gap-sm">
            <button id="btn-check-tokens" class="btn btn-secondary flex-1">
              Cek Token &amp; Auto-Isi ID
            </button>
            <button id="btn-sync-account" class="btn btn-success flex-1">
              Simpan &amp; Sinkronkan
            </button>
          </div>
        </div>
      </section>

      <div id="team-footer" class="sticky-footer hidden">
        <button id="btn-team-send" class="btn btn-success btn-full">
          4. Kirim ke Antrean Saya (User_Queues)
        </button>
      </div>

      <div id="queue-footer" class="sticky-footer hidden">
        <button id="btn-send-sheets" class="btn btn-success btn-full">
          Kirim ke Antrean Saya (User_Queues)
        </button>
      </div>
    </aside>
  `;

  const $ = (sel) => shadow.querySelector(sel);
  const $$ = (sel) => shadow.querySelectorAll(sel);

  const els = {
    fab: $("#fab"),
    fabBadge: $("#fab-badge"),
    fabUpdateDot: $("#fab-update-dot"),
    drawer: $("#drawer"),
    headerAccountSelect: $("#header-account-select"),
    headerBadge: $("#header-badge"),
    btnClose: $("#btn-close"),
    tabs: $$(".tab"),
    panels: {
      curator: $("#panel-curator"),
      team: $("#panel-team"),
      queue: $("#panel-queue"),
      settings: $("#panel-settings"),
    },
    updateBanner: $("#update-banner"),
    updateText: $("#update-text"),
    updateLink: $("#update-link"),
    statusBanner: $("#status-banner"),

    curatorCategory: $("#curator-category"),
    curatorCategoryCustom: $("#curator-category-custom"),
    btnCapture: $("#btn-capture"),
    researchBar: $("#research-bar"),
    filterSort: $("#filter-sort"),
    filterMinComm: $("#filter-min-comm"),
    filterMinRating: $("#filter-min-rating"),
    kpiPass: $("#kpi-pass"),
    kpiAvgComm: $("#kpi-avg-comm"),
    captureToolbar: $("#capture-toolbar"),
    chkSelectAll: $("#chk-select-all"),
    captureCount: $("#capture-count"),
    btnSendMaster: $("#btn-send-master"),
    btnAddSelected: $("#btn-add-selected"),
    captureList: $("#capture-list"),

    teamCategoryFilter: $("#team-category-filter"),
    btnFetchMaster: $("#btn-fetch-master"),
    btnTeamCopyUrls: $("#btn-team-copy-urls"),
    teamUrlCount: $("#team-url-count"),
    teamLinksInput: $("#team-links-input"),
    btnTeamApplyLinks: $("#btn-team-apply-links"),
    teamReadyCount: $("#team-ready-count"),
    teamList: $("#team-list"),
    teamFooter: $("#team-footer"),
    btnTeamSend: $("#btn-team-send"),

    btnCopyUrls: $("#btn-copy-urls"),
    needLinkCount: $("#need-link-count"),
    massLinksInput: $("#mass-links-input"),
    btnApplyLinks: $("#btn-apply-links"),
    readyCount: $("#ready-count"),
    btnExportCsv: $("#btn-export-csv"),
    btnClearQueue: $("#btn-clear-queue"),
    queueList: $("#queue-list"),
    queueFooter: $("#queue-footer"),
    btnSendSheets: $("#btn-send-sheets"),

    settingWebhook: $("#setting-webhook"),
    settingToken: $("#setting-token"),
    settingPlatforms: $("#setting-platforms"),
    btnSaveSettings: $("#btn-save-settings"),
    btnTestWebhook: $("#btn-test-webhook"),

    accountSelector: $("#account-selector"),
    btnAccountNew: $("#btn-account-new"),
    btnAccountDel: $("#btn-account-del"),
    accId: $("#acc-id"),
    accOwner: $("#acc-owner"),
    accDisplay: $("#acc-display"),
    accTone: $("#acc-tone"),
    accFbId: $("#acc-fb-id"),
    accFbToken: $("#acc-fb-token"),
    accThreadsId: $("#acc-threads-id"),
    accThreadsToken: $("#acc-threads-token"),
    accActive: $("#acc-active"),
    btnCheckTokens: $("#btn-check-tokens"),
    btnSyncAccount: $("#btn-sync-account"),
  };

  function showStatus(message, type = "info") {
    els.statusBanner.textContent = message;
    els.statusBanner.className = `status-banner ${type}`;
  }

  function clearStatus() {
    els.statusBanner.className = "status-banner hidden";
  }

  function setDrawerOpen(open) {
    els.drawer.classList.toggle("hidden", !open);
    els.fab.classList.toggle("hidden", open);
  }

  function switchTab(tabName) {
    activeTab = tabName;
    els.tabs.forEach((t) => t.classList.toggle("active", t.dataset.tab === tabName));
    Object.entries(els.panels).forEach(([key, panel]) => {
      panel.classList.toggle("active", key === tabName);
    });
    els.teamFooter.classList.toggle("hidden", tabName !== "team");
    els.queueFooter.classList.toggle("hidden", tabName !== "queue");
  }

  function bindImageFallbacks(container) {
    container.querySelectorAll("img.item-thumb").forEach((img) => {
      img.addEventListener("error", () => {
        img.style.visibility = "hidden";
      });
    });
  }

  function renderCategoryOptions(extraCategories = []) {
    const merged = Array.from(new Set([...DEFAULT_CATEGORIES, ...availableCategories, ...extraCategories]));
    availableCategories = merged;

    const prevCurator = els.curatorCategory.value || "AUTO";
    els.curatorCategory.innerHTML = [
      `<option value="AUTO">Auto (Deteksi Otomatis)</option>`,
      ...merged.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`),
    ].join("");
    els.curatorCategory.value =
      prevCurator === "AUTO" || merged.includes(prevCurator) ? prevCurator : "AUTO";

    const prevTeam = els.teamCategoryFilter.value || "all";
    els.teamCategoryFilter.innerHTML = [
      `<option value="all">Semua Kategori</option>`,
      ...merged.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`),
    ].join("");
    els.teamCategoryFilter.value = prevTeam;
  }

  function getSelectedCuratorCategory() {
    const custom = els.curatorCategoryCustom.value.trim();
    if (custom) return custom;
    return els.curatorCategory.value || "AUTO";
  }

  function isExtensionContextValid() {
    return Boolean(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id);
  }

  function handleContextError(err) {
    const msg = err && err.message ? err.message : String(err);
    if (/context invalidated/i.test(msg) || !isExtensionContextValid()) {
      showStatus("Ekstensi baru di-reload. Silakan refresh halaman (F5) terlebih dahulu.", "error");
      return true;
    }
    return false;
  }

  function applyUpdateInfo(info) {
    if (!info || !info.latestVersion) return;
    const hasUpdate = compareVersions(info.latestVersion, CURRENT_VERSION) > 0;
    els.fabUpdateDot.classList.toggle("hidden", !hasUpdate);
    els.updateBanner.classList.toggle("hidden", !hasUpdate);
    if (!hasUpdate) return;

    const notePart = info.updateNotes ? ` — ${info.updateNotes}` : "";
    els.updateText.textContent = `Versi baru v${info.latestVersion} tersedia${notePart}`;
    if (info.downloadUrl && /^https?:\/\//i.test(info.downloadUrl)) {
      els.updateLink.href = info.downloadUrl;
      els.updateLink.classList.remove("hidden");
    } else {
      els.updateLink.classList.add("hidden");
    }
  }

  async function checkForUpdateQuietly(force = false) {
    if (!isExtensionContextValid()) return;
    try {
      const cached = (await chrome.storage.local.get([STORAGE_KEYS.UPDATE_CACHE]))[
        STORAGE_KEYS.UPDATE_CACHE
      ];
      if (!force && cached && Date.now() - (cached.checkedAt || 0) < UPDATE_CHECK_INTERVAL_MS) {
        applyUpdateInfo(cached);
        return;
      }

      // Prioritas 1: Cek rilis terbaru langsung dari GitHub Releases publik
      const ghRes = await chrome.runtime.sendMessage({ type: "CHECK_GITHUB_UPDATE" });
      if (ghRes?.ok && ghRes.data?.latestVersion) {
        const info = {
          latestVersion: ghRes.data.latestVersion,
          downloadUrl: ghRes.data.downloadUrl || "",
          updateNotes: ghRes.data.updateNotes || "",
          checkedAt: Date.now(),
        };
        await chrome.storage.local.set({ [STORAGE_KEYS.UPDATE_CACHE]: info });
        applyUpdateInfo(info);
        return;
      }

      // Fallback: Cek lewat Apps Script jika belum ada GitHub Release
      if (!settings.webhookUrl || !settings.token) return;
      const response = await chrome.runtime.sendMessage({
        type: "TEST_WEBHOOK",
        webhookUrl: settings.webhookUrl,
        token: settings.token,
      });
      if (response?.ok && response.data) {
        const info = {
          latestVersion: response.data.latestVersion || CURRENT_VERSION,
          downloadUrl: response.data.downloadUrl || "",
          updateNotes: response.data.updateNotes || "",
          checkedAt: Date.now(),
        };
        await chrome.storage.local.set({ [STORAGE_KEYS.UPDATE_CACHE]: info });
        applyUpdateInfo(info);
      }
    } catch {
      // Cek update bersifat opsional; abaikan jika gagal
    }
  }

  function ensureDefaultAccount() {
    if (!Array.isArray(accounts) || accounts.length === 0) {
      const fallbackId = (settings.userId || "seankycookies").toLowerCase();
      accounts = [
        {
          accountId: fallbackId,
          ownerName: fallbackId,
          displayName: fallbackId,
          tone: "",
          platforms: settings.platforms || "facebook,threads",
          fbPageId: "",
          threadsUserId: "",
          active: true,
        },
      ];
    }
    if (!accounts.some((a) => a.accountId === settings.userId)) {
      settings.userId = accounts[0].accountId;
    }
  }

  function fillAccountForm(account) {
    if (!account) return;
    els.accId.value = account.accountId || "";
    els.accOwner.value = account.ownerName || "";
    els.accDisplay.value = account.displayName || "";
    els.accTone.value = account.tone || "";
    els.settingPlatforms.value = account.platforms || settings.platforms || "facebook,threads";
    els.accFbId.value = account.fbPageId || "";
    els.accFbToken.value = "";
    els.accThreadsId.value = account.threadsUserId || "";
    els.accThreadsToken.value = "";
    els.accActive.checked = account.active !== false;
  }

  function renderAccountControls() {
    ensureDefaultAccount();
    const optionsHtml = accounts
      .map((a) => {
        const label =
          a.displayName && a.displayName !== a.accountId
            ? `${a.displayName} (${a.accountId})`
            : a.accountId;
        return `<option value="${escapeHtml(a.accountId)}">${escapeHtml(label)}</option>`;
      })
      .join("");

    els.headerAccountSelect.innerHTML = optionsHtml;
    els.headerAccountSelect.value = settings.userId;

    els.accountSelector.innerHTML = optionsHtml;
    els.accountSelector.value = settings.userId;

    const current = accounts.find((a) => a.accountId === settings.userId) || accounts[0];
    fillAccountForm(current);
  }

  async function persistAccountsAndSettings() {
    if (!isExtensionContextValid()) return;
    await chrome.storage.local.set({
      [STORAGE_KEYS.ACCOUNTS]: accounts,
      [STORAGE_KEYS.SETTINGS]: settings,
    });
  }

  async function loadState() {
    if (!isExtensionContextValid()) return;
    try {
      const data = await chrome.storage.local.get([
        STORAGE_KEYS.QUEUE,
        STORAGE_KEYS.SETTINGS,
        STORAGE_KEYS.ACCOUNTS,
        STORAGE_KEYS.UPDATE_CACHE,
      ]);
      queueItems = Array.isArray(data[STORAGE_KEYS.QUEUE]) ? data[STORAGE_KEYS.QUEUE] : [];
      if (data[STORAGE_KEYS.SETTINGS]) {
        settings = { ...settings, ...data[STORAGE_KEYS.SETTINGS] };
      }
      accounts = Array.isArray(data[STORAGE_KEYS.ACCOUNTS]) ? data[STORAGE_KEYS.ACCOUNTS] : [];
      els.settingWebhook.value = settings.webhookUrl || "";
      els.settingToken.value = settings.token || "";
      renderAccountControls();
      renderQueue();
      if (data[STORAGE_KEYS.UPDATE_CACHE]) {
        applyUpdateInfo(data[STORAGE_KEYS.UPDATE_CACHE]);
      }
      checkForUpdateQuietly(false);
    } catch (err) {
      handleContextError(err);
    }
  }

  async function saveQueue() {
    if (!isExtensionContextValid()) {
      showStatus("Ekstensi baru di-reload. Silakan refresh halaman (F5) terlebih dahulu.", "error");
      return;
    }
    try {
      await chrome.storage.local.set({ [STORAGE_KEYS.QUEUE]: queueItems });
      renderQueue();
    } catch (err) {
      if (!handleContextError(err)) {
        showStatus(`Gagal menyimpan antrean: ${err.message}`, "error");
      }
    }
  }

  function formatRupiah(n) {
    const val = Math.round(Number(n) || 0);
    return "Rp" + val.toLocaleString("id-ID");
  }

  function getFilteredCapturedIndices() {
    const minComm = Number(els.filterMinComm?.value || 0) || 0;
    const minRating = Number(els.filterMinRating?.value || 0) || 0;
    const sortBy = els.filterSort?.value || "score";

    const indices = [];
    for (let i = 0; i < capturedItems.length; i++) {
      const item = capturedItems[i];
      if (minComm > 0 && (item.commissionRp || 0) < minComm) continue;
      if (minRating > 0 && item.rating > 0 && item.rating < minRating) continue;
      if (minRating > 0 && !item.rating) continue;
      indices.push(i);
    }

    indices.sort((a, b) => {
      const ia = capturedItems[a];
      const ib = capturedItems[b];
      switch (sortBy) {
        case "comm_rp":
          return (ib.commissionRp || 0) - (ia.commissionRp || 0);
        case "comm_pct":
          return (ib.commissionPct || 0) - (ia.commissionPct || 0);
        case "sold":
          return (ib.soldTotal || 0) - (ia.soldTotal || 0);
        case "rating":
          return (ib.rating || 0) - (ia.rating || 0);
        default:
          return (ib.score || 0) - (ia.score || 0);
      }
    });

    return indices;
  }

  function renderCaptured() {
    const hasItems = capturedItems.length > 0;
    els.researchBar.classList.toggle("hidden", !hasItems);
    els.captureToolbar.classList.toggle("hidden", !hasItems);

    if (!hasItems) {
      els.captureCount.textContent = "0";
      els.captureList.innerHTML = `<div class="empty-state">Belum ada item ditangkap. Klik "Tangkap Halaman Ini".</div>`;
      return;
    }

    const visibleIndices = getFilteredCapturedIndices();
    els.captureCount.textContent = String(visibleIndices.length);
    els.kpiPass.textContent = `${visibleIndices.length}/${capturedItems.length}`;

    const withComm = visibleIndices
      .map((i) => capturedItems[i].commissionRp || 0)
      .filter((v) => v > 0);
    const avgComm =
      withComm.length > 0
        ? Math.round(withComm.reduce((sum, v) => sum + v, 0) / withComm.length)
        : 0;
    els.kpiAvgComm.textContent = formatRupiah(avgComm);

    if (visibleIndices.length === 0) {
      els.captureList.innerHTML = `<div class="empty-state">Tidak ada produk yang lolos filter. Turunkan batas Min Rp/Jual atau Rating di atas.</div>`;
      return;
    }

    // Tandai Top 3 berdasarkan skor tertinggi
    const topSet = new Set(
      [...visibleIndices]
        .filter((i) => (capturedItems[i].score || 0) > 0)
        .sort((a, b) => (capturedItems[b].score || 0) - (capturedItems[a].score || 0))
        .slice(0, 3)
    );

    els.captureList.innerHTML = visibleIndices
      .map((idx) => {
        const item = capturedItems[idx];
        const isTop = topSet.has(idx);
        const metricBadges = [];
        if (item.commissionRp > 0) {
          const pctPart = item.commissionPct > 0 ? ` (${item.commissionPct}%)` : "";
          metricBadges.push(
            `<span class="pill pill-comm">+${escapeHtml(formatRupiah(item.commissionRp))}/jual${escapeHtml(pctPart)}</span>`
          );
        } else if (item.commissionPct > 0) {
          metricBadges.push(`<span class="pill pill-comm">Komisi ${escapeHtml(item.commissionPct)}%</span>`);
        }
        if (item.rating > 0) {
          metricBadges.push(`<span class="pill pill-metric">★ ${escapeHtml(item.rating)}</span>`);
        }
        if (item.ageMonths > 0) {
          metricBadges.push(`<span class="pill pill-metric">${escapeHtml(item.ageMonths)} bln</span>`);
        }
        if (item.momentumPct > 0) {
          metricBadges.push(`<span class="pill pill-metric">Momentum ${escapeHtml(item.momentumPct)}%</span>`);
        }

        return `
        <div class="item-card">
          <input type="checkbox" class="capture-chk" data-index="${idx}" ${item.selected ? "checked" : ""} />
          <img class="item-thumb" src="${escapeHtml(item.imageUrl)}" alt="" />
          <div class="item-body">
            <div class="row gap-xs" style="flex-wrap:wrap;">
              ${isTop ? `<span class="pill pill-top">🔥 Top</span>` : ""}
              <span class="pill pill-type">${escapeHtml(formatTypeLabel(item.itemType))}</span>
              <span class="pill pill-cat">${escapeHtml(item.category || getSelectedCuratorCategory())}</span>
            </div>
            <div class="item-title">${escapeHtml(item.productName)}</div>
            ${metricBadges.length > 0 ? `<div class="metric-row">${metricBadges.join("")}</div>` : ""}
            ${item.notes ? `<div class="item-meta">${escapeHtml(item.notes)}</div>` : ""}
          </div>
        </div>`;
      })
      .join("");

    bindImageFallbacks(els.captureList);

    els.captureList.querySelectorAll(".capture-chk").forEach((chk) => {
      chk.addEventListener("change", (e) => {
        const idx = Number(e.target.dataset.index);
        capturedItems[idx].selected = e.target.checked;
      });
    });
  }

  function renderTeamList() {
    const ready = teamItems.filter((i) => i.shopeeLink && i.shopeeLink.trim());
    const needUrl = teamItems.filter(
      (i) => (!i.shopeeLink || !i.shopeeLink.trim()) && isCustomLinkEligible(i.originUrl)
    );

    els.teamReadyCount.textContent = String(ready.length);
    els.teamUrlCount.textContent = String(needUrl.length);
    els.btnTeamSend.disabled = ready.length === 0;

    if (teamItems.length === 0) {
      els.teamList.innerHTML = `<div class="empty-state">Klik "1. Tarik Master" untuk mengambil produk baru dari kurator.</div>`;
      return;
    }

    els.teamList.innerHTML = teamItems
      .map((item, idx) => {
        const isReady = Boolean(item.shopeeLink && item.shopeeLink.trim());
        return `
        <div class="item-card">
          <img class="item-thumb" src="${escapeHtml(item.imageUrl)}" alt="" />
          <div class="item-body">
            <div class="row" style="justify-content: space-between; gap: 6px;">
              <div class="row gap-xs">
                <span class="pill pill-cat">${escapeHtml(item.category || "Umum")}</span>
                <span class="pill ${isReady ? "pill-ready" : "pill-warn"}">
                  ${isReady ? "Siap Kirim" : "Butuh Link Anda"}
                </span>
              </div>
              <button class="btn btn-danger btn-xs btn-team-del" data-index="${idx}">Lewati</button>
            </div>
            <div class="item-title">${escapeHtml(item.productName)}</div>
            <div class="row gap-xs">
              <input type="url" class="t-link flex-1" data-index="${idx}" value="${escapeHtml(item.shopeeLink || "")}" placeholder="Paste link s.shopee.co.id/... Anda" />
              <button class="btn btn-secondary btn-xs btn-team-paste" data-index="${idx}">Tempel</button>
            </div>
          </div>
        </div>`;
      })
      .join("");

    bindImageFallbacks(els.teamList);

    els.teamList.querySelectorAll(".btn-team-del").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const idx = Number(e.target.dataset.index);
        teamItems.splice(idx, 1);
        renderTeamList();
      });
    });

    els.teamList.querySelectorAll(".t-link").forEach((input) => {
      input.addEventListener("change", (e) => {
        const idx = Number(e.target.dataset.index);
        teamItems[idx].shopeeLink = e.target.value.trim();
        renderTeamList();
      });
    });

    els.teamList.querySelectorAll(".btn-team-paste").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        const idx = Number(e.target.dataset.index);
        try {
          const clip = (await navigator.clipboard.readText()).trim();
          const urlMatch = clip.match(/https?:\/\/\S+/i);
          if (!urlMatch) {
            showStatus("Clipboard tidak berisi link yang valid.", "error");
            return;
          }
          teamItems[idx].shopeeLink = urlMatch[0];
          renderTeamList();
          showStatus("Link berhasil ditempel.", "success");
        } catch (err) {
          showStatus(`Gagal baca clipboard: ${err.message}`, "error");
        }
      });
    });
  }

  function renderQueue() {
    const ready = queueItems.filter((i) => i.shopeeLink && i.shopeeLink.trim());
    const needLink = queueItems.filter(
      (i) => (!i.shopeeLink || !i.shopeeLink.trim()) && isCustomLinkEligible(i.productUrl)
    );

    els.fabBadge.textContent = String(queueItems.length);
    els.headerBadge.textContent = `${queueItems.length} antrean`;
    els.readyCount.textContent = String(ready.length);
    els.needLinkCount.textContent = String(needLink.length);
    els.btnSendSheets.disabled = ready.length === 0;

    if (queueItems.length === 0) {
      els.queueList.innerHTML = `<div class="empty-state">Antrean lokal kosong.</div>`;
      return;
    }

    els.queueList.innerHTML = queueItems
      .map((item, idx) => {
        const isReady = Boolean(item.shopeeLink && item.shopeeLink.trim());
        return `
        <div class="item-card">
          <img class="item-thumb" src="${escapeHtml(item.imageUrl)}" alt="" />
          <div class="item-body">
            <div class="row" style="justify-content: space-between; gap: 6px;">
              <div class="row gap-xs">
                <span class="pill pill-cat">${escapeHtml(item.category || "Umum")}</span>
                <span class="pill ${isReady ? "pill-ready" : "pill-warn"}">
                  ${isReady ? "Siap Kirim" : "Butuh Link"}
                </span>
              </div>
              <button class="btn btn-danger btn-xs btn-del-item" data-index="${idx}">Hapus</button>
            </div>
            <input type="text" class="q-title" data-index="${idx}" value="${escapeHtml(item.productName)}" placeholder="Nama produk" />
            <div class="row gap-xs">
              <input type="url" class="q-link flex-1" data-index="${idx}" value="${escapeHtml(item.shopeeLink)}" placeholder="Paste link s.shopee.co.id/..." />
              <button class="btn btn-secondary btn-xs btn-paste-link" data-index="${idx}">Tempel</button>
            </div>
            <input type="text" class="q-notes" data-index="${idx}" value="${escapeHtml(item.notes)}" placeholder="Catatan / promo (opsional)" />
          </div>
        </div>`;
      })
      .join("");

    bindImageFallbacks(els.queueList);

    els.queueList.querySelectorAll(".btn-del-item").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        queueItems.splice(Number(e.target.dataset.index), 1);
        await saveQueue();
      });
    });

    els.queueList.querySelectorAll(".q-title").forEach((input) => {
      input.addEventListener("change", async (e) => {
        queueItems[Number(e.target.dataset.index)].productName = e.target.value.trim();
        await saveQueue();
      });
    });

    els.queueList.querySelectorAll(".q-link").forEach((input) => {
      input.addEventListener("change", async (e) => {
        queueItems[Number(e.target.dataset.index)].shopeeLink = e.target.value.trim();
        await saveQueue();
      });
    });

    els.queueList.querySelectorAll(".btn-paste-link").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        const idx = Number(e.target.dataset.index);
        try {
          const clip = (await navigator.clipboard.readText()).trim();
          const urlMatch = clip.match(/https?:\/\/\S+/i);
          if (!urlMatch) {
            showStatus("Clipboard tidak berisi link yang valid.", "error");
            return;
          }
          queueItems[idx].shopeeLink = urlMatch[0];
          await saveQueue();
          showStatus("Link berhasil ditempel.", "success");
        } catch (err) {
          showStatus(`Gagal baca clipboard: ${err.message}`, "error");
        }
      });
    });

    els.queueList.querySelectorAll(".q-notes").forEach((input) => {
      input.addEventListener("change", async (e) => {
        queueItems[Number(e.target.dataset.index)].notes = e.target.value.trim();
        await saveQueue();
      });
    });
  }

  // --- Event Listeners ---
  els.fab.addEventListener("click", () => setDrawerOpen(true));
  els.btnClose.addEventListener("click", () => setDrawerOpen(false));

  els.tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      clearStatus();
      switchTab(tab.dataset.tab);
    });
  });

  // TAB 1: KURATOR
  els.btnCapture.addEventListener("click", async () => {
    clearStatus();
    els.btnCapture.disabled = true;
    try {
      const mod = await getExtractor();
      const selectedCat = getSelectedCuratorCategory();
      const items = mod.extractProductsFromPage();
      capturedItems = (Array.isArray(items) ? items : []).map((item) => ({
        ...item,
        category: selectedCat === "AUTO" ? item.category || "Umum" : selectedCat,
        selected: true,
      }));
      els.chkSelectAll.checked = true;
      renderCaptured();

      if (capturedItems.length === 0) {
        showStatus("Belum ada kartu produk/toko/promo ditemukan di layar ini.", "info");
      } else {
        const label = selectedCat === "AUTO" ? "deteksi otomatis" : selectedCat;
        showStatus(`Menangkap ${capturedItems.length} item (kategori: ${label}).`, "success");
      }
    } catch (err) {
      showStatus(`Gagal menangkap halaman: ${err.message}`, "error");
    } finally {
      els.btnCapture.disabled = false;
    }
  });

  [els.filterSort, els.filterMinComm, els.filterMinRating].forEach((sel) => {
    sel.addEventListener("change", () => renderCaptured());
  });

  els.chkSelectAll.addEventListener("change", (e) => {
    const visible = getFilteredCapturedIndices();
    for (const idx of visible) {
      capturedItems[idx].selected = e.target.checked;
    }
    renderCaptured();
  });

  els.btnSendMaster.addEventListener("click", async () => {
    if (!settings.webhookUrl || !settings.token) {
      showStatus("Isi Webhook URL & Secret Token dulu di tab Setting.", "error");
      switchTab("settings");
      return;
    }

    const visibleSet = new Set(getFilteredCapturedIndices());
    const selected = capturedItems.filter((i, idx) => i.selected && visibleSet.has(idx));
    if (selected.length === 0) {
      showStatus("Pilih minimal 1 item untuk dikirim ke Master_Products.", "info");
      return;
    }

    const selectedCat = getSelectedCuratorCategory();
    els.btnSendMaster.disabled = true;
    showStatus(`Mengirim ${selected.length} item ke Master_Products & sheet kategori...`, "info");

    try {
      const payloadItems = selected.map((i) => ({
        productId: i.shopeeId || "",
        productName: i.productName,
        originUrl: i.productUrl || "",
        imageUrl: i.imageUrl || "",
        notes: i.notes || "",
        category: selectedCat === "AUTO" ? "AUTO" : selectedCat,
      }));

      const response = await chrome.runtime.sendMessage({
        type: "SEND_TO_SHEETS",
        action: "add_master",
        webhookUrl: settings.webhookUrl,
        token: settings.token,
        items: payloadItems,
      });

      if (!response?.ok) {
        throw new Error(response?.error || "Gagal menyimpan ke Master_Products.");
      }

      const addedCats = Array.isArray(response.data?.categories)
        ? response.data.categories
        : payloadItems.map((p) => p.category).filter((c) => c && c !== "AUTO");
      renderCategoryOptions(addedCats);
      const modeLabel = response.data?.categorizedBy === "gemini" ? "AI Gemini" : "kata kunci";
      showStatus(
        `Sukses! ${response.data.added} item masuk via ${modeLabel} (${response.data.skipped} duplikat dilewati).`,
        "success"
      );
    } catch (err) {
      showStatus(`Gagal kirim ke Master: ${err.message}`, "error");
    } finally {
      els.btnSendMaster.disabled = false;
    }
  });

  els.btnAddSelected.addEventListener("click", async () => {
    const visibleSet = new Set(getFilteredCapturedIndices());
    const selected = capturedItems.filter((i, idx) => i.selected && visibleSet.has(idx));
    if (selected.length === 0) {
      showStatus("Pilih minimal 1 item terlebih dahulu.", "info");
      return;
    }

    const cat = getSelectedCuratorCategory();
    const existingKeys = new Set(
      queueItems.map((q) => q.productUrl || q.shopeeLink || q.productName.toLowerCase())
    );

    let added = 0;
    for (const item of selected) {
      const key = item.productUrl || item.shopeeLink || item.productName.toLowerCase();
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);

      queueItems.push({
        itemType: item.itemType || "product",
        category: item.category || cat,
        productName: item.productName,
        productUrl: item.productUrl || "",
        shopeeLink: item.shopeeLink || "",
        imageUrl: item.imageUrl || "",
        notes: item.notes || "",
      });
      added++;
    }

    await saveQueue();
    showStatus(`${added} item ditambahkan ke antrean lokal.`, "success");
  });

  // TAB 2: AMBIL TIM
  els.btnFetchMaster.addEventListener("click", async () => {
    if (!settings.webhookUrl || !settings.token || !settings.userId) {
      showStatus("Isi User ID, Webhook URL, dan Secret Token dulu di tab Setting.", "error");
      switchTab("settings");
      return;
    }

    els.btnFetchMaster.disabled = true;
    showStatus(`Menarik produk baru untuk ${settings.userId}...`, "info");

    try {
      const response = await chrome.runtime.sendMessage({
        type: "FETCH_MASTER_PRODUCTS",
        webhookUrl: settings.webhookUrl,
        token: settings.token,
        userId: settings.userId,
        category: els.teamCategoryFilter.value,
      });

      if (!response?.ok) {
        throw new Error(response?.error || "Gagal mengambil Master_Products.");
      }

      if (Array.isArray(response.data?.categories)) {
        renderCategoryOptions(response.data.categories);
      }

      const items = Array.isArray(response.data?.items) ? response.data.items : [];
      teamItems = items.map((i) => ({ ...i, shopeeLink: "" }));
      renderTeamList();

      if (teamItems.length === 0) {
        showStatus("Semua produk di kategori ini sudah pernah Anda ambil (atau Master masih kosong).", "info");
      } else {
        showStatus(`Menarik ${teamItems.length} produk baru untuk ${settings.userId}!`, "success");
      }
    } catch (err) {
      showStatus(`Gagal tarik Master: ${err.message}`, "error");
    } finally {
      els.btnFetchMaster.disabled = false;
    }
  });

  els.btnTeamCopyUrls.addEventListener("click", async () => {
    const allEligible = teamItems
      .filter((i) => (!i.shopeeLink || !i.shopeeLink.trim()) && isCustomLinkEligible(i.originUrl))
      .map((i) => i.originUrl);

    if (allEligible.length === 0) {
      showStatus(
        "Tidak ada URL shopee.co.id yang tersisa. Semua sudah terpasang atau belum ada URL produk.",
        "info"
      );
      return;
    }

    const batch = allEligible.slice(0, CUSTOM_LINK_BATCH_SIZE);
    const remaining = allEligible.length - batch.length;
    await navigator.clipboard.writeText(batch.join("\n"));
    showStatus(
      `${batch.length} URL disalin (batch maks ${CUSTOM_LINK_BATCH_SIZE}, sisa ${remaining} lagi). Paste ke Link Khusus Shopee, lalu pasangkan hasilnya di bawah.`,
      "success"
    );
  });

  els.btnTeamApplyLinks.addEventListener("click", () => {
    const lines = els.teamLinksInput.value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^https?:\/\//i.test(l));

    if (lines.length === 0) {
      showStatus("Paste minimal 1 link s.shopee.co.id/... terlebih dahulu.", "error");
      return;
    }

    const targets = teamItems.filter((i) => !i.shopeeLink || !i.shopeeLink.trim());
    const count = Math.min(lines.length, targets.length);
    for (let i = 0; i < count; i++) {
      targets[i].shopeeLink = lines[i];
    }

    els.teamLinksInput.value = "";
    renderTeamList();
    showStatus(`Berhasil memasangkan ${count} link affiliate milik ${settings.userId}!`, "success");
  });

  els.btnTeamSend.addEventListener("click", async () => {
    const ready = teamItems.filter((i) => i.shopeeLink && i.shopeeLink.trim());
    if (ready.length === 0) {
      showStatus("Belum ada item yang sudah terpasang link affiliate.", "error");
      return;
    }

    els.btnTeamSend.disabled = true;
    showStatus(`Mengirim ${ready.length} item ke User_Queues (${settings.userId})...`, "info");

    try {
      const response = await chrome.runtime.sendMessage({
        type: "SEND_TO_SHEETS",
        action: "add_user_queue",
        userId: settings.userId,
        webhookUrl: settings.webhookUrl,
        token: settings.token,
        items: ready.map((i) => ({
          productId: i.productId,
          productName: i.productName,
          shopeeLink: i.shopeeLink,
          imageUrl: i.imageUrl,
          notes: i.notes,
          category: i.category || "Umum",
          platforms: settings.platforms || "facebook,threads",
        })),
      });

      if (!response?.ok) {
        throw new Error(response?.error || "Gagal kirim ke User_Queues.");
      }

      teamItems = teamItems.filter((i) => !i.shopeeLink || !i.shopeeLink.trim());
      renderTeamList();
      showStatus(
        `Berhasil! ${response.data.added} item masuk ke antrean ${settings.userId} (${response.data.skipped} dilewati).`,
        "success"
      );
    } catch (err) {
      showStatus(`Gagal kirim ke User_Queues: ${err.message}`, "error");
    } finally {
      els.btnTeamSend.disabled = teamItems.filter((i) => i.shopeeLink).length === 0;
    }
  });

  // TAB 3: ANTREAN LOKAL
  els.btnCopyUrls.addEventListener("click", async () => {
    const allEligible = queueItems
      .filter((i) => (!i.shopeeLink || !i.shopeeLink.trim()) && isCustomLinkEligible(i.productUrl))
      .map((i) => i.productUrl);

    if (allEligible.length === 0) {
      showStatus("Tidak ada URL shopee.co.id tersisa. Gunakan tombol Buat Link + Tempel.", "info");
      return;
    }

    const batch = allEligible.slice(0, CUSTOM_LINK_BATCH_SIZE);
    const remaining = allEligible.length - batch.length;
    await navigator.clipboard.writeText(batch.join("\n"));
    showStatus(
      `${batch.length} URL disalin (batch maks ${CUSTOM_LINK_BATCH_SIZE}, sisa ${remaining} lagi).`,
      "success"
    );
  });

  els.btnApplyLinks.addEventListener("click", async () => {
    const lines = els.massLinksInput.value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^https?:\/\//i.test(l));

    if (lines.length === 0) {
      showStatus("Paste minimal 1 link (diawali https://) terlebih dahulu.", "error");
      return;
    }

    const targets = queueItems.filter((i) => !i.shopeeLink || !i.shopeeLink.trim());
    const count = Math.min(lines.length, targets.length);
    for (let i = 0; i < count; i++) {
      targets[i].shopeeLink = lines[i];
    }

    els.massLinksInput.value = "";
    await saveQueue();
    showStatus(`Berhasil memasangkan ${count} link ke antrean.`, "success");
  });

  els.btnExportCsv.addEventListener("click", () => {
    if (queueItems.length === 0) return;

    const headers = ["product_name", "shopee_link", "image_url", "notes", "category", "platforms", "status"];
    const csvEscape = (v) => `"${String(v || "").replace(/"/g, '""')}"`;
    const rows = [
      headers.join(","),
      ...queueItems.map((i) =>
        [
          i.productName,
          i.shopeeLink || i.productUrl,
          i.imageUrl,
          i.notes,
          i.category || "Umum",
          settings.platforms || "facebook,threads",
          "pending",
        ]
          .map(csvEscape)
          .join(",")
      ),
    ];

    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shopee-queue-${settings.userId || "local"}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  els.btnClearQueue.addEventListener("click", async () => {
    queueItems = [];
    await saveQueue();
    showStatus("Semua antrean lokal dihapus.", "info");
  });

  els.btnSendSheets.addEventListener("click", async () => {
    if (!settings.webhookUrl || !settings.token) {
      showStatus("Isi Webhook URL & Secret Token dulu di tab Setting.", "error");
      switchTab("settings");
      return;
    }

    const readyItems = queueItems.filter((i) => i.shopeeLink && i.shopeeLink.trim());
    if (readyItems.length === 0) {
      showStatus("Belum ada item yang memiliki link affiliate.", "error");
      return;
    }

    els.btnSendSheets.disabled = true;
    showStatus(`Mengirim ${readyItems.length} item ke User_Queues (${settings.userId})...`, "info");

    try {
      const response = await chrome.runtime.sendMessage({
        type: "SEND_TO_SHEETS",
        action: settings.userId ? "add_user_queue" : "legacy_add",
        userId: settings.userId,
        webhookUrl: settings.webhookUrl,
        token: settings.token,
        items: readyItems.map((i) => ({
          productName: i.productName,
          shopeeLink: i.shopeeLink,
          imageUrl: i.imageUrl,
          notes: i.notes,
          category: i.category || "Umum",
          platforms: settings.platforms || "facebook,threads",
        })),
      });

      if (!response?.ok) {
        throw new Error(response?.error || "Gagal menyimpan ke Google Sheets.");
      }

      queueItems = queueItems.filter((i) => !i.shopeeLink || !i.shopeeLink.trim());
      await saveQueue();
      showStatus(
        `Berhasil! ${response.data.added} item masuk ke Google Sheets (${response.data.skipped} dilewati).`,
        "success"
      );
    } catch (err) {
      showStatus(`Gagal kirim: ${err.message}`, "error");
    } finally {
      els.btnSendSheets.disabled = queueItems.filter((i) => i.shopeeLink).length === 0;
    }
  });

  // TAB 4: SETTING & MULTI-AKUN
  els.headerAccountSelect.addEventListener("change", async (e) => {
    const nextId = e.target.value;
    settings.userId = nextId;
    const found = accounts.find((a) => a.accountId === nextId);
    if (found?.platforms) settings.platforms = found.platforms;
    renderAccountControls();
    teamItems = [];
    renderTeamList();
    try {
      await persistAccountsAndSettings();
      showStatus(`Beralih ke akun aktif: ${nextId}`, "info");
    } catch (err) {
      handleContextError(err);
    }
  });

  els.accountSelector.addEventListener("change", (e) => {
    const found = accounts.find((a) => a.accountId === e.target.value);
    if (found) fillAccountForm(found);
  });

  els.btnAccountNew.addEventListener("click", () => {
    clearStatus();
    const baseOwner = els.accOwner.value.trim() || settings.userId.split("_")[0] || "tim";
    fillAccountForm({
      accountId: "",
      ownerName: baseOwner,
      displayName: "",
      tone: "",
      platforms: "facebook,threads",
      fbPageId: "",
      threadsUserId: "",
      active: true,
    });
    els.accId.focus();
    showStatus("Isi Account ID baru (mis. budi_fashion) lalu klik Simpan & Sinkronkan.", "info");
  });

  els.btnAccountDel.addEventListener("click", async () => {
    if (accounts.length <= 1) {
      showStatus("Minimal harus ada 1 akun lokal.", "info");
      return;
    }
    const targetId = els.accountSelector.value;
    accounts = accounts.filter((a) => a.accountId !== targetId);
    settings.userId = accounts[0].accountId;
    renderAccountControls();
    try {
      await persistAccountsAndSettings();
      showStatus(`Akun lokal '${targetId}' dihapus. (Untuk menonaktifkan di server, ubah active=FALSE di Users_Config).`, "info");
    } catch (err) {
      handleContextError(err);
    }
  });

  els.btnSaveSettings.addEventListener("click", async () => {
    settings = {
      ...settings,
      webhookUrl: els.settingWebhook.value.trim(),
      token: els.settingToken.value.trim(),
    };
    try {
      await persistAccountsAndSettings();
      showStatus("Pengaturan koneksi berhasil disimpan.", "success");
    } catch (err) {
      if (!handleContextError(err)) {
        showStatus(`Gagal menyimpan pengaturan: ${err.message}`, "error");
      }
    }
  });

  els.btnCheckTokens.addEventListener("click", async () => {
    const fbToken = els.accFbToken.value.trim();
    const threadsToken = els.accThreadsToken.value.trim();
    if (!fbToken && !threadsToken) {
      showStatus("Paste minimal 1 token (FB Page Token atau Threads Token) untuk dicek.", "info");
      return;
    }

    els.btnCheckTokens.disabled = true;
    showStatus("Memeriksa validitas token ke Meta Graph API...", "info");

    try {
      const res = await chrome.runtime.sendMessage({
        type: "VALIDATE_META_TOKENS",
        fbToken,
        threadsToken,
      });

      const msgs = [];
      let hasError = false;

      if (res?.fb) {
        if (res.fb.valid) {
          els.accFbId.value = res.fb.id;
          if (res.fb.convertedFromUserToken && res.fb.pageAccessToken) {
            els.accFbToken.value = res.fb.pageAccessToken;
          }
          if (!els.accDisplay.value.trim()) els.accDisplay.value = res.fb.name;
          const convNote = res.fb.convertedFromUserToken ? " [auto-tukar ke Page Token]" : "";
          msgs.push(`FB OK: ${res.fb.name} (${res.fb.id})${convNote}`);
        } else {
          hasError = true;
          msgs.push(`FB GAGAL: ${res.fb.error}`);
        }
      }

      if (res?.threads) {
        if (res.threads.valid) {
          els.accThreadsId.value = res.threads.id;
          msgs.push(`Threads OK: @${res.threads.username} (${res.threads.id})`);
        } else {
          hasError = true;
          msgs.push(`Threads GAGAL: ${res.threads.error}`);
        }
      }

      showStatus(msgs.join(" | "), hasError ? "error" : "success");
    } catch (err) {
      if (!handleContextError(err)) {
        showStatus(`Gagal cek token: ${err.message}`, "error");
      }
    } finally {
      els.btnCheckTokens.disabled = false;
    }
  });

  els.btnSyncAccount.addEventListener("click", async () => {
    const webhookUrl = els.settingWebhook.value.trim() || settings.webhookUrl;
    const token = els.settingToken.value.trim() || settings.token;
    if (!webhookUrl || !token) {
      showStatus("Isi Webhook URL & Secret Token di bagian 1 terlebih dahulu.", "error");
      return;
    }

    const accountId = els.accId.value.trim().toLowerCase();
    if (!accountId || !/^[a-z0-9_-]{2,40}$/.test(accountId)) {
      showStatus("Account ID wajib 2-40 karakter (huruf kecil, angka, _ atau -).", "error");
      return;
    }

    const accountPayload = {
      accountId,
      ownerName: els.accOwner.value.trim() || accountId,
      displayName: els.accDisplay.value.trim() || accountId,
      tone: els.accTone.value.trim(),
      platforms: els.settingPlatforms.value.trim() || "facebook,threads",
      fbPageId: els.accFbId.value.trim(),
      fbPageAccessToken: els.accFbToken.value.trim(),
      threadsUserId: els.accThreadsId.value.trim(),
      threadsAccessToken: els.accThreadsToken.value.trim(),
      active: els.accActive.checked,
    };

    els.btnSyncAccount.disabled = true;
    showStatus(`Mengenkripsi & menyimpan akun '${accountId}' ke Users_Config...`, "info");

    try {
      const response = await chrome.runtime.sendMessage({
        type: "UPSERT_ACCOUNT",
        webhookUrl,
        token,
        account: accountPayload,
      });

      if (!response?.ok) {
        throw new Error(response?.error || "Gagal menyimpan akun ke server.");
      }

      // Simpan profil lokal (TANPA menyimpan token mentah di browser storage)
      const localProfile = {
        accountId: accountPayload.accountId,
        ownerName: accountPayload.ownerName,
        displayName: accountPayload.displayName,
        tone: accountPayload.tone,
        platforms: accountPayload.platforms,
        fbPageId: accountPayload.fbPageId,
        threadsUserId: accountPayload.threadsUserId,
        active: accountPayload.active,
      };
      const existingIdx = accounts.findIndex((a) => a.accountId === accountId);
      if (existingIdx >= 0) {
        accounts[existingIdx] = localProfile;
      } else {
        accounts.push(localProfile);
      }

      settings = {
        ...settings,
        webhookUrl,
        token,
        userId: accountId,
        platforms: localProfile.platforms,
      };
      await persistAccountsAndSettings();
      renderAccountControls();

      showStatus(
        `Akun '${accountId}' berhasil disinkronkan (terenkripsi)! FB: ${
          response.data.hasFbToken ? "OK" : "-"
        } | Threads: ${response.data.hasThreadsToken ? "OK" : "-"}`,
        "success"
      );
    } catch (err) {
      if (!handleContextError(err)) {
        showStatus(`Gagal sinkron akun: ${err.message}`, "error");
      }
    } finally {
      els.btnSyncAccount.disabled = false;
    }
  });

  els.btnTestWebhook.addEventListener("click", async () => {
    const url = els.settingWebhook.value.trim();
    const token = els.settingToken.value.trim();
    if (!url || !token) {
      showStatus("Isi Webhook URL dan Secret Token terlebih dahulu.", "error");
      return;
    }

    showStatus("Mengetes koneksi ke Google Sheets...", "info");
    try {
      const response = await chrome.runtime.sendMessage({
        type: "TEST_WEBHOOK",
        webhookUrl: url,
        token,
      });
      if (!response?.ok) {
        throw new Error(response?.error || "Respon tidak valid.");
      }
      if (Array.isArray(response.data?.categories)) {
        renderCategoryOptions(response.data.categories);
      }
      if (response.data?.latestVersion) {
        applyUpdateInfo(response.data);
      }
      showStatus(`${response.data.message} (${response.data.sheetName})`, "success");
    } catch (err) {
      showStatus(`Koneksi gagal: ${err.message}`, "error");
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[STORAGE_KEYS.QUEUE]) {
      queueItems = Array.isArray(changes[STORAGE_KEYS.QUEUE].newValue)
        ? changes[STORAGE_KEYS.QUEUE].newValue
        : [];
      renderQueue();
    }
    if (changes[STORAGE_KEYS.ACCOUNTS]?.newValue) {
      accounts = Array.isArray(changes[STORAGE_KEYS.ACCOUNTS].newValue)
        ? changes[STORAGE_KEYS.ACCOUNTS].newValue
        : [];
      renderAccountControls();
    }
    if (changes[STORAGE_KEYS.SETTINGS]?.newValue) {
      settings = { ...settings, ...changes[STORAGE_KEYS.SETTINGS].newValue };
      els.settingWebhook.value = settings.webhookUrl || "";
      els.settingToken.value = settings.token || "";
      renderAccountControls();
    }
  });

  // Init
  renderCategoryOptions();
  loadState();
  renderCaptured();
  renderTeamList();
  switchTab(activeTab);
})();
