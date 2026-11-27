import type { AppConfig } from "../config.js";
import type { AffiliateItem, PublishResult } from "../types.js";

interface GraphApiResponse {
  id?: string;
  post_id?: string;
  error?: {
    message?: string;
    code?: number;
    error_subcode?: number;
  };
}

export class FacebookPublisher {
  private pageId?: string;
  private accessToken?: string;
  private graphVersion: string;
  private linkInComment: boolean;
  private commentLinkPrefix: string;
  private dryRun: boolean;

  constructor(config: AppConfig) {
    this.pageId = config.fbPageId;
    this.accessToken = config.fbPageAccessToken;
    this.graphVersion = config.fbGraphVersion;
    this.linkInComment = config.linkInComment;
    this.commentLinkPrefix = config.commentLinkPrefix;
    this.dryRun = config.dryRun;
  }

  async publish(item: AffiliateItem, caption: string): Promise<PublishResult> {
    const commentMessage = `${this.commentLinkPrefix}\n${item.shopeeLink}`;

    if (this.dryRun) {
      console.log("\n[Facebook][DRY-RUN] Akan memposting ke Facebook Page:");
      console.log("  Mode     :", item.imageUrl ? "Photo Post" : "Text Post");
      if (item.imageUrl) console.log("  Image URL:", item.imageUrl);
      console.log("  Caption  :", caption);
      if (this.linkInComment) {
        console.log("  Comment 1:", commentMessage);
      }
      return {
        platform: "facebook",
        success: true,
        postId: "dry_run_fb_post_id",
        commentId: this.linkInComment ? "dry_run_fb_comment_id" : undefined,
      };
    }

    if (!this.pageId || !this.accessToken) {
      return {
        platform: "facebook",
        success: false,
        error: "FB_PAGE_ID atau FB_PAGE_ACCESS_TOKEN belum diisi.",
      };
    }

    try {
      const baseUrl = `https://graph.facebook.com/${this.graphVersion}`;
      const endpoint = item.imageUrl
        ? `${baseUrl}/${encodeURIComponent(this.pageId)}/photos`
        : `${baseUrl}/${encodeURIComponent(this.pageId)}/feed`;

      const body = new URLSearchParams();
      body.set("access_token", this.accessToken);

      if (item.imageUrl) {
        body.set("url", item.imageUrl);
        body.set("caption", caption);
      } else {
        body.set("message", caption);
      }

      const postRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      const postData = (await postRes.json()) as GraphApiResponse;

      if (!postRes.ok || postData.error) {
        throw new Error(postData.error?.message || `Facebook API HTTP ${postRes.status}`);
      }

      // For /photos, post_id is the actual feed post ID suitable for commenting
      const postId = postData.post_id || postData.id;
      if (!postId) {
        throw new Error("Facebook API tidak mengembalikan post ID.");
      }

      let commentId: string | undefined;
      if (this.linkInComment) {
        const commentBody = new URLSearchParams();
        commentBody.set("access_token", this.accessToken);
        commentBody.set("message", commentMessage);

        const commentRes = await fetch(`${baseUrl}/${encodeURIComponent(postId)}/comments`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: commentBody,
        });
        const commentData = (await commentRes.json()) as GraphApiResponse;

        if (!commentRes.ok || commentData.error) {
          throw new Error(
            `Postingan berhasil (${postId}), tetapi gagal auto-comment: ${
              commentData.error?.message || `HTTP ${commentRes.status}`
            }`
          );
        }
        commentId = commentData.id;
      }

      return {
        platform: "facebook",
        success: true,
        postId,
        commentId,
      };
    } catch (error) {
      return {
        platform: "facebook",
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
