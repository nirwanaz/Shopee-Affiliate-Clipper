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

  if (message.type === "VALIDATE_META_TOKENS") {
    (async () => {
      const result = { ok: true, fb: null, threads: null };
      const { fbToken, threadsToken } = message;

      if (fbToken && fbToken.trim()) {
        try {
          const fbRes = await fetch(
            `https://graph.facebook.com/v22.0/me?fields=id,name,category&access_token=${encodeURIComponent(
              fbToken.trim()
            )}`
          );
          const fbData = await fbRes.json();
          if (!fbRes.ok || fbData.error) {
            result.fb = {
              valid: false,
              error: fbData.error?.message || `HTTP ${fbRes.status}`,
            };
          } else if (!fbData.category) {
            result.fb = {
              valid: false,
              isUserToken: true,
              id: fbData.id,
              name: fbData.name,
              error: `Ini User Token (${fbData.name}), bukan Page Access Token!`,
            };
          } else {
            result.fb = {
              valid: true,
              id: fbData.id,
              name: fbData.name,
              category: fbData.category,
            };
          }
        } catch (err) {
          result.fb = {
            valid: false,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }

      if (threadsToken && threadsToken.trim()) {
        try {
          const thRes = await fetch(
            `https://graph.threads.net/v1.0/me?fields=id,username&access_token=${encodeURIComponent(
              threadsToken.trim()
            )}`
          );
          const thData = await thRes.json();
          if (!thRes.ok || thData.error) {
            result.threads = {
              valid: false,
              error: thData.error?.message || `HTTP ${thRes.status}`,
            };
          } else {
            result.threads = {
              valid: true,
              id: thData.id,
              username: thData.username,
            };
          }
        } catch (err) {
          result.threads = {
            valid: false,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }

      sendResponse(result);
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
