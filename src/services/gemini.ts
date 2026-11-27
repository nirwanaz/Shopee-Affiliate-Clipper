import type { AppConfig } from "../config.js";
import type { AffiliateItem, GeneratedCaption } from "../types.js";

const THREADS_MAX_CHARS = 500;

function truncateForThreads(text: string): string {
  const cleaned = text.trim();
  if (cleaned.length <= THREADS_MAX_CHARS) return cleaned;
  return `${cleaned.slice(0, THREADS_MAX_CHARS - 3).trimEnd()}...`;
}

function buildFallbackCaption(item: AffiliateItem, linkInComment: boolean): GeneratedCaption {
  const notesPart = item.notes ? `\n\n${item.notes}` : "";
  const cta = linkInComment
    ? "\n\nLink produknya aku taruh di komentar/balasan pertama ya 👇"
    : `\n\nCek produknya di sini: ${item.shopeeLink}`;

  const base = `Rekomendasi hari ini: ${item.productName}${notesPart}${cta}`;
  return {
    facebook: base,
    threads: truncateForThreads(base),
    source: "fallback",
  };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
  error?: {
    message?: string;
  };
}

export class CaptionService {
  private apiKey?: string;
  private model: string;
  private linkInComment: boolean;

  constructor(config: AppConfig) {
    this.apiKey = config.geminiApiKey;
    this.model = config.geminiModel;
    this.linkInComment = config.linkInComment;
  }

  async resolveCaption(item: AffiliateItem, userTone?: string): Promise<GeneratedCaption> {
    // Hybrid mode: if user wrote a manual caption in Google Sheets, use it directly
    if (item.manualCaption && item.manualCaption.trim().length > 0) {
      const manual = item.manualCaption.trim();
      const fbText = this.linkInComment ? manual : `${manual}\n\n${item.shopeeLink}`;
      const threadsText = this.linkInComment
        ? truncateForThreads(manual)
        : truncateForThreads(`${manual}\n\n${item.shopeeLink}`);

      return {
        facebook: fbText,
        threads: threadsText,
        source: "manual",
      };
    }

    // If no Gemini API key is configured, fall back cleanly
    if (!this.apiKey) {
      console.warn(
        `[Caption] GEMINI_API_KEY belum diset dan caption kosong untuk "${item.productName}". Menggunakan template fallback.`
      );
      return buildFallbackCaption(item, this.linkInComment);
    }

    try {
      return await this.generateWithGemini(item, userTone);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.warn(`[Caption] Gagal generate via Gemini (${msg}). Menggunakan template fallback.`);
      return buildFallbackCaption(item, this.linkInComment);
    }
  }

  private async generateWithGemini(
    item: AffiliateItem,
    userTone?: string
  ): Promise<GeneratedCaption> {
    const ctaRule = this.linkInComment
      ? 'Jangan sertakan URL apapun di caption utama. Akhiri dengan ajakan halus bahwa link produk/promo ada di kolom komentar/balasan pertama.'
      : `Sertakan link ini di akhir caption: ${item.shopeeLink}`;

    const notesLower = (item.notes || "").toLowerCase();
    let contentTypeInstruction = "Tipe konten: Rekomendasi produk satuan.";
    if (notesLower.startsWith("[toko]")) {
      contentTypeInstruction =
        "Tipe konten: Rekomendasi Toko/Brand terpercaya di Shopee (ajak audiens cek katalog toko tersebut, bukan hanya 1 barang).";
    } else if (notesLower.startsWith("[promo]")) {
      contentTypeInstruction =
        "Tipe konten: Info penawaran/kategori promo resmi Shopee (fokus pada manfaat berbelanja hemat di halaman promo tersebut).";
    } else if (notesLower.startsWith("[event]")) {
      contentTypeInstruction =
        "Tipe konten: Info event/campaign promosi Shopee (tonjolkan periode promo jika tersedia dan ajak audiens jangan sampai ketinggalan).";
    }

    const toneLine = userTone
      ? `Gaya bahasa khusus akun ini: ${userTone}`
      : "Gaya bahasa: santai, jujur, dan persuasif seperti teman yang merekomendasikan barang bagus.";

    const prompt = [
      "Kamu adalah copywriter media sosial Indonesia yang natural (bukan seperti spam/robot).",
      contentTypeInstruction,
      toneLine,
      "Buat 2 variasi caption dalam Bahasa Indonesia berdasarkan informasi berikut:",
      `- Kategori: ${item.category || "Umum"}`,
      `- Nama Produk / Toko / Promo: ${item.productName}`,
      `- Catatan/Info Tambahan: ${item.notes || "Tidak ada catatan tambahan, fokus pada manfaat umum."}`,
      "",
      "Aturan:",
      `1. ${ctaRule}`,
      "2. Untuk Facebook: 2-4 kalimat, enak dibaca, boleh pakai 1-3 emoji yang relevan, dan 2-3 hashtag singkat sesuai kategori.",
      "3. Untuk Threads: lebih ringkas & conversational (maksimal 380 karakter), tanpa hashtag berlebihan.",
      "4. Jangan mengarang harga, diskon, atau menyebut kata 'komisi'/'affiliate' jika tidak diminta.",
      '5. Balas HANYA dalam format JSON valid: {"facebook": "...", "threads": "..."} tanpa markdown code fence.',
    ].join("\n");

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.model
    )}:generateContent?key=${encodeURIComponent(this.apiKey!)}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          responseMimeType: "application/json",
        },
      }),
    });

    const data = (await res.json()) as GeminiResponse;
    if (!res.ok) {
      throw new Error(data.error?.message || `HTTP ${res.status}`);
    }

    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!rawText) {
      throw new Error("Respons Gemini kosong");
    }

    const cleanedJson = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleanedJson) as { facebook?: string; threads?: string };

    if (!parsed.facebook || !parsed.threads) {
      throw new Error("Format JSON Gemini tidak lengkap");
    }

    return {
      facebook: parsed.facebook.trim(),
      threads: truncateForThreads(parsed.threads),
      source: "gemini",
    };
  }
}
