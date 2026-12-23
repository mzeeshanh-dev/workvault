import mongoose from "mongoose";

/**
 * Starts every E2E run from an empty `workvault_e2e` database and builds its indexes, as the
 * deployment step `npm run db:ensure-indexes` does (production runs with autoIndex off).
 */
export default async function globalSetup() {
  const uri = process.env.E2E_MONGODB_URI || "mongodb://127.0.0.1:27017/workvault_e2e";
  if (!/workvault_e2e/.test(uri)) throw new Error("Refusing to reset a database that is not the E2E database");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  const models = await import("../../infrastructure/database/models");
  for (const model of Object.values(models)) {
    if (typeof model === "function" && "syncIndexes" in model) await (model as mongoose.Model<unknown>).syncIndexes();
  }
  await mongoose.disconnect();
}
