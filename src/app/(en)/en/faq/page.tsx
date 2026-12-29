import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { PublicPageShell } from "@/components/public-page-shell";
import { FaqPageClient } from "@/components/help/help-pages-client";
import { SITE, SITE_PATHS, absoluteUrl } from "@/lib/site";
import { buildFaqJsonLd } from "@/lib/structured-data";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "Frequently Asked Questions",
  description:
    "Answers about renting an apartment in Hanoi with Hanoi Residences: districts, transparent pricing, viewings, deposits, pet-friendly buildings, utility fees, and expat support.",
  alternates: {
    canonical: "/en/faq",
    languages: {
      "vi-VN": SITE_PATHS.faq,
      en: "/en/faq",
      "x-default": SITE_PATHS.faq,
    },
  },
  openGraph: {
    title: `Frequently Asked Questions | ${SITE.name}`,
    description:
      "Answers about renting an apartment in Hanoi with Hanoi Residences: districts, transparent pricing, viewings, deposits, pet-friendly buildings, utility fees, and expat support.",
    url: absoluteUrl("/en/faq"),
    siteName: SITE.name,
    locale: "en_US",
    type: "website",
  },
};

export default function EnFaqPage() {
  return (
    <PublicPageShell>
      <JsonLd id="schema-faq" data={buildFaqJsonLd("en")} />
      <FaqPageClient />
    </PublicPageShell>
  );
}
