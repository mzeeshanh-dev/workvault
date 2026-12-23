/**
 * Creates a Super Admin account, or promotes an existing account.
 *
 *   ADMIN_EMAIL=admin@example.com ADMIN_NAME="Admin" ADMIN_PASSWORD='…' npm run admin:create
 *
 * Super Admin grants platform administration only (user suspension). It does not grant access
 * to any workspace content.
 */
import "./_bootstrap";
import mongoose from "mongoose";
import { connectToDatabase } from "@/infrastructure/database/mongodb";
import { User } from "@/infrastructure/database/models/User";
import { Workspace } from "@/infrastructure/database/models/Workspace";
import { WorkspaceMember } from "@/infrastructure/database/models/WorkspaceMember";
import { hashPassword } from "@/lib/security/password";
import { slugify } from "@/lib/utils";

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const name = process.env.ADMIN_NAME?.trim() || "Administrator";
  const password = process.env.ADMIN_PASSWORD;
  if (!email) throw new Error("ADMIN_EMAIL is required");

  await connectToDatabase();
  const existing = await User.findOne({ email });

  if (existing) {
    existing.systemRole = "SUPER_ADMIN";
    existing.status = "active";
    await existing.save();
    console.log(`Promoted existing user ${email} to SUPER_ADMIN.`);
    return;
  }

  if (!password || password.length < 12) throw new Error("ADMIN_PASSWORD (min 12 characters) is required for a new account");

  const user = await User.create({ email, name, passwordHash: await hashPassword(password), systemRole: "SUPER_ADMIN", status: "active" });
  const workspace = await Workspace.create({
    name: `${name}'s Workspace`,
    slug: `${slugify(name) || "admin"}-${user._id.toString().slice(-6)}`,
    ownerId: user._id,
    isPersonal: true,
  });
  await WorkspaceMember.create({ workspaceId: workspace._id, userId: user._id, role: "WORKSPACE_OWNER" });
  user.activeWorkspaceId = workspace._id;
  await user.save();
  console.log(`Created SUPER_ADMIN ${email}.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
