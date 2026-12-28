import { z } from "zod";
import { objectIdSchema, paginationSchema } from "@/lib/validation";

const contentSchema = z.record(z.string(), z.unknown());
const typeSchema = z.string().trim().max(40).regex(/^[a-z0-9_-]*$/i, "Invalid document type");

export const createDocumentSchema = z.object({
  projectId: objectIdSchema,
  title: z.string().trim().min(1, "Document title is required").max(200),
  category: z.enum(["documentation", "stakeholders"]).optional(),
  templateId: z.string().trim().max(60).optional(),
  type: typeSchema.optional(),
  content: contentSchema.optional(),
  status: z.enum(["draft", "published"]).optional(),
});

export const updateDocumentSchema = z
  .object({
    expectedRevision: z.number().int().min(1),
    title: z.string().max(200).optional(),
    type: typeSchema.optional(),
    content: contentSchema.optional(),
    status: z.enum(["draft", "published", "archived"]).optional(),
    saveKind: z.enum(["auto", "manual"]).optional(),
  })
  .refine((v) => v.title !== undefined || v.type !== undefined || v.content !== undefined || v.status !== undefined, {
    message: "Nothing to update",
  });

export const listDocumentsSchema = paginationSchema.extend({
  projectId: objectIdSchema.optional(),
  category: z.enum(["documentation", "stakeholders"]).optional(),
  status: z.enum(["active", "all", "draft", "published", "archived"]).default("active"),
  type: typeSchema.optional(),
  search: z.string().max(100).optional(),
});

export const restoreVersionSchema = z.object({ expectedRevision: z.number().int().min(1) });

export function parseVersionNumber(raw: string): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : NaN;
}
