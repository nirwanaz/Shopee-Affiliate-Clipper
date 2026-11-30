/**
 * Background Service Worker (Manifest V3)
 * Menangani request fetch ke Google Apps Script Webhook agar bebas kendala CORS
 * saat dipanggil dari Floating Overlay di halaman affiliate.shopee.co.id.
 */
const GITHUB_LATEST_RELEASE_API =
  "https://api.github.com/repos/nirwanaz/Shopee-Affiliate-Clipper/releases/latest";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;

  if (message.type === "CHECK_GITHUB_UPDATE") {
    (async () => {
      try {
        const res = await fetch(GITHUB_LATEST_RELEASE_API, {
          headers: { Accept: "application/vnd.github+json" },
        });
        if (!res.ok) {
          sendResponse({ ok: false, error: `GitHub API HTTP ${res.status}` });
          return;
        }
        const release = await res.json();
        const latestVersion = String(release.tag_name || "").replace(/^v/i, "").trim();
        const zipAsset = Array.isArray(release.assets)
          ? release.assets.find((a) => /\.zip$/i.test(String(a.name || "")))
          : null;
        const firstLineNotes = String(release.body || "")
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find((l) => l.length > 0 && !l.startsWith("#"));

        sendResponse({
          ok: true,
          data: {
            latestVersion,
            downloadUrl: zipAsset?.browser_download_url || release.html_url || "",
            updateNotes: release.name || firstLineNotes || "",
          },
        });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    })();
    return true;
  }

  if (message.type === "TEST_WEBHOOK") {
    (async () => {
      try {
        const { webhookUrl, token } = message;
        const sep = webhookUrl.includes("?") ? "&" : "?";
        const testUrl = `${webhookUrl}${sep}action=ping&token=${encodeURIComponent(token)}`;
        const res = await fetch(testUrl);
        const data = await res.json();
        sendResponse({ ok: Boolean(data.ok), data, error: data.error });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    })();
    return true;
  }

  if (message.type === "FETCH_MASTER_PRODUCTS") {
    (async () => {
      try {
        const { webhookUrl, token, userId, category } = message;
        const params = new URLSearchParams({
          action: "get_master",
          token,
          user_id: userId || "",
          category: category || "",
        });
        const sep = webhookUrl.includes("?") ? "&" : "?";
        const res = await fetch(`${webhookUrl}${sep}${params.toString()}`);
        const data = await res.json();
        sendResponse({ ok: Boolean(data.ok), data, error: data.error });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    })();
    return true;
  }

  if (message.type === "UPSERT_ACCOUNT") {
    (async () => {
      try {
        const { webhookUrl, token, account } = message;
        const res = await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "upsert_account",
            token,
            account,
          }),
        });
        const data = await res.json();
        sendResponse({ ok: Boolean(data.ok), data, error: data.error });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    })();
    return true;
  }

  if (message.type === "SEND_TO_SHEETS") {
    (async () => {
      try {
        const { webhookUrl, token, action, userId, items } = message;
        const res = await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: action || "legacy_add",
            token,
            userId,
            items,
          }),
        });
        const data = await res.json();
        sendResponse({ ok: Boolean(data.ok), data, error: data.error });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    })();
    return true;
  }

  return false;
});
