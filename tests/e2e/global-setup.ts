import { execFileSync } from "node:child_process";
import path from "node:path";
import mongoose from "mongoose";

/**
 * Starts every E2E run from an empty `workvault_e2e` database, then builds its indexes with the
 * real deployment step (`npm run db:ensure-indexes`), since production runs with autoIndex off.
 */
export default async function globalSetup() {
  const uri = process.env.E2E_MONGODB_URI || "mongodb://127.0.0.1:27017/workvault_e2e";
  if (!/workvault_e2e/.test(uri)) throw new Error("Refusing to reset a database that is not the E2E database");

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();

  const root = path.resolve(__dirname, "../..");
  execFileSync(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), "--conditions=react-server", "scripts/ensure-indexes.ts"], {
    cwd: root,
    env: { ...process.env, MONGODB_URI: uri, NODE_ENV: "test" },
    stdio: "inherit",
  });

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const indexes = await mongoose.connection.db!.collection("progressentries").indexes();
  await mongoose.disconnect();
  if (!indexes.some((i) => i.name === "progress_entry_text")) throw new Error("E2E index setup failed: progress text index missing");
}
