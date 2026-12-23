import mongoose, { Schema, Document, Model } from "mongoose";

/** A record the assistant used for an answer, kept with the message so citations stay stable. */
export interface IChatSource {
  ref: string; // "S1", "S2", …
  kind: "progress" | "document" | "project";
  title: string;
  projectId: mongoose.Types.ObjectId;
  projectName: string;
  /** Progress entry date (YYYY-MM-DD) or document last-updated time. */
  date?: string;
  timestamp?: Date;
  /** Link target inside WorkVault. */
  href: string;
  excerpt: string;
}

export interface IChatMessage {
  role: "user" | "assistant";
  content: string;
  /** Only the sources the answer actually cited. */
  sources: IChatSource[];
  insufficient?: boolean;
  createdAt: Date;
}

export interface IChatConversation extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  title: string;
  /** Empty = all projects in the workspace. */
  projectIds: mongoose.Types.ObjectId[];
  messages: IChatMessage[];
  createdAt: Date;
  updatedAt: Date;
}

const SourceSchema = new Schema<IChatSource>(
  {
    ref: String,
    kind: { type: String, enum: ["progress", "document", "project"] },
    title: String,
    projectId: { type: Schema.Types.ObjectId, ref: "Project" },
    projectName: String,
    date: String,
    timestamp: Date,
    href: String,
    excerpt: String,
  },
  { _id: false }
);

const MessageSchema = new Schema<IChatMessage>(
  {
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true, maxlength: 20_000 },
    sources: { type: [SourceSchema], default: [] },
    insufficient: Boolean,
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const ChatConversationSchema = new Schema<IChatConversation>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    title: { type: String, required: true, maxlength: 120 },
    projectIds: { type: [Schema.Types.ObjectId], ref: "Project", default: [] },
    messages: { type: [MessageSchema], default: [] },
  },
  { timestamps: true }
);

// Conversations are private to their author within a workspace.
ChatConversationSchema.index({ userId: 1, workspaceId: 1, updatedAt: -1 });

export const ChatConversation: Model<IChatConversation> =
  mongoose.models.ChatConversation || mongoose.model<IChatConversation>("ChatConversation", ChatConversationSchema);
