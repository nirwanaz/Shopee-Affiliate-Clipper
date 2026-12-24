export function extractShopeeId(url) {
  if (!url) return "";
  const u = String(url).trim();
  // 1. affiliate.shopee.co.id/offer/product_offer/<itemId>
  const mOfferProd = u.match(/\/offer\/product_offer\/(\d+)/i);
  if (mOfferProd) return `ITEM-${mOfferProd[1]}`;

  // 2. shopee.co.id/product/<shopId>/<itemId>
  const mProd = u.match(/shopee\.co\.id\/product\/\d+\/(\d+)/i);
  if (mProd) return `ITEM-${mProd[1]}`;

  // 3. shopee.co.id/<slug>-i.<shopId>.<itemId>
  const mSlug = u.match(/-i\.\d+\.(\d+)/i);
  if (mSlug) return `ITEM-${mSlug[1]}`;

  // 4. shopee.co.id/shop/<shopId> atau /offer/brand_offer/<shopId>
  const mShop = u.match(/(?:\/shop\/|\/offer\/brand_offer\/)(\d+)/i);
  if (mShop) return `SHOP-${mShop[1]}`;

  // 5. shopee.co.id/<slug>-cat.<catId>
  const mCat = u.match(/-cat\.(\d+)/i);
  if (mCat) return `CAT-${mCat[1]}`;

  // 6. /offer/shopee_offer/<offerId>
  const mShopeeOffer = u.match(/\/offer\/shopee_offer\/(\d+)/i);
  if (mShopeeOffer) return `OFFER-${mShopeeOffer[1]}`;

  return "";
}

