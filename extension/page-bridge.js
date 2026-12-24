/**
 * Passive MAIN-world bridge untuk affiliate.shopee.co.id
 * Membaca `product_link` dan metrik riset produk (harga, komisi %, Rp/penjualan,
 * rating, stok, terjual 30 hari/total, umur produk) dari respons JSON yang memang
 * sudah dimuat halaman Shopee Affiliate — tanpa request tambahan sama sekali.
 */
(() => {
  if (window.__shopeeClipperBridgeInstalled) return;
  window.__shopeeClipperBridgeInstalled = true;

  const productLinkMap = {};
  const productMetaMap = {};

  function syncToDom() {
    try {
      document.documentElement.dataset.shopeeProductLinkMap = JSON.stringify(productLinkMap);
      document.documentElement.dataset.shopeeProductMetaMap = JSON.stringify(productMetaMap);
    } catch {
      // ignore
    }
  }

  function normalizeShopeePrice(raw) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return 0;
    // Shopee API sering mengembalikan harga dikali 100.000 (mis. 9900000000 = Rp99.000)
    if (n >= 100000000) return Math.round(n / 100000);
    return Math.round(n);
  }

  function normalizeCommissionRate(raw) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return 0;
    // Bisa berupa 0.12 (12%), 12 (12%), atau 1200 / 12000 (basis point Shopee)
    if (n > 1000) return Number((n / 1000).toFixed(2));
    if (n > 100) return Number((n / 100).toFixed(2));
    if (n <= 1) return Number((n * 100).toFixed(2));
    return Number(n.toFixed(2));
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

      const cardFull = curr.batch_item_for_item_card_full || {};
      const itemId = curr.item_id ?? curr.itemid ?? cardFull.itemid;
      const shopId = curr.shop_id ?? curr.shopid ?? cardFull.shopid;
      const productLink = curr.product_link || curr.productLink;

      if (itemId) {
        const key = String(itemId);

        if (typeof productLink === "string" && /shopee\.co\.id\//i.test(productLink)) {
          const cleanUrl = productLink.split("?")[0];
          if (productLinkMap[key] !== cleanUrl) {
            productLinkMap[key] = cleanUrl;
            updated = true;
          }
        } else if (shopId && !productLinkMap[key]) {
          productLinkMap[key] = `https://shopee.co.id/product/${shopId}/${itemId}`;
          updated = true;
        }

        // Ekstrak metrik riset produk
        const price = normalizeShopeePrice(
          curr.price_min ?? curr.price ?? cardFull.price_min ?? cardFull.price
        );
        const commRate = normalizeCommissionRate(
          curr.default_commission_rate ??
            curr.max_commission_rate ??
            curr.commission_rate ??
            curr.seller_commission_rate
        );
        let commRp = normalizeShopeePrice(
          curr.commission ?? curr.max_commission ?? curr.est_commission
        );
        if (commRp <= 0 && price > 0 && commRate > 0) {
          commRp = Math.round((price * commRate) / 100);
        }

        const sold30d = Number(cardFull.sold ?? curr.sold ?? curr.sales ?? 0) || 0;
        const soldTotal =
          Number(cardFull.historical_sold ?? curr.historical_sold ?? sold30d) || 0;
        const rating =
          Number(
            cardFull.item_rating?.rating_star ??
              curr.item_rating?.rating_star ??
              curr.rating_star ??
              0
          ) || 0;
        const stock = Number(cardFull.stock ?? curr.stock ?? 0) || 0;
        const ctime = Number(cardFull.ctime ?? curr.ctime ?? 0) || 0;

        if (price > 0 || commRate > 0 || soldTotal > 0 || rating > 0) {
          productMetaMap[key] = {
            price,
            commRate,
            commRp,
            sold30d,
            soldTotal,
            rating: rating > 0 ? Number(rating.toFixed(2)) : 0,
            stock,
            ctime,
          };
          updated = true;
        }
      }

      if (curr.data && typeof curr.data === "object") stack.push(curr.data);
      if (Array.isArray(curr.list)) stack.push(curr.list);
      if (Array.isArray(curr.items)) stack.push(curr.items);
    }

    if (updated) syncToDom();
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

  syncToDom();
})();
