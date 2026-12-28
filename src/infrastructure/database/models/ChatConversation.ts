import mongoose, { Schema, Document, Model } from "mongoose";

export type ChatSourceKind = "progress" | "knowledge" | "document_chunk" | "file" | "note" | "project";
export const CHAT_SOURCE_KINDS: ChatSourceKind[] = ["progress", "knowledge", "document_chunk", "file", "note", "project"];

/** A record the assistant cited, stored with the message so citations stay stable. */
export interface IChatSource {
  ref: string; // "S1", "S2", …
  kind: ChatSourceKind;
  title: string;
  projectId: mongoose.Types.ObjectId;
  projectName: string;
  /** Work date (YYYY-MM-DD) of a progress entry. */
  date?: string;
  timestamp?: Date;
  /** Identifier of the underlying record (entry, file, note or knowledge item). */
  recordId?: string;
  /** Source file name for knowledge / document chunks. */
  fileName?: string;
  /** "Page 4", "Section: Authentication", "Sheet Products, rows 2–31". */
  location?: string;
  /** For knowledge items: documented_claim | stated | intent | uncertain. */
  verification?: string;
  /** Link target inside WorkVault. */
  href: string;
  excerpt: string;
}

export type AssistantMode = "records" | "interview";

export interface IChatMessage {
  role: "user" | "assistant";
  content: string;
  /** Only the sources the answer actually cited. */
  sources: IChatSource[];
  insufficient?: boolean;
  /** Why an answer has no citation: nothing was found, a source failed, or the model cited nothing. */
  grounding?: "records" | "none-found" | "retrieval-failed" | "uncited";
  /** Sources the server searched for this answer and how many records each returned. */
  searched?: Array<{ source: string; status: "ok" | "failed"; count: number }>;
  /** Names of the tools the assistant called for this answer. */
  toolsUsed?: string[];
  mode?: AssistantMode;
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
  /** What the last question was about, so a follow-up can reuse its period. */
  context?: { intent: string; from?: string; to?: string; label?: string };
  createdAt: Date;
  updatedAt: Date;
}

const SourceSchema = new Schema<IChatSource>(
  {
    ref: String,
    kind: { type: String, enum: CHAT_SOURCE_KINDS },
    title: String,
    projectId: { type: Schema.Types.ObjectId, ref: "Project" },
    projectName: String,
    date: String,
    timestamp: Date,
    recordId: String,
    fileName: String,
    location: String,
    verification: String,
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
    grounding: { type: String, enum: ["records", "none-found", "retrieval-failed", "uncited"] },
    searched: { type: [new Schema({ source: String, status: String, count: Number }, { _id: false })], default: undefined },
    toolsUsed: { type: [String], default: undefined },
    mode: { type: String, enum: ["records", "interview"] },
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
    context: { type: new Schema({ intent: String, from: String, to: String, label: String }, { _id: false }) },
  },
  { timestamps: true }
);

// Conversations are private to their author within a workspace.
ChatConversationSchema.index({ userId: 1, workspaceId: 1, updatedAt: -1 });

export const ChatConversation: Model<IChatConversation> =
  mongoose.models.ChatConversation || mongoose.model<IChatConversation>("ChatConversation", ChatConversationSchema);