export function detectProductCategory(productName, notes = "", itemType = "product") {
  if (itemType === "campaign" || itemType === "promo") {
    return "Promo & Event";
  }

  const text = `${productName || ""} ${notes || ""}`.toLowerCase();

  const rules = [
    {
      category: "Makanan & Minuman",
      pattern:
        /\b(minyak goreng|telor|telur|beras|kopi|teh|susu|snack|keripik|coklat|cokelat|madu|bumbu|sambal|mie|kecap|gula|tepung|kue|biskuit|kurma|frozen|daging|ayam|ikan|sosis|nugget|abon|sirup|minuman|cemilan|camilan|makanan|sunco|bimoli|indomie)\b/i,
    },
    {
      category: "Gadget & Elektronik",
      pattern:
        /\b(tws|headset|earphone|headphone|charger|kabel data|powerbank|power bank|casing|case hp|tripod|speaker|mouse|keyboard|kipas|lampu led|smartwatch|usb|bluetooth|kamera|laptop|ssd|router|modem|hp|handphone|smartphone|tablet|webcam|mic|mikrofon|adaptor|set top box|tv|monitor)\b/i,
    },
    {
      category: "Skincare & Kecantikan",
      pattern:
        /\b(serum|sunscreen|sunblock|facial wash|face wash|toner|moisturizer|pelembab|bedak|lipstik|lipstick|liptint|lip cream|parfum|body lotion|lotion|sabun mandi|shampo|shampoo|conditioner|masker wajah|skincare|makeup|make up|eyebrow|mascara|cushion|micellar|deodorant|kolagen|collagen|retinol|niacinamide|cleanser|exfoliating)\b/i,
    },
    {
      category: "Fashion",
      pattern:
        /\b(baju|kaos|kemeja|celana|rok|gamis|hijab|jilbab|kerudung|jaket|hoodie|sweater|jas hujan|raincoat|sepatu|sandal|sendal|tas|ransel|slingbag|dompet|topi|jam tangan|kacamata|dress|daster|mukena|sarung|kaos kaki|ikat pinggang|kardigan|cardigan|blouse|tunik|pakaian|outfit|jeans|chino)\b/i,
    },
    {
      category: "Rumah Tangga & Dapur",
      pattern:
        /\b(panci|wajan|teflon|gelas|piring|botol minum|tumbler|termos|rak|sapu|pel|keset|sprei|bantal|guling|selimut|handuk|wadah|toples|blender|chopper|pisau|kompor|organizer|deterjen|sabun cuci|tisu|tissue|gantungan|hanger|timbangan dapur|ember|gayung|dispenser|rice cooker|magic com|air fryer|oven|kursi|meja|lemari|gorden|karpet)\b/i,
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
    {
      category: "Promo & Event",
      pattern: /\b(promo|misi|voucher|gratis ongkir|cashback|campaign|flash sale)\b/i,
    },
  ];

  for (const rule of rules) {
    if (rule.pattern.test(text)) {
      return rule.category;
    }
  }

  return "Umum";
}

/**
 * Fungsi read-only yang disuntikkan ke tab aktif saat user mengklik
 * "Tangkap Produk di Halaman Ini". Tidak melakukan auto-click atau request tambahan;
 * hanya membaca elemen yang sudah dirender di layar browser.
 *
 * Mendukung:
 * - affiliate.shopee.co.id/offer/product_offer (Penawaran Produk)
 * - affiliate.shopee.co.id/offer/brand_offer (Komisi XTRA / Toko)
 * - affiliate.shopee.co.id/offer/shopee_offer (Penawaran Shopee)
 * - affiliate.shopee.co.id/campaign/campaign_list (Promosi Affiliate)
 * - affiliate.shopee.co.id/offer/offer_for_me (Undangan Komisi)
 * - shopee.co.id (halaman detail produk, pencarian, toko)
 */
export function extractProductsFromPage() {
  const results = [];
  const seenKeys = new Set();

  function cleanText(text) {
    return (text || "").replace(/\s+/g, " ").trim();
  }

  function normalizeImageUrl(imgEl) {
    if (!imgEl) return "";
    const src =
      imgEl.currentSrc ||
      imgEl.getAttribute("src") ||
      imgEl.getAttribute("data-src") ||
      "";
    if (!src || src.startsWith("data:")) return "";
    // Hapus akhiran _tn pada gambar CDN Shopee agar resolusi lebih tajam untuk FB/Threads
    return src.replace(/_tn(\.(?:jpe?g|png|webp))?(\?.*)?$/i, "$1$2");
  }

  function isShopeeProductUrl(href) {
    if (!href) return false;
    return (
      /shopee\.co\.id\/.+-i\.\d+\.\d+/i.test(href) ||
      /shopee\.co\.id\/product\/\d+\/\d+/i.test(href) ||
      /shopee\.co\.id\/shop\/\d+/i.test(href) ||
      /shopee\.co\.id\/.+-cat\.\d+/i.test(href) ||
      /s\.shopee\.co\.id\//i.test(href)
    );
  }

  function isAffiliateOfferUrl(href) {
    if (!href) return false;
    return /affiliate\.shopee\.co\.id\/offer\/(product_offer|brand_offer|shopee_offer)\/\d+/i.test(
      href
    );
  }

  function isIgnoredUiText(text) {
    if (!text) return true;
    const t = text.trim();
    if (t.length < 4 || t.length > 220) return true;
    if (/^Rp\s?[\d.,\s-]+$/i.test(t)) return true;
    if (/^\d+(\.\d+)?\s*(rb|k|jt)?\+?\s*(terjual|sold)/i.test(t)) return true;
    if (
      /^(komisi|commission|estimasi|dapatkan tautan|buat link|get link|bagikan|share|salin|copy|mall|star\+?|xtra|komisi xtra|produk terlaris|lihat rincian|lihat promosi)/i.test(
        t
      )
    ) {
      return true;
    }
    if (/^(hingga\s*)?\d+([.,]\d+)?%$/i.test(t)) return true;
    return false;
  }

  function addItem(item) {
    const productName = cleanText(item.productName);
    const productUrl = (item.productUrl || "").trim();
    if (!productName || productName.length < 3) return;

    const key = productUrl || `${productName.toLowerCase()}::${item.imageUrl || ""}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    const isShortAffiliate = /s\.shopee\.co\.id\//i.test(productUrl);
    const itemType = item.itemType || "product";
    const cleanedNotes = cleanText(item.notes);
    const shopeeId = item.shopeeId || extractShopeeId(productUrl);
    const priceRp = Number(item.priceRp || 0) || 0;
    const commissionPct = Number(item.commissionPct || 0) || 0;
    const commissionRp =
      Number(item.commissionRp || 0) ||
      (priceRp > 0 && commissionPct > 0 ? Math.round((priceRp * commissionPct) / 100) : 0);
    const sold30d = Number(item.sold30d || 0) || 0;
    const soldTotal = Number(item.soldTotal || sold30d || 0) || 0;
    const rating = Number(item.rating || 0) || 0;
    const stock = Number(item.stock || 0) || 0;
    const ageMonths = Number(item.ageMonths || 0) || 0;
    const momentumPct = Number(item.momentumPct || 0) || 0;

    // Skor komposit "Kandidat Teratas" (0-100): bobot Rp/Penjualan + Momentum + Rating + Kebaruan
    let score = 0;
    if (commissionRp > 0) score += Math.min(45, (commissionRp / 25000) * 45);
    if (momentumPct > 0) score += Math.min(25, (momentumPct / 100) * 25);
    else if (soldTotal > 0) score += Math.min(20, Math.log10(soldTotal + 1) * 5);
    if (rating >= 4.5) score += ((rating - 4.5) / 0.5) * 20;
    if (ageMonths > 0 && ageMonths <= 3.0) score += 10;

    results.push({
      shopeeId,
      itemType,
      category: item.category || detectProductCategory(productName, cleanedNotes, itemType),
      productName,
      productUrl,
      shopeeLink: isShortAffiliate ? productUrl : "",
      imageUrl: (item.imageUrl || "").trim(),
      notes: cleanedNotes,
      priceRp,
      commissionPct,
      commissionRp,
      sold30d,
      soldTotal,
      rating,
      stock,
      ageMonths,
      momentumPct,
      score: Math.round(score),
    });
  }

  function getProductLinkMap() {
    try {
      const raw = document.documentElement.dataset.shopeeProductLinkMap;
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function getProductMetaMap() {
    try {
      const raw = document.documentElement.dataset.shopeeProductMetaMap;
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function parseRupiahText(text) {
    if (!text) return 0;
    const m = String(text).match(/Rp\s?([\d.,]+)/i);
    if (!m) return 0;
    const digits = m[1].replace(/[.,]/g, "");
    return Number.parseInt(digits, 10) || 0;
  }

  function parsePercentText(text) {
    if (!text) return 0;
    const m = String(text).match(/(\d+(?:[.,]\d+)?)\s*%/);
    if (!m) return 0;
    return Number.parseFloat(m[1].replace(",", ".")) || 0;
  }

  function parseSoldText(text) {
    if (!text) return 0;
    const m = String(text).match(/(\d+(?:[.,]\d+)?)\s*(rb|k|jt)?/i);
    if (!m) return 0;
    const base = Number.parseFloat(m[1].replace(",", ".")) || 0;
    const unit = (m[2] || "").toLowerCase();
    if (unit === "jt") return Math.round(base * 1000000);
    if (unit === "rb" || unit === "k") return Math.round(base * 1000);
    return Math.round(base);
  }

  const productLinkMap = getProductLinkMap();
  const productMetaMap = getProductMetaMap();

  function resolveDirectProductUrl(rawHref) {
    if (!rawHref) return "";
    const clean = rawHref.split("?")[0];
    // Jika sudah link produk/toko asli shopee.co.id, langsung pakai
    if (/^https?:\/\/(www\.)?shopee\.co\.id\//i.test(clean)) {
      return clean;
    }
    // Jika masih link affiliate.shopee.co.id/offer/product_offer/<itemId>, tukar ke product_link asli
    const m = clean.match(/\/offer\/product_offer\/(\d+)/i);
    if (m && productLinkMap[m[1]]) {
      return productLinkMap[m[1]];
    }
    return clean;
  }

  const host = window.location.hostname.toLowerCase();
  const pathname = window.location.pathname.toLowerCase();
  const currentUrl = window.location.href;

  // =========================================================================
  // 1. DASHBOARD SHOPEE AFFILIATE (affiliate.shopee.co.id)
  // =========================================================================
  if (host.includes("affiliate.shopee")) {
    // 1A. Komisi XTRA / Penawaran Toko (/offer/brand_offer)
    const shopRows = Array.from(document.querySelectorAll("tr.ant-table-row")).filter((row) =>
      row.querySelector(".shop-name-cell")
    );
    if (shopRows.length > 0) {
      for (const row of shopRows) {
        const nameLink = row.querySelector(".shop-name-cell a[href]");
        const title = cleanText(nameLink?.textContent || row.querySelector(".shop-name-cell")?.textContent);
        const img = row.querySelector("img.shop-cover") || row.querySelector(".shop-name-cell img");
        const imageUrl = normalizeImageUrl(img);
        const productUrl = nameLink ? nameLink.href.split("?")[0] : "";

        const tds = row.querySelectorAll("td");
        const periodText = cleanText(tds[2]?.textContent);
        const periodNote =
          periodText && !/tanpa batas/i.test(periodText) ? ` (${periodText})` : "";

        if (title) {
          addItem({
            itemType: "shop",
            productName: title,
            productUrl,
            imageUrl,
            notes: `[Toko] Rekomendasi toko pilihan di Shopee${periodNote}`,
          });
        }
      }
      if (results.length > 0) return results.slice(0, 60);
    }

    // 1B. Penawaran Shopee (/offer/shopee_offer)
    const shopeeOfferRows = Array.from(document.querySelectorAll("tr.ant-table-row")).filter((row) =>
      row.querySelector(".shopee-name-cell")
    );
    if (shopeeOfferRows.length > 0) {
      for (const row of shopeeOfferRows) {
        const nameLink = row.querySelector(".shopee-name-cell a[href]");
        const title = cleanText(
          nameLink?.textContent || row.querySelector(".shopee-name-cell")?.textContent
        );
        const img = row.querySelector(".shopee-name-cell img");
        const imageUrl = normalizeImageUrl(img);
        const productUrl = nameLink ? nameLink.href.split("?")[0] : "";

        const tds = row.querySelectorAll("td");
        const periodText = cleanText(tds[2]?.textContent);
        const offerType = cleanText(tds[3]?.textContent);
        const parts = ["[Promo] Penawaran resmi Shopee"];
        if (offerType) parts.push(`tipe ${offerType}`);
        if (periodText && !/tanpa batas/i.test(periodText)) parts.push(periodText);

        if (title) {
          addItem({
            itemType: "promo",
            productName: title,
            productUrl,
            imageUrl,
            notes: parts.join(" - "),
          });
        }
      }
      if (results.length > 0) return results.slice(0, 60);
    }

    // 1C. Promosi Affiliate (/campaign/campaign_list)
    const campaignCards = Array.from(document.querySelectorAll("div.campaign-card"));
    if (campaignCards.length > 0) {
      for (const card of campaignCards) {
        const title = cleanText(card.querySelector(".content .line1 .title")?.textContent);
        const statusTag = cleanText(card.querySelector(".content .line1 .status-tag")?.textContent);
        const period = cleanText(card.querySelector(".content .line2")?.textContent);
        const img = card.querySelector("img.banner-img");
        const imageUrl = normalizeImageUrl(img);

        const parts = ["[Event] Promo campaign Shopee"];
        if (statusTag) parts.push(statusTag);
        if (period) parts.push(`Periode: ${period}`);

        if (title) {
          addItem({
            itemType: "campaign",
            productName: title,
            productUrl: "",
            imageUrl,
            notes: parts.join(" | "),
          });
        }
      }
      if (results.length > 0) return results.slice(0, 60);
    }

    // 1D. Penawaran Produk & Undangan Komisi (/offer/product_offer, /offer/offer_for_me)
    const affiliateCards = Array.from(document.querySelectorAll(".AffiliateItemCard"));
    for (const card of affiliateCards) {
      const title = cleanText(card.querySelector(".ItemCard__name")?.textContent);
      const img = card.querySelector(".ItemCard__image img") || card.querySelector("img");
      const imageUrl = normalizeImageUrl(img);

      const linkEl =
        card.querySelector('a[href*="shopee.co.id/product/"]') ||
        card.querySelector('a[href*="/offer/product_offer/"]') ||
        card.querySelector("a[href]");
      const rawUrl = linkEl ? linkEl.href : "";
      const productUrl = resolveDirectProductUrl(rawUrl);

      // Ambil harga & terjual dari elemen terpisah agar tidak menempel (mis. Rp9.500 + 478 terjual)
      const priceText = cleanText(card.querySelector(".ItemCardPrice__wrap")?.textContent);
      const soldText = cleanText(card.querySelector(".ItemCardSold__wrap")?.textContent);
      const commText = cleanText(card.querySelector(".commRate")?.textContent);
      const noteParts = [];
      if (priceText) noteParts.push(`Kisaran harga ${priceText}`);
      if (soldText) noteParts.push(soldText);
      const notes = noteParts.join(", ");

      // Gabungkan metrik pasif dari page-bridge.js + fallback dari DOM kartu
      const itemIdMatch = rawUrl.match(/\/offer\/product_offer\/(\d+)/i);
      const meta = (itemIdMatch && productMetaMap[itemIdMatch[1]]) || {};
      const priceRp = meta.price || parseRupiahText(priceText);
      const commissionPct = meta.commRate || parsePercentText(commText);
      const commissionRp =
        meta.commRp || (priceRp > 0 && commissionPct > 0 ? Math.round((priceRp * commissionPct) / 100) : 0);
      const sold30d = meta.sold30d || 0;
      const soldTotal = meta.soldTotal || parseSoldText(soldText);
      const rating = meta.rating || 0;
      const stock = meta.stock || 0;
      const ageMonths =
        meta.ctime > 0
          ? Number((((Date.now() / 1000) - meta.ctime) / (30 * 86400)).toFixed(1))
          : 0;
      let momentumPct = 0;
      if (sold30d > 0 && soldTotal > 0) {
        momentumPct = Math.min(100, Math.round((sold30d / soldTotal) * 100));
      } else if (ageMonths > 0 && ageMonths <= 3 && soldTotal >= 50) {
        momentumPct = Math.min(100, Math.round((soldTotal / Math.max(ageMonths, 0.5)) / 5));
      }

      if (title && imageUrl) {
        addItem({
          itemType: "product",
          productName: title,
          productUrl,
          imageUrl,
          notes,
          priceRp,
          commissionPct,
          commissionRp,
          sold30d,
          soldTotal,
          rating,
          stock,
          ageMonths,
          momentumPct,
        });
      }
    }

    if (results.length > 0) {
      return results.slice(0, 60);
    }

    // 1E. Fallback generik jika suatu saat Shopee mengubah nama class kartu
    if (!pathname.includes("/creative/product_feed")) {
      const productImages = Array.from(document.querySelectorAll("img")).filter((img) => {
        const rect = img.getBoundingClientRect();
        if (rect.width < 60 || rect.height < 60) return false;
        const src = normalizeImageUrl(img);
        return (
          /susercontent\.com|shopee\.co\.id\/file|shopee\.sg\/file|shopeemobile/i.test(src) ||
          rect.width >= 110
        );
      });

      for (const img of productImages) {
        let card = img.parentElement;
        for (let depth = 0; depth < 6 && card && card.parentElement; depth++) {
          const textLen = cleanText(card.textContent).length;
          const imgCount = card.querySelectorAll("img").length;
          if (imgCount > 3 && textLen > 400) {
            card = card.firstElementChild || card;
            break;
          }
          if (textLen >= 25 && (card.querySelector("button, a") || textLen >= 45)) {
            break;
          }
          card = card.parentElement;
        }
        if (!card) continue;

        const imageUrl = normalizeImageUrl(img);
        let title = cleanText(img.getAttribute("alt"));
        if (isIgnoredUiText(title)) title = "";

        if (!title) {
          const titleEl = card.querySelector(
            '[class*="title"], [class*="name"], [class*="Title"], [class*="Name"], a[title], h2, h3, h4'
          );
          const candidate = cleanText(titleEl?.getAttribute("title") || titleEl?.textContent);
          if (!isIgnoredUiText(candidate)) title = candidate;
        }

        if (!title) {
          const textCandidates = Array.from(card.querySelectorAll("div, span, p, a"))
            .filter((el) => el.children.length === 0)
            .map((el) => cleanText(el.textContent))
            .filter((t) => !isIgnoredUiText(t));

          if (textCandidates.length > 0) {
            textCandidates.sort((a, b) => b.length - a.length);
            title = textCandidates[0];
          }
        }

        const links = Array.from(card.querySelectorAll("a[href]")).map((a) => a.href);
        const directShopeeUrl = links.find((href) => isShopeeProductUrl(href));
        const offerUrl = links.find((href) => isAffiliateOfferUrl(href));
        const productUrl = (directShopeeUrl || offerUrl || "").split("?")[0];

        if (title && imageUrl) {
          addItem({
            itemType: "product",
            productName: title,
            productUrl,
            imageUrl,
            notes: "",
          });
        }
      }
    }

    if (results.length > 0) {
      return results.slice(0, 60);
    }
  }

  // =========================================================================
  // 2. Halaman Detail 1 Produk Shopee (shopee.co.id)
  // =========================================================================
  const isSingleProductPage =
    /shopee\.co\.id\/.+-i\.\d+\.\d+/i.test(currentUrl) ||
    /shopee\.co\.id\/product\/\d+\/\d+/i.test(currentUrl);

  if (isSingleProductPage) {
    const ogTitle =
      document.querySelector('meta[property="og:title"]')?.getAttribute("content") ||
      document.querySelector("h1")?.textContent ||
      document.title;
    const ogImage =
      document.querySelector('meta[property="og:image"]')?.getAttribute("content") ||
      normalizeImageUrl(document.querySelector("img"));

    const cleanedTitle = cleanText(ogTitle).replace(/\s*\|\s*Shopee Indonesia$/i, "");
    addItem({
      itemType: "product",
      productName: cleanedTitle,
      productUrl: currentUrl.split("?")[0],
      imageUrl: ogImage,
      notes: "",
    });
  }

  // =========================================================================
  // 3. Halaman Pencarian / Toko Shopee (shopee.co.id)
  // =========================================================================
  const anchors = Array.from(document.querySelectorAll("a[href]"));
  for (const a of anchors) {
    const href = a.href;
    if (!isShopeeProductUrl(href) && !isAffiliateOfferUrl(href)) continue;

    const card = a.closest("li, article, [class*='card'], [class*='item'], div") || a;
    const img = a.querySelector("img") || card.querySelector("img");
    const imageUrl = normalizeImageUrl(img);

    let title =
      cleanText(a.getAttribute("title")) ||
      cleanText(img?.getAttribute("alt")) ||
      "";

    if (isIgnoredUiText(title)) {
      const textCandidates = Array.from(card.querySelectorAll("div, span, p, h2, h3, h4"))
        .map((el) => cleanText(el.textContent))
        .filter((t) => !isIgnoredUiText(t));
      if (textCandidates.length > 0) {
        title = textCandidates[0];
      }
    }

    const priceMatch = cleanText(card.textContent).match(/Rp\s?[\d.,]+/i);
    const notes = priceMatch ? `Kisaran harga ${priceMatch[0]}` : "";

    addItem({
      itemType: "product",
      productName: title,
      productUrl: href.split("?")[0],
      imageUrl,
      notes,
    });
  }

  return results.slice(0, 60);
}
