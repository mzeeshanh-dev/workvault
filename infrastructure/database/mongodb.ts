import "server-only";
import mongoose from "mongoose";
import { logger } from "@/lib/logger";
import { env } from "@/lib/config/env";

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  listenersAttached: boolean;
}

// Cached across hot-reloads in development and across invocations of a warm serverless instance.
declare global {
  // eslint-disable-next-line no-var
  var mongooseCache: MongooseCache | undefined;
}

const cached: MongooseCache = global.mongooseCache || { conn: null, promise: null, listenersAttached: false };

if (!global.mongooseCache) {
  global.mongooseCache = cached;
}

export async function connectToDatabase(): Promise<typeof mongoose> {
  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  if (!cached.listenersAttached) {
    cached.listenersAttached = true;
    mongoose.connection.on("error", (err) => logger.error("MongoDB connection error", {}, err));
    mongoose.connection.on("disconnected", () => logger.warn("MongoDB connection disconnected"));
  }

  if (!cached.promise) {
    const opts: mongoose.ConnectOptions = {
      bufferCommands: false,
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      // Index builds run via `npm run db:ensure-indexes` in production instead of on every cold start.
      autoIndex: !env.isProduction(),
    };

    cached.promise = mongoose.connect(env.mongoUri, opts);
  }

  try {
    cached.conn = await cached.promise;
  } catch (e) {
    cached.promise = null;
    throw e;
  }

  return cached.conn;
}

export default connectToDatabase;
