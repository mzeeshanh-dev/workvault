import { NextResponse } from "next/server";
import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { paginationSchema, parseWith, searchParamsToObject } from "@/lib/validation";
import { createProjectSchema, projectService } from "@/modules/projects/project.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const listSchema = paginationSchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  status: z.enum(["current", "all", "planning", "active", "on_hold", "completed", "archived"]).default("current"),
  search: z.string().max(100).optional(),
});

export const GET = authedRoute(async ({ req, auth }) => {
  const q = parseWith(listSchema, searchParamsToObject(req.nextUrl.searchParams));
  const result = await projectService.listProjects(auth.workspaceObjectId, q);
  return NextResponse.json({
    success: true,
    data: result.projects,
    pagination: { total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages },
  });
});

export const POST = authedRoute(
  async ({ req, auth }) => {
    const input = parseWith(createProjectSchema, await readJson(req));
    const project = await projectService.createProject(auth.workspaceObjectId, auth.userObjectId, input);
    return NextResponse.json({ success: true, data: project }, { status: 201 });
  },
  { access: "write" }
);
