/**
 * Runs one maintenance pass locally or from any scheduler: resumes unfinished file deletions
 * (Cloudinary + MongoDB), retries document ingestion and AI enrichment. Safe to run repeatedly.
 */
import "./_bootstrap";
import { connectToDatabase, disconnectFromDatabase } from "@/infrastructure/database/mongodb";
import { maintenanceService } from "@/modules/maintenance/maintenance.service";

async function main() {
  await connectToDatabase();
  const report = await maintenanceService.run({ budgetMs: 5 * 60_000 });
  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectFromDatabase());
