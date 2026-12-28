/**
 * Synchronizes MongoDB indexes with the Mongoose schemas (creates missing, drops obsolete).
 * Run once per environment after deploying schema changes:  npm run db:ensure-indexes
 */
import "./_bootstrap";
import mongoose from "mongoose";
import { connectToDatabase, disconnectFromDatabase } from "@/infrastructure/database/mongodb";
import * as models from "@/infrastructure/database/models";

async function main() {
  await connectToDatabase();
  for (const value of Object.values(models)) {
    if (typeof value === "function" && "syncIndexes" in value && "modelName" in value) {
      const model = value as mongoose.Model<unknown>;
      const dropped = await model.syncIndexes();
      const indexes = await model.listIndexes();
      console.log(`${model.modelName.padEnd(18)} ${indexes.length} indexes${dropped.length ? ` (dropped: ${dropped.join(", ")})` : ""}`);
    }
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => disconnectFromDatabase());
