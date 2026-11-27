import "dotenv/config";
import type { AffiliateUserConfig } from "./types.js";

export type QueueMode = "single" | "team";

export interface AppConfig {
  queueMode: QueueMode;
  googleSpreadsheetId: string;
  googleSheetName: string;
  googleUserQueuesSheetName: string;
  googleApplicationCredentials?: string;
  googleServiceAccountJson?: string;

  geminiApiKey?: string;
  geminiModel: string;

  fbPageId?: string;
  fbPageAccessToken?: string;
  fbGraphVersion: string;

  threadsUserId?: string;
  threadsAccessToken?: string;

  /** Daftar akun tim (diisi via USERS_CONFIG_JSON di .env / GitHub Secrets) */
  users: AffiliateUserConfig[];

  linkInComment: boolean;
  commentLinkPrefix: string;
  maxItemsPerRun: number;
  dryRun: boolean;
  useSample: boolean;
}

function parseBool(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value === "") return defaultValue;
  return ["true", "1", "yes", "on"].includes(value.toLowerCase());
}

function parsePositiveInt(value: string | undefined, defaultValue: number): number {
  if (!value) return defaultValue;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
}

function parseUsersConfig(raw: string | undefined): AffiliateUserConfig[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();
  const jsonText = trimmed.startsWith("[")
    ? trimmed
    : Buffer.from(trimmed, "base64").toString("utf8");
  const parsed = JSON.parse(jsonText) as AffiliateUserConfig[];
  if (!Array.isArray(parsed)) {
    throw new Error("USERS_CONFIG_JSON harus berupa array JSON.");
  }
  return parsed
    .filter((u) => u && typeof u.userId === "string" && u.userId.trim().length > 0)
    .map((u) => ({
      ...u,
      userId: u.userId.trim().toLowerCase(),
    }));
}

export function loadConfig(argv: string[] = process.argv.slice(2)): AppConfig {
  const dryRunFlag = argv.includes("--dry-run");
  const sampleFlag = argv.includes("--sample");
  const users = parseUsersConfig(process.env.USERS_CONFIG_JSON);

  const explicitMode = process.env.QUEUE_MODE?.trim().toLowerCase();
  const queueMode: QueueMode =
    explicitMode === "team" || (explicitMode !== "single" && users.length > 0)
      ? "team"
      : "single";

  return {
    queueMode,
    googleSpreadsheetId: process.env.GOOGLE_SPREADSHEET_ID?.trim() ?? "",
    googleSheetName: process.env.GOOGLE_SHEET_NAME?.trim() || "Sheet1",
    googleUserQueuesSheetName:
      process.env.GOOGLE_USER_QUEUES_SHEET_NAME?.trim() || "User_Queues",
    googleApplicationCredentials: process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim() || undefined,
    googleServiceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim() || undefined,

    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || undefined,
    geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash",

    fbPageId: process.env.FB_PAGE_ID?.trim() || undefined,
    fbPageAccessToken: process.env.FB_PAGE_ACCESS_TOKEN?.trim() || undefined,
    fbGraphVersion: process.env.FB_GRAPH_VERSION?.trim() || "v22.0",

    threadsUserId: process.env.THREADS_USER_ID?.trim() || undefined,
    threadsAccessToken: process.env.THREADS_ACCESS_TOKEN?.trim() || undefined,

    users,

    linkInComment: parseBool(process.env.LINK_IN_COMMENT, true),
    commentLinkPrefix: process.env.COMMENT_LINK_PREFIX?.trim() || "Link Shopee-nya di sini ya 👇",
    maxItemsPerRun: parsePositiveInt(process.env.MAX_ITEMS_PER_RUN, 1),
    dryRun: dryRunFlag || parseBool(process.env.DRY_RUN, false),
    useSample: sampleFlag,
  };
}
