import { extractProductsFromPage } from "./extractor.js";

const STORAGE_KEYS = {
  QUEUE: "affiliate_queue_v1",
  SETTINGS: "affiliate_settings_v1",
};

let capturedItems = [];
let queueItems = [];
let settings = {
  webhookUrl: "",
  token: "",
  platforms: "facebook,threads",
};

const els = {
  queueBadge: document.getElementById("queue-badge"),
  statusBanner: document.getElementById("status-banner"),
  tabs: document.querySelectorAll(".tab"),
  panels: {
    capture: document.getElementById("tab-capture"),
    queue: document.getElementById("tab-queue"),
    settings: document.getElementById("tab-settings"),
  },
  btnCapture: document.getElementById("btn-capture"),
  captureToolbar: document.getElementById("capture-toolbar"),
  chkSelectAll: document.getElementById("chk-select-all"),
  captureCount: document.getElementById("capture-count"),
  btnAddSelected: document.getElementById("btn-add-selected"),
  captureList: document.getElementById("capture-list"),

  btnCopyUrls: document.getElementById("btn-copy-urls"),
  needLinkCount: document.getElementById("need-link-count"),
  massLinksInput: document.getElementById("mass-links-input"),
  btnApplyLinks: document.getElementById("btn-apply-links"),
  readyCount: document.getElementById("ready-count"),
  btnExportCsv: document.getElementById("btn-export-csv"),
  btnClearQueue: document.getElementById("btn-clear-queue"),
  queueList: document.getElementById("queue-list"),
  btnSendSheets: document.getElementById("btn-send-sheets"),

  settingWebhook: document.getElementById("setting-webhook"),
  settingToken: document.getElementById("setting-token"),
  settingPlatforms: document.getElementById("setting-platforms"),
  btnSaveSettings: document.getElementById("btn-save-settings"),
  btnTestWebhook: document.getElementById("btn-test-webhook"),
};

function showStatus(message, type = "info") {
  els.statusBanner.textContent = message;
  els.statusBanner.className = `status-banner ${type}`;
}

function clearStatus() {
  els.statusBanner.className = "status-banner hidden";
}

function switchTab(tabName) {
  els.tabs.forEach((t) => t.classList.toggle("active", t.dataset.tab === tabName));
  Object.entries(els.panels).forEach(([key, panel]) => {
    panel.classList.toggle("active", key === tabName);
  });
}

async function loadState() {
  const data = await chrome.storage.local.get([STORAGE_KEYS.QUEUE, STORAGE_KEYS.SETTINGS]);
  queueItems = Array.isArray(data[STORAGE_KEYS.QUEUE]) ? data[STORAGE_KEYS.QUEUE] : [];
  if (data[STORAGE_KEYS.SETTINGS]) {
    settings = { ...settings, ...data[STORAGE_KEYS.SETTINGS] };
  }

  els.settingWebhook.value = settings.webhookUrl || "";
  els.settingToken.value = settings.token || "";
  els.settingPlatforms.value = settings.platforms || "facebook,threads";

  renderQueue();
}

