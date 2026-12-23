import mongoose, { Schema, Document, Model } from "mongoose";

export type SystemRole = "SUPER_ADMIN" | "USER";

export interface IUser extends Document {
  _id: mongoose.Types.ObjectId;
  email: string;
  name: string;
  passwordHash: string;
  systemRole: SystemRole;
  status: "active" | "suspended";
  activeWorkspaceId?: mongoose.Types.ObjectId;
  timezone: string;
  failedLoginAttempts: number;
  lockoutUntil?: Date;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    systemRole: {
      type: String,
      enum: ["SUPER_ADMIN", "USER"],
      default: "USER",
    },
    status: {
      type: String,
      enum: ["active", "suspended"],
      default: "active",
    },
    activeWorkspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
    },
    timezone: {
      type: String,
      default: "UTC",
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
    },
    lockoutUntil: {
      type: Date,
    },
    lastLoginAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

export const User: Model<IUser> = mongoose.models.User || mongoose.model<IUser>("User", UserSchema);

