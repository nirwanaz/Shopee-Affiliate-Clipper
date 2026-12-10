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
          const cleanFbToken = fbToken.trim();
          const fbRes = await fetch(
            `https://graph.facebook.com/v22.0/me?fields=id,name,category&access_token=${encodeURIComponent(
              cleanFbToken
            )}`
          );
          const fbData = await fbRes.json();
          const isUserTokenErr =
            fbData?.error?.code === 100 && /category/i.test(String(fbData.error.message || ""));

          if (fbRes.ok && !fbData.error && fbData.category) {
            result.fb = {
              valid: true,
              id: fbData.id,
              name: fbData.name,
              category: fbData.category,
            };
          } else if (isUserTokenErr) {
            // Ini User Token — coba tukar otomatis ke Page Access Token lewat /me/accounts
            const accRes = await fetch(
              `https://graph.facebook.com/v22.0/me/accounts?fields=id,name,access_token&access_token=${encodeURIComponent(
                cleanFbToken
              )}`
            );
            const accData = await accRes.json();
            const pages = Array.isArray(accData?.data) ? accData.data : [];
            const firstPage = pages.find((p) => p && p.id && p.access_token);

            if (firstPage) {
              result.fb = {
                valid: true,
                convertedFromUserToken: true,
                id: firstPage.id,
                name: firstPage.name,
                pageAccessToken: firstPage.access_token,
                totalPages: pages.length,
              };
            } else {
              result.fb = {
                valid: false,
                isUserToken: true,
                error:
                  "Ini masih User Token (profil pribadi), bukan Page Access Token — dan belum ada Page di /me/accounts. Pastikan Page dicentang & izin pages_show_list + business_management aktif.",
              };
            }
          } else {
            result.fb = {
              valid: false,
              error: fbData.error?.message || `HTTP ${fbRes.status}`,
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
