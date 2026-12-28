import { NextRequest } from "next/server";


export const ORIGIN = "http://localhost:3000";

const rand = () => Math.floor(Math.random() * 254) + 1;

/**
 * Minimal browser stand-in for calling App Router handlers directly: keeps a cookie jar
 * (honouring cookie paths and Max-Age=0 deletion) and sends a same-origin Origin header.
 */
export class TestClient {
  private cookies = new Map<string, { value: string; path: string }>();

  /** Each client looks like a distinct device/IP so per-IP rate limits apply realistically. */
  private readonly ip: string;

  constructor(private readonly options: { origin?: string | null; ip?: string } = {}) {
    this.ip = options.ip ?? `10.${rand()}.${rand()}.${rand()}`;
  }

  cookie(name: string): string | undefined {
    return this.cookies.get(name)?.value;
  }

  setCookie(name: string, value: string, path = "/") {
    this.cookies.set(name, { value, path });
  }

  clearCookies() {
    this.cookies.clear();
  }

  async call<P extends Record<string, string>>(
    handler: (req: NextRequest, ctx: { params: Promise<P> }) => Promise<Response>,
    method: string,
    path: string,
    body?: unknown,
    params: P = {} as P,
    headers: Record<string, string> = {}
  ) {
    const cookieHeader = Array.from(this.cookies.entries())
      .filter(([, c]) => path.startsWith(c.path))
      .map(([k, c]) => `${k}=${c.value}`)
      .join("; ");

    const origin = this.options.origin === undefined ? ORIGIN : this.options.origin;
    const req = new NextRequest(`${ORIGIN}${path}`, {
      method,
      headers: {
        host: "localhost:3000",
        "x-forwarded-for": this.ip,
        ...(origin ? { origin } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const res = await handler(req, { params: Promise.resolve(params) });
    for (const raw of res.headers.getSetCookie()) {
      const [pair, ...attrs] = raw.split(";").map((s) => s.trim());
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const pathAttr = attrs.find((a) => a.toLowerCase().startsWith("path="));
      const cookiePath = pathAttr ? pathAttr.slice(5) : "/";
      const maxAge = attrs.find((a) => a.toLowerCase().startsWith("max-age="));
      const expired = (maxAge && Number(maxAge.slice(8)) <= 0) || value === "";
      const existing = this.cookies.get(name);
      if (expired) {
        // Browsers only delete when the path matches the stored cookie's path.
        if (existing && existing.path === cookiePath) this.cookies.delete(name);
      } else {
        this.cookies.set(name, { value, path: cookiePath });
      }
    }

    const text = await res.text();
    let json: { success: boolean; data?: unknown; error?: { code: string; message: string; details?: unknown } } | undefined;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    return { status: res.status, headers: res.headers, json, text };
  }
}
