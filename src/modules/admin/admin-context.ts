import "server-only";
import { User } from "@/infrastructure/database/models/User";
import type { AuthContext } from "@/lib/security/auth-context";

/** The signed-in admin's time zone, used to bucket daily charts. */
export async function adminTimeZone(auth: AuthContext): Promise<string> {
  return (await User.findById(auth.userObjectId).select("timezone").lean())?.timezone || "UTC";
}
