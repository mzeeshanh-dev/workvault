import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { projectService, updateProjectSchema } from "@/modules/projects/project.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type P = { id: string };

export const GET = authedRoute<P>(async ({ auth, params }) =>
  projectService.getProject(auth.workspaceObjectId, toObjectId(params.id, "project identifier"))
);

export const PATCH = authedRoute<P>(
  async ({ req, auth, params }) => {
    const input = parseWith(updateProjectSchema, await readJson(req));
    return projectService.updateProject(auth.workspaceObjectId, toObjectId(params.id, "project identifier"), auth.userObjectId, input);
  },
  { access: "write" }
);

/** Permanent deletion — workspace owners/admins only. Members archive instead. */
export const DELETE = authedRoute<P>(
  async ({ auth, params }) =>
    projectService.deleteProject(auth.workspaceObjectId, toObjectId(params.id, "project identifier"), auth.userObjectId),
  { access: "admin" }
);
