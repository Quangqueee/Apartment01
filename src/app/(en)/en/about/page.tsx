import type { Metadata } from "next";
import AboutSection from "@/app/(vi)/about/page";
import { PublicPageShell } from "@/components/public-page-shell";
import { SITE, SITE_PATHS, absoluteUrl } from "@/lib/site";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "About Us",
  description:
    "Since 2020, Hanoi Residences has offered verified serviced apartments and condos in Hanoi with real photos, transparent VND/USD pricing, and dedicated bilingual support.",
  alternates: {
    canonical: "/en/about",
    languages: {
      "vi-VN": SITE_PATHS.about,
      en: "/en/about",
      "x-default": SITE_PATHS.about,
    },
  },
  openGraph: {
    title: `About Us | ${SITE.name}`,
    description:
      "Since 2020, Hanoi Residences has offered verified serviced apartments and condos in Hanoi with real photos, transparent VND/USD pricing, and dedicated bilingual support.",
    url: absoluteUrl("/en/about"),
    siteName: SITE.name,
    locale: "en_US",
    type: "website",
  },
};

export default function EnAboutPage() {
  return (
    <PublicPageShell>
      <AboutSection />
    </PublicPageShell>
  );
}
