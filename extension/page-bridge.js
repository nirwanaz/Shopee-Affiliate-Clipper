/**
 * Passive MAIN-world bridge untuk affiliate.shopee.co.id
 * Membaca field `product_link` (https://shopee.co.id/product/<shopId>/<itemId>)
 * yang sudah dimuat secara normal oleh halaman Shopee Affiliate, tanpa request tambahan.
 */
(() => {
  if (window.__shopeeClipperBridgeInstalled) return;
  window.__shopeeClipperBridgeInstalled = true;

  const productLinkMap = {};

  function syncMapToDom() {
    try {
      document.documentElement.dataset.shopeeProductLinkMap = JSON.stringify(productLinkMap);
    } catch {
      // ignore
    }
  }

  function collectFromPayload(obj) {
    if (!obj || typeof obj !== "object") return;
    let updated = false;

    const stack = [obj];
    while (stack.length > 0) {
      const curr = stack.pop();
      if (!curr || typeof curr !== "object") continue;

      if (Array.isArray(curr)) {
        for (const item of curr) {
          if (item && typeof item === "object") stack.push(item);
        }
        continue;
      }

      const itemId =
        curr.item_id ??
        curr.itemid ??
        curr.batch_item_for_item_card_full?.itemid;
      const shopId =
        curr.shop_id ??
        curr.shopid ??
        curr.batch_item_for_item_card_full?.shopid;
      const productLink = curr.product_link || curr.productLink;

      if (itemId && typeof productLink === "string" && /shopee\.co\.id\//i.test(productLink)) {
        const key = String(itemId);
        const cleanUrl = productLink.split("?")[0];
        if (productLinkMap[key] !== cleanUrl) {
          productLinkMap[key] = cleanUrl;
          updated = true;
        }
      } else if (itemId && shopId) {
        const key = String(itemId);
        const constructed = `https://shopee.co.id/product/${shopId}/${itemId}`;
        if (!productLinkMap[key]) {
          productLinkMap[key] = constructed;
          updated = true;
        }
      }

      // Hanya telusuri cabang data/list agar tetap super ringan
      if (curr.data && typeof curr.data === "object") stack.push(curr.data);
      if (Array.isArray(curr.list)) stack.push(curr.list);
      if (Array.isArray(curr.items)) stack.push(curr.items);
    }

    if (updated) syncMapToDom();
  }

  // 1. Passive tap pada window.fetch
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = async function (...args) {
      const response = await origFetch.apply(this, args);
      try {
        const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
        if (/\/api\/v\d+\/offer\//i.test(url)) {
          response
            .clone()
            .json()
            .then(collectFromPayload)
            .catch(() => {});
        }
      } catch {
        // ignore
      }
      return response;
    };
  }

  // 2. Passive tap pada XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__shopeeClipperUrl = typeof url === "string" ? url : "";
    return origOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    if (this.__shopeeClipperUrl && /\/api\/v\d+\/offer\//i.test(this.__shopeeClipperUrl)) {
      this.addEventListener("load", () => {
        try {
          if (this.responseText) {
            collectFromPayload(JSON.parse(this.responseText));
          }
        } catch {
          // ignore
        }
      });
    }
    return origSend.apply(this, args);
  };

  syncMapToDom();
})();
