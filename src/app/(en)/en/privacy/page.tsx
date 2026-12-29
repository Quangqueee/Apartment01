import type { Metadata } from "next";
import { PublicPageShell } from "@/components/public-page-shell";
import { PrivacyPageClient } from "@/components/help/help-pages-client";
import { SITE_PATHS } from "@/lib/site";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How Hanoi Residences collects, uses, and protects your personal information when you browse apartments, schedule a viewing, or register as a partner.",
  alternates: {
    canonical: "/en/privacy",
    languages: {
      "vi-VN": SITE_PATHS.privacy,
      en: "/en/privacy",
      "x-default": SITE_PATHS.privacy,
    },
  },
};

export default function EnPrivacyPage() {
  return (
    <PublicPageShell>
      <PrivacyPageClient />
    </PublicPageShell>
  );
}
