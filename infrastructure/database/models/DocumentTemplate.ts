import mongoose, { Schema, Document, Model } from "mongoose";
import { SECTION_LAYOUTS, SectionLayout, TemplateCategory } from "@/lib/documents/templates";

export interface IDocumentTemplate extends Document {
  _id: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  name: string;
  description: string;
  category: TemplateCategory;
  mode: "strict" | "suggested";
  source: "custom" | "uploaded";
  originalFilename?: string;
  sections: Array<{ title: string; level: 1 | 2 | 3; layout: SectionLayout; guidance?: string; columns?: string[] }>;
  createdAt: Date;
  updatedAt: Date;
}

const SectionSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    level: { type: Number, enum: [1, 2, 3], default: 2 },
    layout: { type: String, enum: SECTION_LAYOUTS, default: "paragraph" },
    guidance: { type: String, maxlength: 300 },
    columns: { type: [String], default: undefined },
  },
  { _id: false }
);

const DocumentTemplateSchema = new Schema<IDocumentTemplate>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: "", maxlength: 500 },
    category: { type: String, enum: ["documentation", "stakeholders"], default: "documentation" },
    mode: { type: String, enum: ["strict", "suggested"], default: "suggested" },
    source: { type: String, enum: ["custom", "uploaded"], default: "custom" },
    originalFilename: { type: String, maxlength: 255 },
    sections: { type: [SectionSchema], default: [] },
  },
  { timestamps: true }
);

DocumentTemplateSchema.index({ workspaceId: 1, category: 1, name: 1 });

export const DocumentTemplate: Model<IDocumentTemplate> =
  mongoose.models.DocumentTemplate || mongoose.model<IDocumentTemplate>("DocumentTemplate", DocumentTemplateSchema);
