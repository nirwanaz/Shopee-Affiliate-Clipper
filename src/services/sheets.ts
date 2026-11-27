import { sheets as createSheetsClient, type sheets_v4 } from "@googleapis/sheets";
import { GoogleAuth } from "google-auth-library";
import type { AppConfig } from "../config.js";
import type { AffiliateItem, PlatformName, QueueStatus, SheetUpdatePayload } from "../types.js";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

function parseServiceAccountCredentials(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as Record<string, unknown>;
  }
  const decoded = Buffer.from(trimmed, "base64").toString("utf8");
  return JSON.parse(decoded) as Record<string, unknown>;
}

function parsePlatforms(raw: string | undefined): PlatformName[] {
  if (!raw || !raw.trim()) {
    return ["facebook", "threads"];
  }
  const parts = raw
    .split(/[,;|]/)
    .map((p) => p.trim().toLowerCase())
    .filter((p): p is PlatformName => p === "facebook" || p === "threads");

  return parts.length > 0 ? Array.from(new Set(parts)) : ["facebook", "threads"];
}

function parseStatus(raw: string | undefined): QueueStatus {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (normalized === "posted" || normalized === "partial" || normalized === "failed") {
    return normalized;
  }
  return "pending";
}

export class SheetsService {
  private client: sheets_v4.Sheets;
  private spreadsheetId: string;
  private sheetName: string;
  private userQueuesSheetName: string;

  constructor(config: AppConfig) {
    if (!config.googleSpreadsheetId) {
      throw new Error("GOOGLE_SPREADSHEET_ID belum diisi di .env / Secrets.");
    }

    let auth: GoogleAuth;
    if (config.googleServiceAccountJson) {
      const credentials = parseServiceAccountCredentials(config.googleServiceAccountJson);
      auth = new GoogleAuth({ credentials, scopes: SCOPES });
    } else if (config.googleApplicationCredentials) {
      auth = new GoogleAuth({
        keyFile: config.googleApplicationCredentials,
        scopes: SCOPES,
      });
    } else {
      throw new Error(
        "Autentikasi Google belum diset. Isi GOOGLE_APPLICATION_CREDENTIALS atau GOOGLE_SERVICE_ACCOUNT_JSON."
      );
    }

    this.client = createSheetsClient({ version: "v4", auth });
    this.spreadsheetId = config.googleSpreadsheetId;
    this.sheetName = config.googleSheetName;
    this.userQueuesSheetName = config.googleUserQueuesSheetName;
  }

