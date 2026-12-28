import { NextResponse } from "next/server";
import { authedRoute } from "@/lib/http/route";
import { parseWith, searchParamsToObject } from "@/lib/validation";
import { adminService } from "@/modules/admin/admin.service";
import { listUsersQuerySchema } from "@/modules/admin/admin.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `GET /api/v1/admin/users?search=&status=&role=&page=` — accounts with usage counts (Super Admin). */
export const GET = authedRoute(
  async ({ req }) => {
    const result = await adminService.listUsers(parseWith(listUsersQuerySchema, searchParamsToObject(req.nextUrl.searchParams)));
    return NextResponse.json({
      success: true,
      data: result.users,
      pagination: { total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages },
    });
  },
  { access: "superadmin" }
);
