import { z } from "zod";
import { objectIdSchema, paginationSchema } from "@/lib/validation";
import type { AuthContext } from "@/lib/security/auth-context";
import type { Actor } from "@/modules/files/file.service";

export const uploadIntentSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().max(150),
  size: z.number().int().positive(),
  folderId: objectIdSchema.optional(),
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
});

export const createFolderSchema = z.object({ name: z.string().trim().min(1).max(80) });

export function actorFrom(auth: AuthContext): Actor {
  return {
    userId: auth.userObjectId,
    workspaceId: auth.workspaceObjectId,
    canManageAll: auth.workspaceRole === "WORKSPACE_OWNER" || auth.workspaceRole === "WORKSPACE_ADMIN",
  };
}
