import { NextResponse } from "next/server";
import { z } from "zod";
import { authedRoute } from "@/lib/http/route";
import { paginationSchema, parseWith, searchParamsToObject } from "@/lib/validation";
import { adminService } from "@/modules/admin/admin.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const listSchema = paginationSchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().max(100).optional(),
});

export const GET = authedRoute(
  async ({ req }) => {
    const q = parseWith(listSchema, searchParamsToObject(req.nextUrl.searchParams));
    const result = await adminService.listUsers(q);
    return NextResponse.json({
      success: true,
      data: result.users,
      pagination: { total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages },
    });
  },
  { access: "superadmin" }
);
