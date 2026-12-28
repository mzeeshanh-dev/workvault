import mongoose from "mongoose";
import { afterAll, beforeAll } from "vitest";

/**
 * Real MongoDB for integration tests (not mocked). Each test file gets its own database on the
 * server given by MONGODB_TEST_URI (default: local mongod), dropped before and after the file.
 */
export function setupTestDatabase(name: string) {
  const base = process.env.MONGODB_TEST_URI || "mongodb://127.0.0.1:27017";
  const uri = `${base.replace(/\/+$/, "")}/workvault_test_${name}`;

  beforeAll(async () => {
    process.env.MONGODB_URI = uri;
    const { connectToDatabase } = await import("@/infrastructure/database/mongodb");
    await connectToDatabase();
    await mongoose.connection.dropDatabase();
    // Build indexes explicitly so unique constraints behave as in production.
    const models = await import("@/infrastructure/database/models");
    for (const model of Object.values(models)) {
      if (typeof model === "function" && "syncIndexes" in model) {
        await (model as mongoose.Model<unknown>).syncIndexes();
      }
    }
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    if (global.mongooseCache) {
      global.mongooseCache.conn = null;
      global.mongooseCache.promise = null;
    }
  });
}
