import mongoose, { Schema, Document, Model } from "mongoose";

export interface IWorkspace extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  slug: string;
  ownerId: mongoose.Types.ObjectId;
  isPersonal: boolean;
  settings: {
    allowMemberInvites: boolean;
    defaultRole: "MEMBER" | "VIEWER";
  };
  createdAt: Date;
  updatedAt: Date;
}

const WorkspaceSchema = new Schema<IWorkspace>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    isPersonal: {
      type: Boolean,
      default: false,
    },
    settings: {
      allowMemberInvites: {
        type: Boolean,
        default: true,
      },
      defaultRole: {
        type: String,
        enum: ["MEMBER", "VIEWER"],
        default: "MEMBER",
      },
    },
  },
  {
    timestamps: true,
  }
);

WorkspaceSchema.index({ ownerId: 1, isPersonal: 1 });

export const Workspace: Model<IWorkspace> =
  mongoose.models.Workspace || mongoose.model<IWorkspace>("Workspace", WorkspaceSchema);

