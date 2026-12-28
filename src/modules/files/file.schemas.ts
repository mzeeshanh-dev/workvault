import { z } from "zod";
import { INGESTION_STATUSES } from "@/infrastructure/database/models/File";
import { objectIdSchema, paginationSchema } from "@/lib/validation";

export const uploadIntentSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  size: z.number().int().positive(),
  folderId: objectIdSchema.optional(),
  checksum: z.string().regex(/^[a-f0-9]{64}$/, "Invalid checksum").optional(),
});

export const finalizeSchema = z.object({
  publicId: z.string().min(1).max(500),
  version: z.union([z.string(), z.number()]).transform(String),
  signature: z.string().min(1).max(200),
});

export const listFilesSchema = paginationSchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  projectId: objectIdSchema.optional(),
  folderId: z.union([z.literal("root"), objectIdSchema]).optional(),
  search: z.string().max(100).optional(),
  ingestion: z.enum(INGESTION_STATUSES as [string, ...string[]]).optional(),
});

export const createFolderSchema = z.object({ name: z.string().trim().min(1).max(80) });
