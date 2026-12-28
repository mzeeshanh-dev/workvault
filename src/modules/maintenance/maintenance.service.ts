import "server-only";
import { logger } from "@/lib/logger";
import { FileDeletionService, fileDeletionService } from "@/modules/files/file-deletion.service";
import { IngestionService, ingestionService } from "@/modules/ingestion/ingestion.service";
import { ProgressEnrichmentService, progressEnrichmentService } from "@/modules/progress/progress-enrichment.service";

export interface MaintenanceReport {
  deletions: { attempted: number; completed: number };
  ingestion: { attempted: number; completed: number };
  enrichment: { attempted: number; completed: number };
  durationMs: number;
}

/**
 * Durable background work, driven by a Vercel Cron request (or `npm run maintenance`):
 * every task's state lives in MongoDB, so nothing depends on a process staying alive.
 * Deletions run first (they keep Cloudinary and MongoDB consistent), then ingestion and
 * enrichment retries, each bounded so a run fits in one serverless invocation.
 */
export class MaintenanceService {
  constructor(
    private readonly deletions: FileDeletionService = fileDeletionService,
    private readonly ingestion: IngestionService = ingestionService,
    private readonly enrichment: ProgressEnrichmentService = progressEnrichmentService
  ) {}

  async run(options: { budgetMs?: number } = {}): Promise<MaintenanceReport> {
    const started = Date.now();
    const budget = options.budgetMs ?? 50_000;
    const left = () => budget - (Date.now() - started);
    const empty = { attempted: 0, completed: 0 };

    const deletions = await this.safely("deletions", () => this.deletions.sweep(20));
    const ingestion = left() > 30_000 ? await this.safely("ingestion", () => this.ingestion.sweep(1)) : empty;
    const enrichment = left() > 10_000 ? await this.safely("enrichment", () => this.enrichment.sweep(left() > 30_000 ? 5 : 2)) : empty;

    const report = { deletions, ingestion, enrichment, durationMs: Date.now() - started };
    logger.info("Maintenance run finished", { ...report });
    return report;
  }

  private async safely(task: string, fn: () => Promise<{ attempted: number; completed: number }>) {
    try {
      return await fn();
    } catch (err) {
      logger.error("Maintenance task failed", { task }, err);
      return { attempted: 0, completed: 0 };
    }
  }
}

export const maintenanceService = new MaintenanceService();
