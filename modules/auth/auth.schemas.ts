import { z } from "zod";
import { isValidTimeZone } from "@/lib/time/timezone";

const timezone = z.string().max(64).refine(isValidTimeZone, "Unknown time zone").optional();

export const registerSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(254),
  password: z.string().min(8, "Password must be at least 8 characters").max(128, "Password is too long"),
  workspaceName: z.string().trim().max(80).optional(),
  timezone,
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(254),
  password: z.string().min(1, "Password is required").max(128),
  timezone,
});
