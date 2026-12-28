import type { MetadataRoute } from "next";

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

/** Only the public pages are for search engines; the app and the API are private. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ["/", "/login", "/register"], disallow: ["/api/", "/dashboard", "/admin", "/settings", "/progress", "/projects", "/documents", "/reports", "/assistant", "/notes"] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
