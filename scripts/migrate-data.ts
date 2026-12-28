/**
 * One-time, idempotent data migration to the current schema. Safe to run repeatedly:
 *   npm run db:migrate            (then: npm run db:ensure-indexes)
 *
 * 1. Files: `isDeleted` / `storageCleanupPending` flags → `lifecycle` state machine; adds
 *    `extension` and an `ingestion` state (queued, so existing uploads get indexed).
 * 2. Progress: entries from the old column-based progress reports are converted to daily
 *    entries. The old column values become the entry's original input ("Label: value" lines),
 *    so no recorded text is lost; they are queued for AI enrichment.
 */
import "./_bootstrap";
import mongoose from "mongoose";
import { connectToDatabase, disconnectFromDatabase } from "@/infrastructure/database/mongodb";
import { buildProgressSearchText } from "@/infrastructure/database/models/ProgressEntry";
import { FILE_TYPES, extensionOf } from "@/modules/ingestion/file-types";
import { bestAvailableModel, isWeakModel } from "@/modules/groq/model-catalog";

type Doc = Record<string, unknown> & { _id: mongoose.Types.ObjectId };

async function migrateFiles(db: mongoose.mongo.Db) {
  const files = db.collection<Doc>("files");
  let migrated = 0;
  for await (const f of files.find({ lifecycle: { $exists: false } })) {
    const ext = extensionOf(String(f.originalFilename ?? ""));
    const type = FILE_TYPES[ext];
    const lifecycle = f.isDeleted ? (f.storageCleanupPending ? "deletion_pending" : "deleted") : "active";
    await files.updateOne(
      { _id: f._id },
      {
        $set: {
          lifecycle,
          extension: ext || "bin",
          ingestion: { status: lifecycle === "active" && f.status === "ready" && type?.extractable ? "queued" : "not_applicable", attempts: 0 },
          ...(lifecycle !== "active" ? { deletion: { requestedAt: f.deletedAt ?? new Date(), attempts: 0 } } : {}),
        },
        $unset: { isDeleted: "", storageCleanupPending: "" },
      }
    );
    migrated++;
  }
  console.log(`files: ${migrated} migrated`);
}

async function migrateProgress(db: mongoose.mongo.Db) {
  const entries = db.collection<Doc>("progressentries");
  const reports = db.collection<Doc>("progressreports");
  const users = db.collection<Doc>("users");
  const labelsByReport = new Map<string, Map<string, string>>();
  let migrated = 0;

  for await (const e of entries.find({ originalInput: { $exists: false }, values: { $exists: true } })) {
    const reportId = String(e.reportId ?? "");
    if (!labelsByReport.has(reportId)) {
      const report = e.reportId ? await reports.findOne({ _id: e.reportId as mongoose.Types.ObjectId }) : null;
      const columns = (report?.columns as Array<{ key: string; label: string }> | undefined) ?? [];
      labelsByReport.set(reportId, new Map(columns.map((c) => [c.key, c.label])));
    }
    const labels = labelsByReport.get(reportId)!;
    const values = (e.values ?? {}) as Record<string, string>;
    const originals = (e.originalValues ?? {}) as Record<string, string>;
    const lines = Object.entries(values)
      .filter(([, v]) => v)
      // Prefer the user's own wording where the old summarizer rewrote a column.
      .map(([k, v]) => `${labels.get(k) ?? k}: ${originals[k] || v}`);
    const originalInput = lines.join("\n") || "(empty entry)";
    const author = await users.findOne({ _id: e.createdBy as mongoose.Types.ObjectId }, { projection: { timezone: 1 } });

    await entries.updateOne(
      { _id: e._id },
      {
        $set: {
          originalInput,
          workDate: String(e.date),
          timezone: (author?.timezone as string) || "UTC",
          occurredAt: e.createdAt ?? new Date(),
          tags: [],
          enrichment: { status: "pending", attempts: 0 },
          revision: 1,
          searchText: buildProgressSearchText({ originalInput, tags: [], insights: undefined }),
        },
        $unset: { values: "", originalValues: "", reportId: "", date: "", details: "" },
      }
    );
    migrated++;
  }
  console.log(`progress entries: ${migrated} migrated`);
  const remaining = await entries.countDocuments({ values: { $exists: true } });
  if (remaining > 0) {
    console.log(`progress entries: ${remaining} could not be converted — check them before continuing.`);
  } else if (await db.listCollections({ name: "progressreports" }).hasNext()) {
    const reports = await countOldReports(db);
    console.log(
      reports === 0
        ? `progressreports: empty leftover collection from the old schema; safe to drop: mongosh "<MONGODB_URI>" --eval "db.progressreports.drop()"`
        : `progressreports: ${reports} old report definition(s) remain (no longer used; all entries are converted). ` +
            `Drop when you no longer need them: mongosh "<MONGODB_URI>" --eval "db.progressreports.drop()"`
    );
  }
}

/** Keys left on a weak default model (e.g. allam-2-7b) move to the best model they can use. */
async function upgradeWeakModels(db: mongoose.mongo.Db) {
  const credentials = db.collection("groqcredentials");
  let upgraded = 0;
  for await (const c of credentials.find({}, { projection: { preferredModel: 1, availableModels: 1 } })) {
    if (!isWeakModel(String(c.preferredModel ?? ""))) continue;
    const best = bestAvailableModel((c.availableModels as string[] | undefined) ?? []);
    if (!best) continue;
    await credentials.updateOne({ _id: c._id }, { $set: { preferredModel: best } });
    upgraded++;
  }
  console.log(`groq keys: ${upgraded} moved from a basic model to a recommended one`);
}

async function countOldReports(db: mongoose.mongo.Db): Promise<number> {
  return db.collection("progressreports").countDocuments();
}

async function main() {
  await connectToDatabase();
  const db = mongoose.connection.db;
  if (!db) throw new Error("No database connection");
  await migrateFiles(db);
  await migrateProgress(db);
  await upgradeWeakModels(db);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => disconnectFromDatabase());
