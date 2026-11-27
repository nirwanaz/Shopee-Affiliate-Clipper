export type PlatformName = "facebook" | "threads";

export type QueueStatus = "pending" | "posted" | "partial" | "failed";

export interface AffiliateUserConfig {
  userId: string;
  displayName?: string;
  /** Gaya bahasa unik per user agar caption antar anggota tim tidak identik */
  tone?: string;
  fbPageId?: string;
  fbPageAccessToken?: string;
  threadsUserId?: string;
  threadsAccessToken?: string;
}

export interface AffiliateItem {
  /** 1-based row number in Google Sheets (row 1 is header, data starts at row 2) */
  rowNumber: number;
  id: string;
  userId?: string;
  productId?: string;
  productName: string;
  shopeeLink: string;
  imageUrl?: string;
  notes?: string;
  category?: string;
  manualCaption?: string;
  platforms: PlatformName[];
  status: QueueStatus;
  postedAt?: string;
  fbPostId?: string;
  threadsPostId?: string;
  errorLog?: string;
}

export interface GeneratedCaption {
  facebook: string;
  threads: string;
  source: "manual" | "gemini" | "fallback";
}

export interface PublishResult {
  platform: PlatformName;
  success: boolean;
  postId?: string;
  commentId?: string;
  error?: string;
}

export interface SheetUpdatePayload {
  status: QueueStatus;
  postedAt: string;
  fbPostId?: string;
  threadsPostId?: string;
  errorLog?: string;
  generatedCaption?: string;
}
