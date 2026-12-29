import { MetadataRoute } from "next";
import { SITE, SITE_PATHS } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  const disallowRoutes = [
    "/api/",
    "/ctv-register",
    "/admin/",
    "/login",
    "/signup",
    "/forgot-password",
    "/reset-password",
    "/profile",
    "/favorites",
    "/gio-xem-nha",
    "/so-sanh",
    "/de-xuat/",
    "/huong-dan-cong-viec",
    "/tim-kiem?*",
    "/en/search?*",
  ];

  const aiUserAgents = [
    "GPTBot",
    "ChatGPT-User",
    "OAI-SearchBot",
    "PerplexityBot",
    "Perplexity-User",
    "ClaudeBot",
    "Claude-User",
    "anthropic-ai",
    "Claude-SearchBot",
    "Google-Extended",
    "GoogleOther",
    "Applebot-Extended",
    "DuckAssistBot",
    "MistralAI-User",
    "YouBot",
  ];

  const blockedScraperAgents = [
    "Bytespider",
    "AhrefsBot",
    "SemrushBot",
    "MJ12bot",
    "CCBot",
    "Amazonbot",
    "meta-externalagent",
  ];

  return {
    rules: [
      {
        userAgent: "Googlebot",
        allow: ["/", SITE_PATHS.llms, SITE_PATHS.llmsFull],
        disallow: disallowRoutes,
      },
      {
        userAgent: "Bingbot",
        allow: ["/", SITE_PATHS.llms, SITE_PATHS.llmsFull],
        disallow: disallowRoutes,
      },
      {
        userAgent: "*",
        allow: ["/", SITE_PATHS.llms, SITE_PATHS.llmsFull],
        disallow: disallowRoutes,
      },
      {
        userAgent: aiUserAgents,
        allow: ["/", SITE_PATHS.llms, SITE_PATHS.llmsFull],
        disallow: disallowRoutes,
      },
      {
        userAgent: blockedScraperAgents,
        disallow: ["/", ...disallowRoutes],
      },
    ],
    sitemap: `${SITE.url}/sitemap.xml`,
    host: SITE.url,
  };
}