async function saveQueue() {
  await chrome.storage.local.set({ [STORAGE_KEYS.QUEUE]: queueItems });
  renderQueue();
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

function bindImageFallbacks(container) {
  container.querySelectorAll("img.item-thumb").forEach((img) => {
    img.addEventListener("error", () => {
      img.style.visibility = "hidden";
    });
  });
}

function renderCaptured() {
  els.captureCount.textContent = String(capturedItems.length);
  els.captureToolbar.classList.toggle("hidden", capturedItems.length === 0);

  if (capturedItems.length === 0) {
    els.captureList.innerHTML = `<div class="empty-state">Belum ada produk ditangkap. Klik tombol di atas saat berada di halaman Shopee.</div>`;
    return;
  }

  els.captureList.innerHTML = capturedItems
    .map(
      (item, idx) => `
      <div class="item-card">
        <input type="checkbox" class="capture-chk" data-index="${idx}" ${item.selected ? "checked" : ""} />
        <img class="item-thumb" src="${escapeHtml(item.imageUrl)}" alt="" />
        <div class="item-body">
          <div><span class="pill pill-type">${escapeHtml(formatTypeLabel(item.itemType))}</span></div>
          <div class="item-title">${escapeHtml(item.productName)}</div>
          <div class="item-meta">${escapeHtml(item.shopeeLink || item.productUrl || "Gunakan tombol Buat Link + Tempel")}</div>
          ${item.notes ? `<div class="item-meta">${escapeHtml(item.notes)}</div>` : ""}
        </div>
      </div>`
    )
    .join("");

  bindImageFallbacks(els.captureList);

  els.captureList.querySelectorAll(".capture-chk").forEach((chk) => {
    chk.addEventListener("change", (e) => {
      const idx = Number(e.target.dataset.index);
      capturedItems[idx].selected = e.target.checked;
    });
  });
}

function renderQueue() {
  const ready = queueItems.filter((i) => i.shopeeLink && i.shopeeLink.trim());
  const needLink = queueItems.filter(
    (i) => (!i.shopeeLink || !i.shopeeLink.trim()) && isCustomLinkEligible(i.productUrl)
  );

  els.queueBadge.textContent = `${queueItems.length} antrean`;
  els.readyCount.textContent = String(ready.length);
  els.needLinkCount.textContent = String(needLink.length);
  els.btnSendSheets.disabled = ready.length === 0;

  if (queueItems.length === 0) {
    els.queueList.innerHTML = `<div class="empty-state">Antrean masih kosong. Tangkap produk dulu di tab "1. Tangkap".</div>`;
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
              <span class="pill pill-type">${escapeHtml(formatTypeLabel(item.itemType))}</span>
              <span class="pill ${isReady ? "pill-ready" : "pill-warn"}">
                ${isReady ? "Siap Kirim" : "Butuh Link Affiliate"}
              </span>
            </div>
            <button class="btn btn-danger btn-xs btn-del-item" data-index="${idx}">Hapus</button>
          </div>
          <input type="text" class="q-title" data-index="${idx}" value="${escapeHtml(item.productName)}" placeholder="Nama produk" />
          <div class="row gap-xs">
            <input type="url" class="q-link flex-1" data-index="${idx}" value="${escapeHtml(item.shopeeLink)}" placeholder="Paste link s.shopee.co.id/..." />
            <button class="btn btn-secondary btn-xs btn-paste-link" data-index="${idx}" title="Tempel dari clipboard">Tempel</button>
          </div>
          <input type="text" class="q-notes" data-index="${idx}" value="${escapeHtml(item.notes)}" placeholder="Catatan / promo (opsional, untuk AI Gemini)" />
        </div>
      </div>`;
    })
    .join("");

  bindImageFallbacks(els.queueList);

  els.queueList.querySelectorAll(".btn-del-item").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const idx = Number(e.target.dataset.index);
      queueItems.splice(idx, 1);
      await saveQueue();
    });
  });

  els.queueList.querySelectorAll(".q-title").forEach((input) => {
    input.addEventListener("change", async (e) => {
      const idx = Number(e.target.dataset.index);
      queueItems[idx].productName = e.target.value.trim();
      await saveQueue();
    });
  });

  els.queueList.querySelectorAll(".q-link").forEach((input) => {
    input.addEventListener("change", async (e) => {
      const idx = Number(e.target.dataset.index);
      queueItems[idx].shopeeLink = e.target.value.trim();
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
        showStatus("Link berhasil ditempel dari clipboard.", "success");
      } catch (err) {
        showStatus(`Gagal baca clipboard: ${err.message}`, "error");
      }
    });
  });

  els.queueList.querySelectorAll(".q-notes").forEach((input) => {
    input.addEventListener("change", async (e) => {
      const idx = Number(e.target.dataset.index);
      queueItems[idx].notes = e.target.value.trim();
      await saveQueue();
    });
  });
}

// --- Event Listeners ---

els.tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    clearStatus();
    switchTab(tab.dataset.tab);
  });
});

els.btnCapture.addEventListener("click", async () => {
  clearStatus();
  els.btnCapture.disabled = true;
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab?.id) {
      showStatus("Tab aktif tidak ditemukan.", "error");
      return;
    }

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: activeTab.id },
      func: extractProductsFromPage,
    });

    const items = Array.isArray(result) ? result : [];
    capturedItems = items.map((item) => ({ ...item, selected: true }));
    els.chkSelectAll.checked = true;
    renderCaptured();

    if (capturedItems.length === 0) {
      showStatus(
        "Tidak ditemukan kartu produk di halaman ini. Pastikan Anda membuka halaman produk/pencarian Shopee dan scroll sedikit agar gambar termuat.",
        "info"
      );
    } else {
      showStatus(`Berhasil menangkap ${capturedItems.length} produk dari layar.`, "success");
    }
  } catch (err) {
    showStatus(`Gagal menangkap halaman: ${err.message}`, "error");
  } finally {
    els.btnCapture.disabled = false;
  }
});

els.chkSelectAll.addEventListener("change", (e) => {
  const checked = e.target.checked;
  capturedItems.forEach((item) => {
    item.selected = checked;
  });
  renderCaptured();
});

els.btnAddSelected.addEventListener("click", async () => {
  const selected = capturedItems.filter((i) => i.selected);
  if (selected.length === 0) {
    showStatus("Pilih minimal 1 produk terlebih dahulu.", "info");
    return;
  }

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
      productName: item.productName,
      productUrl: item.productUrl || "",
      shopeeLink: item.shopeeLink || "",
      imageUrl: item.imageUrl || "",
      notes: item.notes || "",
    });
    added++;
  }

  await saveQueue();
  showStatus(`${added} produk ditambahkan ke antrean.`, "success");
  switchTab("queue");
});

els.btnCopyUrls.addEventListener("click", async () => {
  const urls = queueItems
    .filter((i) => (!i.shopeeLink || !i.shopeeLink.trim()) && isCustomLinkEligible(i.productUrl))
    .map((i) => i.productUrl);

  if (urls.length === 0) {
    showStatus(
      "Tidak ada URL shopee.co.id untuk Tautan Massal. Untuk item Penawaran Produk/Event, klik 'Buat Link' di Shopee lalu klik tombol 'Tempel'.",
      "info"
    );
    return;
  }

  await navigator.clipboard.writeText(urls.join("\n"));
  showStatus(
    `${urls.length} URL shopee.co.id disalin! Paste ke menu Link Khusus (Custom Link) Shopee Affiliate, lalu paste hasilnya di kotak bawah.`,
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
  if (targets.length === 0) {
    showStatus("Semua item di antrean sudah memiliki link affiliate.", "info");
    return;
  }

  const count = Math.min(lines.length, targets.length);
  for (let i = 0; i < count; i++) {
    targets[i].shopeeLink = lines[i];
  }

  els.massLinksInput.value = "";
  await saveQueue();
  showStatus(`Berhasil memasangkan ${count} link affiliate ke antrean!`, "success");
});

els.btnExportCsv.addEventListener("click", () => {
  if (queueItems.length === 0) return;

  const headers = ["product_name", "shopee_link", "image_url", "notes", "platforms", "status"];
  const csvEscape = (v) => `"${String(v || "").replace(/"/g, '""')}"`;
  const rows = [
    headers.join(","),
    ...queueItems.map((i) =>
      [
        i.productName,
        i.shopeeLink || i.productUrl,
        i.imageUrl,
        i.notes,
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
  a.download = `shopee-queue-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

els.btnClearQueue.addEventListener("click", async () => {
  if (queueItems.length === 0) return;
  queueItems = [];
  await saveQueue();
  showStatus("Semua antrean dihapus.", "info");
});

els.btnSendSheets.addEventListener("click", async () => {
  if (!settings.webhookUrl || !settings.token) {
    showStatus("Isi Webhook URL dan Secret Token dulu di tab Pengaturan.", "error");
    switchTab("settings");
    return;
  }

  const readyItems = queueItems.filter((i) => i.shopeeLink && i.shopeeLink.trim());
  if (readyItems.length === 0) {
    showStatus("Belum ada item yang memiliki link affiliate.", "error");
    return;
  }

  els.btnSendSheets.disabled = true;
  showStatus(`Mengirim ${readyItems.length} produk ke Google Sheets...`, "info");

  try {
    const res = await fetch(settings.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        token: settings.token,
        items: readyItems.map((i) => ({
          productName: i.productName,
          shopeeLink: i.shopeeLink,
          imageUrl: i.imageUrl,
          notes: i.notes,
          platforms: settings.platforms || "facebook,threads",
        })),
      }),
    });

    const data = await res.json();
    if (!data.ok) {
      throw new Error(data.error || "Gagal menyimpan ke Google Sheets.");
    }

    // Sisakan di antrean hanya item yang belum punya link affiliate
    queueItems = queueItems.filter((i) => !i.shopeeLink || !i.shopeeLink.trim());
    await saveQueue();

    showStatus(
      `Berhasil! ${data.added} produk masuk ke Google Sheets (${data.skipped} dilewati/duplikat).`,
      "success"
    );
  } catch (err) {
    showStatus(`Gagal kirim ke Google Sheets: ${err.message}`, "error");
  } finally {
    els.btnSendSheets.disabled = queueItems.filter((i) => i.shopeeLink).length === 0;
  }
});

els.btnSaveSettings.addEventListener("click", async () => {
  settings = {
    webhookUrl: els.settingWebhook.value.trim(),
    token: els.settingToken.value.trim(),
    platforms: els.settingPlatforms.value.trim() || "facebook,threads",
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
  showStatus("Pengaturan berhasil disimpan.", "success");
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
    const testUrl = `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
    const res = await fetch(testUrl);
    const data = await res.json();
    if (!data.ok) {
      throw new Error(data.error || "Respon tidak valid.");
    }
    showStatus(`${data.message} (Tab: ${data.sheetName})`, "success");
  } catch (err) {
    showStatus(`Koneksi gagal: ${err.message}`, "error");
  }
});

// Init
loadState();
renderCaptured();
