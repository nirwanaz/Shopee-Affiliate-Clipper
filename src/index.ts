import { loadConfig, type AppConfig } from "./config.js";
import { FacebookPublisher } from "./services/facebook.js";
import { CaptionService } from "./services/gemini.js";
import { SheetsService } from "./services/sheets.js";
import { ThreadsPublisher } from "./services/threads.js";
import type { AffiliateItem, AffiliateUserConfig, PublishResult, QueueStatus } from "./types.js";

function formatWibTimestamp(date: Date = new Date()): string {
  return (
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(date) + " WIB"
  );
}

function getSampleItems(userId?: string): AffiliateItem[] {
  return [
    {
      rowNumber: 2,
      id: "SAMPLE-01",
      userId,
      productId: "PRD-1",
      productName: "TWS Bluetooth Baseus Bowie WM01",
      shopeeLink: "https://s.shopee.co.id/contoh-link-affiliate",
      imageUrl: "https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=1080",
      notes: "Baterai tahan hingga 25 jam, ukuran compact nyaman di telinga, cocok buat kerja & olahraga.",
      category: "Gadget & Elektronik",
      manualCaption: undefined,
      platforms: ["facebook", "threads"],
      status: "pending",
    },
  ];
}

function computeStatus(results: PublishResult[]): QueueStatus {
  const succeeded = results.filter((r) => r.success).length;
  if (succeeded === results.length && results.length > 0) return "posted";
  if (succeeded > 0) return "partial";
  return "failed";
}

async function processItems(params: {
  items: AffiliateItem[];
  config: AppConfig;
  captionService: CaptionService;
  fbPublisher: FacebookPublisher;
  threadsPublisher: ThreadsPublisher;
  sheetsService?: SheetsService;
  isTeamMode: boolean;
  userTone?: string;
}): Promise<boolean> {
  const {
    items,
    config,
    captionService,
    fbPublisher,
    threadsPublisher,
    sheetsService,
    isTeamMode,
    userTone,
  } = params;

  let hasFatalFailure = false;

  for (const item of items) {
    console.log(`\n------------------------------------------`);
    console.log(
      `[Item #${item.id}${item.userId ? ` | User: ${item.userId}` : ""} | Baris ${item.rowNumber}] ${item.productName}`
    );
    console.log(
      `Kategori: ${item.category || "Umum"} | Target platform: ${item.platforms.join(", ")}`
    );

    const caption = await captionService.resolveCaption(item, userTone);
    console.log(`[Caption] Sumber: ${caption.source}`);

    const results: PublishResult[] = [];

    for (const platform of item.platforms) {
      if (platform === "facebook") {
        results.push(await fbPublisher.publish(item, caption.facebook));
      } else if (platform === "threads") {
        results.push(await threadsPublisher.publish(item, caption.threads));
      }
    }

    const fbResult = results.find((r) => r.platform === "facebook");
    const threadsResult = results.find((r) => r.platform === "threads");
    const status = computeStatus(results);
    const errors = results
      .filter((r) => !r.success && r.error)
      .map((r) => `[${r.platform}] ${r.error}`)
      .join(" | ");

    console.log(`\n[Hasil Item #${item.id}] Status: ${status.toUpperCase()}`);
    if (fbResult) {
      console.log(
        `  Facebook : ${fbResult.success ? `OK (post=${fbResult.postId})` : `GAGAL (${fbResult.error})`}`
      );
    }
    if (threadsResult) {
      console.log(
        `  Threads  : ${threadsResult.success ? `OK (post=${threadsResult.postId})` : `GAGAL (${threadsResult.error})`}`
      );
    }

    if (status === "failed") {
      hasFatalFailure = true;
    }

    if (sheetsService && !config.dryRun) {
      const updatePayload = {
        status,
        postedAt: formatWibTimestamp(),
        fbPostId: fbResult?.postId,
        threadsPostId: threadsResult?.postId,
        errorLog: errors || undefined,
        generatedCaption:
          !item.manualCaption && caption.source === "gemini" ? caption.facebook : undefined,
      };

      if (isTeamMode) {
        await sheetsService.updateTeamItemResult(item.rowNumber, updatePayload);
      } else {
        await sheetsService.updateItemResult(item.rowNumber, updatePayload);
      }
      console.log(`[Sheets] Baris ${item.rowNumber} berhasil diperbarui.`);
    } else if (config.dryRun) {
      console.log(`[Sheets][DRY-RUN] Perubahan baris ${item.rowNumber} tidak disimpan.`);
    }
  }

  return hasFatalFailure;
}

