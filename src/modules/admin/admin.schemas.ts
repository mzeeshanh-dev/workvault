import { z } from "zod";
import { paginationSchema } from "@/lib/validation";

export const daysQuerySchema = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) });

export const listUsersQuerySchema = paginationSchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().max(100).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  role: z.enum(["SUPER_ADMIN", "USER"]).optional(),
});

export const activityQuerySchema = paginationSchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  action: z.string().trim().max(60).regex(/^[A-Z_]*$/).optional(),
  userId: z.string().trim().max(24).optional(),
  q: z.string().trim().max(100).optional(),
});

export const logsQuerySchema = paginationSchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  level: z.enum(["warn", "error"]).optional(),
  q: z.string().trim().max(100).optional(),
});

export const updateUserSchema = z
  .object({ status: z.enum(["active", "suspended"]).optional(), systemRole: z.enum(["SUPER_ADMIN", "USER"]).optional() })
  .refine((v) => v.status !== undefined || v.systemRole !== undefined, { message: "Nothing to update" });
