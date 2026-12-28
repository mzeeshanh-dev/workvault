import "server-only";
import mongoose from "mongoose";
import { logger } from "@/lib/logger";
import { SystemLog } from "@/infrastructure/database/models/SystemLog";
import { env } from "@/lib/config/env";

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  listenersAttached: boolean;
  /** Set by disconnectFromDatabase() so an intentional close is not logged as a problem. */
  closing?: boolean;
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
    mongoose.connection.on("disconnected", () => {
      if (!cached.closing) logger.warn("MongoDB connection disconnected");
    });
    // Persist warnings and errors for the Super Admin log view (only while connected, never blocking).
    logger.setSink((p) => {
      if (mongoose.connection.readyState !== 1) return;
      const context = p.context as Record<string, unknown> | undefined;
      SystemLog.create({
        level: p.level,
        message: p.message.slice(0, 500),
        requestId: p.requestId,
        userId: p.userId,
        path: typeof context?.path === "string" ? context.path.slice(0, 300) : undefined,
        errorName: p.error?.name,
        errorMessage: p.error?.message?.slice(0, 1000),
        errorCode: p.error?.code,
        context,
      }).catch(() => undefined);
    });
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

/** Closes the connection on purpose (scripts, tests) without logging a disconnect warning. */
export async function disconnectFromDatabase(): Promise<void> {
  cached.closing = true;
  try {
    await mongoose.disconnect();
  } finally {
    cached.conn = null;
    cached.promise = null;
    cached.closing = false;
  }
}

export default connectToDatabase;