function buildUserAppConfig(base: AppConfig, user: AffiliateUserConfig): AppConfig {
  return {
    ...base,
    fbPageId: user.fbPageId ?? base.fbPageId,
    fbPageAccessToken: user.fbPageAccessToken ?? base.fbPageAccessToken,
    threadsUserId: user.threadsUserId ?? base.threadsUserId,
    threadsAccessToken: user.threadsAccessToken ?? base.threadsAccessToken,
  };
}

async function main(): Promise<void> {
  const config = loadConfig();

  console.log("==========================================");
  console.log(" Shopee Affiliate Auto-Post Runner");
  console.log(` Mode Run  : ${config.dryRun ? "DRY-RUN (Simulasi)" : "LIVE"}`);
  console.log(` Mode Tim  : ${config.queueMode.toUpperCase()}`);
  console.log(` Link Mode : ${config.linkInComment ? "Auto-comment / Auto-reply" : "Di dalam caption"}`);
  console.log(` Waktu     : ${formatWibTimestamp()}`);
  console.log("==========================================");

  const captionService = new CaptionService(config);
  const sheetsService = config.useSample ? undefined : new SheetsService(config);

  let anyFatalFailure = false;

  if (config.queueMode === "team") {
    const usersToRun: AffiliateUserConfig[] =
      config.users.length > 0
        ? config.users
        : [{ userId: "user_a", displayName: "Sample User A" }];

    console.log(`[Runner] Memproses ${usersToRun.length} akun anggota tim...`);

    for (const user of usersToRun) {
      console.log(`\n==========================================`);
      console.log(` Akun Tim: ${user.displayName || user.userId} (${user.userId})`);
      console.log(`==========================================`);

      const items = config.useSample
        ? getSampleItems(user.userId)
        : await sheetsService!.getPendingTeamItems(user.userId, config.maxItemsPerRun);

      if (items.length === 0) {
        console.log(`[Runner] Tidak ada antrean 'pending' untuk ${user.userId}.`);
        continue;
      }

      const userConfig = buildUserAppConfig(config, user);
      const fbPublisher = new FacebookPublisher(userConfig);
      const threadsPublisher = new ThreadsPublisher(userConfig);

      const failed = await processItems({
        items,
        config: userConfig,
        captionService,
        fbPublisher,
        threadsPublisher,
        sheetsService,
        isTeamMode: true,
        userTone: user.tone,
      });

      if (failed) anyFatalFailure = true;
    }
  } else {
    const items = config.useSample
      ? getSampleItems()
      : await sheetsService!.getPendingItems(config.maxItemsPerRun);

    if (items.length === 0) {
      console.log("[Runner] Tidak ada antrean dengan status 'pending'. Selesai.");
      return;
    }

    console.log(`[Runner] Menemukan ${items.length} item untuk diproses.`);
    const fbPublisher = new FacebookPublisher(config);
    const threadsPublisher = new ThreadsPublisher(config);

    anyFatalFailure = await processItems({
      items,
      config,
      captionService,
      fbPublisher,
      threadsPublisher,
      sheetsService,
      isTeamMode: false,
    });
  }

  if (anyFatalFailure && !config.dryRun) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("[FATAL]", error instanceof Error ? error.message : error);
  process.exit(1);
});
