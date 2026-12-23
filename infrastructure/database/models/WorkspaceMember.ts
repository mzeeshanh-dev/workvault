import mongoose, { Schema, Document, Model } from "mongoose";

export type WorkspaceRole = "WORKSPACE_OWNER" | "WORKSPACE_ADMIN" | "MEMBER" | "VIEWER";

export interface IWorkspaceMember extends Document {
  _id: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  role: WorkspaceRole;
  invitedBy?: mongoose.Types.ObjectId;
  joinedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const WorkspaceMemberSchema = new Schema<IWorkspaceMember>(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ["WORKSPACE_OWNER", "WORKSPACE_ADMIN", "MEMBER", "VIEWER"],
      default: "MEMBER",
      required: true,
    },
    invitedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

WorkspaceMemberSchema.index({ workspaceId: 1, userId: 1 }, { unique: true });

export const WorkspaceMember: Model<IWorkspaceMember> =
  mongoose.models.WorkspaceMember || mongoose.model<IWorkspaceMember>("WorkspaceMember", WorkspaceMemberSchema);

