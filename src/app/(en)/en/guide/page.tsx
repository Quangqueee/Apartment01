import type { Metadata } from "next";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { CamNangPageClient } from "@/components/help/help-pages-client";
import { HOME_INNER_DISTRICTS } from "@/lib/data";
import { SITE, absoluteUrl } from "@/lib/site";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "Hanoi Apartment Rental Guide",
  description:
    "Practical guide to renting in central Hanoi: choosing a district, checking fire safety basics, comparing service electricity vs EVN tiers, deposits, and temporary residence registration.",
  alternates: {
    canonical: "/en/guide",
    languages: {
      "vi-VN": "/cam-nang",
      en: "/en/guide",
      "x-default": "/cam-nang",
    },
  },
  openGraph: {
    title: `Hanoi Apartment Rental Guide | ${SITE.name}`,
    description:
      "Practical guide to renting in central Hanoi: choosing a district, checking fire safety basics, comparing service electricity vs EVN tiers, deposits, and temporary residence registration.",
    url: absoluteUrl("/en/guide"),
    siteName: SITE.name,
    locale: "en_US",
    type: "website",
  },
};

export default function EnGuidePage() {
  return (
    <>
      <Header />
      <CamNangPageClient districts={HOME_INNER_DISTRICTS} />
      <Footer />
    </>
  );
}
