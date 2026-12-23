import "server-only";
import { NextResponse } from "next/server";
import { COOKIE_NAMES, getCookieOptions, getClearCookieOptions } from "@/lib/security/tokens";

export function setAuthCookies(response: NextResponse, tokens: { accessToken: string; refreshToken: string }): void {
  response.cookies.set(COOKIE_NAMES.ACCESS_TOKEN, tokens.accessToken, getCookieOptions("access"));
  response.cookies.set(COOKIE_NAMES.REFRESH_TOKEN, tokens.refreshToken, getCookieOptions("refresh"));
}

/** Expires both cookies using the same paths they were set with (otherwise the browser keeps them). */
export function clearAuthCookies(response: NextResponse): void {
  response.cookies.set(COOKIE_NAMES.ACCESS_TOKEN, "", getClearCookieOptions("access"));
  response.cookies.set(COOKIE_NAMES.REFRESH_TOKEN, "", getClearCookieOptions("refresh"));
}
