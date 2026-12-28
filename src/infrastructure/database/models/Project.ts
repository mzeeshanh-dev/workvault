import mongoose, { Schema, Document, Model } from "mongoose";

export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "archived";

export interface IProjectStakeholder {
  name: string;
  designation?: string;
  responsibility?: string;
}

export interface IProjectModule {
  name: string;
  description?: string;
  status: string;
}

export interface IProject extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  slug: string;
  description: string;
  workspaceId: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  objectives: string[];
  status: ProjectStatus;
  startDate?: Date;
  endDate?: Date;
  technologies: string[];
  repositoryUrl?: string;
  deploymentUrl?: string;
  stakeholders: IProjectStakeholder[];
  modules: IProjectModule[];
  /** Columns this project's progress reports show (see lib/reports/report-columns). */
  reportColumns: string[];
  createdAt: Date;
  updatedAt: Date;
}

const ProjectStakeholderSchema = new Schema<IProjectStakeholder>(
  {
    name: { type: String, required: true, trim: true },
    designation: { type: String, trim: true },
    responsibility: { type: String, trim: true },
  },
  { _id: false }
);

const ProjectModuleSchema = new Schema<IProjectModule>(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    status: { type: String, default: "active", trim: true },
  },
  { _id: false }
);

const ProjectSchema = new Schema<IProject>(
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
    },
    description: {
      type: String,
      default: "",
    },
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    objectives: {
      type: [String],
      default: [],
    },
    status: {
      type: String,
      enum: ["planning", "active", "on_hold", "completed", "archived"],
      default: "active",
    },
    startDate: {
      type: Date,
    },
    endDate: {
      type: Date,
    },
    technologies: {
      type: [String],
      default: [],
    },
    repositoryUrl: { type: String, trim: true, maxlength: 500 },
    deploymentUrl: { type: String, trim: true, maxlength: 500 },
    stakeholders: {
      type: [ProjectStakeholderSchema],
      default: [],
    },
    modules: {
      type: [ProjectModuleSchema],
      default: [],
    },
    reportColumns: {
      type: [String],
      default: undefined,
    },
  },
  {
    timestamps: true,
  }
);

ProjectSchema.index({ workspaceId: 1, slug: 1 }, { unique: true });
ProjectSchema.index({ workspaceId: 1, status: 1 });
ProjectSchema.index({ workspaceId: 1, createdAt: -1 });

export const Project: Model<IProject> =
  mongoose.models.Project || mongoose.model<IProject>("Project", ProjectSchema);

