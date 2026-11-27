import type { AppConfig } from "../config.js";
import type { AffiliateItem, PublishResult } from "../types.js";

const THREADS_API_BASE = "https://graph.threads.net/v1.0";

interface ThreadsApiResponse {
  id?: string;
  error?: {
    message?: string;
    code?: number;
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ThreadsPublisher {
  private userId?: string;
  private accessToken?: string;
  private linkInComment: boolean;
  private commentLinkPrefix: string;
  private dryRun: boolean;

  constructor(config: AppConfig) {
    this.userId = config.threadsUserId;
    this.accessToken = config.threadsAccessToken;
    this.linkInComment = config.linkInComment;
    this.commentLinkPrefix = config.commentLinkPrefix;
    this.dryRun = config.dryRun;
  }

  async publish(item: AffiliateItem, caption: string): Promise<PublishResult> {
    const replyMessage = `${this.commentLinkPrefix}\n${item.shopeeLink}`;

    if (this.dryRun) {
      console.log("\n[Threads][DRY-RUN] Akan memposting ke Threads:");
      console.log("  Mode     :", item.imageUrl ? "IMAGE" : "TEXT");
      if (item.imageUrl) console.log("  Image URL:", item.imageUrl);
      console.log("  Text     :", caption);
      if (this.linkInComment) {
        console.log("  Reply 1  :", replyMessage);
      }
      return {
        platform: "threads",
        success: true,
        postId: "dry_run_threads_post_id",
        commentId: this.linkInComment ? "dry_run_threads_reply_id" : undefined,
      };
    }

    if (!this.userId || !this.accessToken) {
      return {
        platform: "threads",
        success: false,
        error: "THREADS_USER_ID atau THREADS_ACCESS_TOKEN belum diisi.",
      };
    }

    try {
      // Step 1: Create media container for main post
      const mainParams: Record<string, string> = {
        media_type: item.imageUrl ? "IMAGE" : "TEXT",
        text: caption,
      };
      if (item.imageUrl) {
        mainParams.image_url = item.imageUrl;
      }

      const creationId = await this.createContainer(mainParams);

      // Threads recommends waiting briefly before publishing media containers
      await sleep(item.imageUrl ? 4000 : 1500);

      // Step 2: Publish main post
      const postId = await this.publishContainer(creationId);

      // Step 3: Auto-reply with Shopee affiliate link
      let replyId: string | undefined;
      if (this.linkInComment) {
        await sleep(2000);
        const replyCreationId = await this.createContainer({
          media_type: "TEXT",
          text: replyMessage,
          reply_to_id: postId,
        });
        await sleep(1500);
        replyId = await this.publishContainer(replyCreationId);
      }

      return {
        platform: "threads",
        success: true,
        postId,
        commentId: replyId,
      };
    } catch (error) {
      return {
        platform: "threads",
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async createContainer(params: Record<string, string>): Promise<string> {
    const body = new URLSearchParams(params);
    body.set("access_token", this.accessToken!);

    const res = await fetch(`${THREADS_API_BASE}/${encodeURIComponent(this.userId!)}/threads`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const data = (await res.json()) as ThreadsApiResponse;

    if (!res.ok || data.error || !data.id) {
      throw new Error(data.error?.message || `Gagal membuat container Threads (HTTP ${res.status})`);
    }
    return data.id;
  }

  private async publishContainer(creationId: string): Promise<string> {
    const body = new URLSearchParams({
      creation_id: creationId,
      access_token: this.accessToken!,
    });

    const res = await fetch(
      `${THREADS_API_BASE}/${encodeURIComponent(this.userId!)}/threads_publish`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      }
    );
    const data = (await res.json()) as ThreadsApiResponse;

    if (!res.ok || data.error || !data.id) {
      throw new Error(data.error?.message || `Gagal publish Threads (HTTP ${res.status})`);
    }
    return data.id;
  }
}
