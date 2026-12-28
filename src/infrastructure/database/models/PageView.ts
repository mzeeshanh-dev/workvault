import mongoose, { Schema, Document, Model } from "mongoose";

export type DeviceType = "desktop" | "mobile" | "tablet" | "bot";

/**
 * One page view in the app, for the Super Admin traffic view. Stores no IP address and no
 * query string: the path has record IDs replaced by `:id`, and `sessionId` is a random value
 * kept in the visitor's sessionStorage. Kept for 180 days.
 */
export interface IPageView extends Document {
  _id: mongoose.Types.ObjectId;
  path: string;
  sessionId: string;
  userId?: mongoose.Types.ObjectId;
  referrerHost?: string;
  device: DeviceType;
  browser?: string;
  country?: string;
  createdAt: Date;
}

export const PAGE_VIEW_RETENTION_DAYS = 180;

const PageViewSchema = new Schema<IPageView>(
  {
    path: { type: String, required: true, maxlength: 200 },
    sessionId: { type: String, required: true, maxlength: 64 },
    userId: { type: Schema.Types.ObjectId, ref: "User" },
    referrerHost: { type: String, maxlength: 120 },
    device: { type: String, enum: ["desktop", "mobile", "tablet", "bot"], default: "desktop" },
    browser: { type: String, maxlength: 40 },
    country: { type: String, maxlength: 4 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

PageViewSchema.index({ createdAt: 1 }, { expireAfterSeconds: PAGE_VIEW_RETENTION_DAYS * 86_400 });
PageViewSchema.index({ path: 1, createdAt: -1 });
PageViewSchema.index({ userId: 1, createdAt: -1 });

export const PageView: Model<IPageView> = mongoose.models.PageView || mongoose.model<IPageView>("PageView", PageViewSchema);