  /**
   * Mode Single-User (Sheet1, kolom A-L):
   * A: id | B: product_name | C: shopee_link | D: image_url | E: notes | F: caption
   * G: platforms | H: status | I: posted_at | J: fb_post_id | K: threads_post_id | L: error_log
   */
  async getPendingItems(limit: number): Promise<AffiliateItem[]> {
    const range = `${this.sheetName}!A2:L`;
    const response = await this.client.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range,
    });

    const rows = response.data.values ?? [];
    const pending: AffiliateItem[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] ?? [];
      const rowNumber = i + 2;
      const productName = String(row[1] ?? "").trim();
      const shopeeLink = String(row[2] ?? "").trim();
      const status = parseStatus(row[7] ? String(row[7]) : undefined);

      if (!productName || !shopeeLink || status !== "pending") {
        continue;
      }

      pending.push({
        rowNumber,
        id: String(row[0] ?? rowNumber).trim(),
        productName,
        shopeeLink,
        imageUrl: row[3] ? String(row[3]).trim() : undefined,
        notes: row[4] ? String(row[4]).trim() : undefined,
        manualCaption: row[5] ? String(row[5]).trim() : undefined,
        platforms: parsePlatforms(row[6] ? String(row[6]) : undefined),
        status,
        postedAt: row[8] ? String(row[8]).trim() : undefined,
        fbPostId: row[9] ? String(row[9]).trim() : undefined,
        threadsPostId: row[10] ? String(row[10]).trim() : undefined,
        errorLog: row[11] ? String(row[11]).trim() : undefined,
      });

      if (pending.length >= limit) break;
    }

    return pending;
  }

  async updateItemResult(rowNumber: number, update: SheetUpdatePayload): Promise<void> {
    const updates: sheets_v4.Schema$ValueRange[] = [
      {
        range: `${this.sheetName}!H${rowNumber}:L${rowNumber}`,
        values: [
          [
            update.status,
            update.postedAt,
            update.fbPostId ?? "",
            update.threadsPostId ?? "",
            update.errorLog ?? "",
          ],
        ],
      },
    ];

    if (update.generatedCaption) {
      updates.push({
        range: `${this.sheetName}!F${rowNumber}`,
        values: [[update.generatedCaption]],
      });
    }

    await this.client.spreadsheets.values.batchUpdate({
      spreadsheetId: this.spreadsheetId,
      requestBody: {
        valueInputOption: "USER_ENTERED",
        data: updates,
      },
    });
  }

  /**
   * Mode Tim Multi-User (User_Queues, kolom A-O):
   * A: queue_id | B: user_id | C: product_id | D: product_name | E: shopee_link | F: image_url
   * G: notes | H: category | I: caption | J: platforms | K: status | L: posted_at
   * M: fb_post_id | N: threads_post_id | O: error_log
   */
  async getPendingTeamItems(userId: string, limit: number): Promise<AffiliateItem[]> {
    const normalizedTarget = userId.trim().toLowerCase();
    const range = `${this.userQueuesSheetName}!A2:O`;
    const response = await this.client.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range,
    });

    const rows = response.data.values ?? [];
    const pending: AffiliateItem[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] ?? [];
      const rowNumber = i + 2;
      const rowUserId = String(row[1] ?? "").trim().toLowerCase();
      const productName = String(row[3] ?? "").trim();
      const shopeeLink = String(row[4] ?? "").trim();
      const status = parseStatus(row[10] ? String(row[10]) : undefined);

      if (rowUserId !== normalizedTarget || !productName || !shopeeLink || status !== "pending") {
        continue;
      }

      pending.push({
        rowNumber,
        id: String(row[0] ?? rowNumber).trim(),
        userId: rowUserId,
        productId: row[2] ? String(row[2]).trim() : undefined,
        productName,
        shopeeLink,
        imageUrl: row[5] ? String(row[5]).trim() : undefined,
        notes: row[6] ? String(row[6]).trim() : undefined,
        category: row[7] ? String(row[7]).trim() : "Umum",
        manualCaption: row[8] ? String(row[8]).trim() : undefined,
        platforms: parsePlatforms(row[9] ? String(row[9]) : undefined),
        status,
        postedAt: row[11] ? String(row[11]).trim() : undefined,
        fbPostId: row[12] ? String(row[12]).trim() : undefined,
        threadsPostId: row[13] ? String(row[13]).trim() : undefined,
        errorLog: row[14] ? String(row[14]).trim() : undefined,
      });

      if (pending.length >= limit) break;
    }

    return pending;
  }

  async updateTeamItemResult(rowNumber: number, update: SheetUpdatePayload): Promise<void> {
    const updates: sheets_v4.Schema$ValueRange[] = [
      {
        range: `${this.userQueuesSheetName}!K${rowNumber}:O${rowNumber}`,
        values: [
          [
            update.status,
            update.postedAt,
            update.fbPostId ?? "",
            update.threadsPostId ?? "",
            update.errorLog ?? "",
          ],
        ],
      },
    ];

    if (update.generatedCaption) {
      updates.push({
        range: `${this.userQueuesSheetName}!I${rowNumber}`,
        values: [[update.generatedCaption]],
      });
    }

    await this.client.spreadsheets.values.batchUpdate({
      spreadsheetId: this.spreadsheetId,
      requestBody: {
        valueInputOption: "USER_ENTERED",
        data: updates,
      },
    });
  }
}
