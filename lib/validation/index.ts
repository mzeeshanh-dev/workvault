import mongoose from "mongoose";
import { z } from "zod";
import { ValidationError } from "@/lib/errors";

export const objectIdSchema = z
  .string()
  .refine((v) => mongoose.Types.ObjectId.isValid(v) && /^[0-9a-fA-F]{24}$/.test(v), "Invalid identifier");

/** Converts a validated id string to an ObjectId, throwing a 400 for malformed input. */
export function toObjectId(value: string, label = "identifier"): mongoose.Types.ObjectId {
  if (!/^[0-9a-fA-F]{24}$/.test(value)) {
    throw new ValidationError(`Invalid ${label}`);
  }
  return new mongoose.Types.ObjectId(value);
}

/** Validates arbitrary input against a schema and raises a structured 400 on failure. */
export function parseWith<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    const first = details[0];
    throw new ValidationError(first ? `${first.path ? `${first.path}: ` : ""}${first.message}` : "Validation failed", details);
  }
  return result.data;
}

/** Escapes user input before it is used inside a RegExp (prevents regex injection / ReDoS). */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Builds a bounded, case-insensitive "contains" regex from user input. */
export function containsRegex(input: string, maxLength = 100): RegExp {
  return new RegExp(escapeRegex(input.trim().slice(0, maxLength)), "i");
}

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** Reads query parameters as a plain object, dropping empty values. */
export function searchParamsToObject(params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  params.forEach((value, key) => {
    if (value !== "") out[key] = value;
  });
  return out;
}
