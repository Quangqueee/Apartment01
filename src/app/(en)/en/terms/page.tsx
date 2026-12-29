import type { Metadata } from "next";
import { PublicPageShell } from "@/components/public-page-shell";
import { TermsPageClient } from "@/components/help/help-pages-client";
import { SITE_PATHS } from "@/lib/site";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms governing your use of Hanoi Residences when browsing apartments, scheduling viewings, or registering as a landlord or partner in Hanoi.",
  alternates: {
    canonical: "/en/terms",
    languages: {
      "vi-VN": SITE_PATHS.terms,
      en: "/en/terms",
      "x-default": SITE_PATHS.terms,
    },
  },
};

export default function EnTermsPage() {
  return (
    <PublicPageShell>
      <TermsPageClient />
    </PublicPageShell>
  );
}
