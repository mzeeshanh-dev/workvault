/**
 * Retries Cloudinary deletions that failed earlier and expires abandoned uploads.
 * Safe to run repeatedly (e.g. from a Vercel Cron-triggered job or manually).
 */
import "./_bootstrap";
import mongoose from "mongoose";
import { connectToDatabase } from "@/infrastructure/database/mongodb";
import { fileService } from "@/modules/files/file.service";

async function main() {
  await connectToDatabase();
  if (!fileService.isConfigured()) throw new Error("Cloudinary is not configured");
  const result = await fileService.retryPendingCleanup();
  console.log(`Removed ${result.filesRemoved} asset(s); ${result.filesPendingCleanup} still pending.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
