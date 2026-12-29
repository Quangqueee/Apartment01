import type { Metadata } from "next";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { CostCalculatorPageClient } from "@/components/help/help-pages-client";
import { SITE, absoluteUrl } from "@/lib/site";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "Real Rent Cost Calculator in Hanoi",
  description:
    "Estimate your true monthly apartment cost in Hanoi including base rent, electricity, water (per person or per m³), building service fees, and internet.",
  alternates: {
    canonical: "/en/tools/rent-cost-calculator",
    languages: {
      "vi-VN": "/cong-cu/tinh-chi-phi-thue-nha",
      en: "/en/tools/rent-cost-calculator",
      "x-default": "/cong-cu/tinh-chi-phi-thue-nha",
    },
  },
  openGraph: {
    title: `Real Rent Cost Calculator in Hanoi | ${SITE.name}`,
    description:
      "Estimate your true monthly apartment cost in Hanoi including base rent, electricity, water (per person or per m³), building service fees, and internet.",
    url: absoluteUrl("/en/tools/rent-cost-calculator"),
    siteName: SITE.name,
    locale: "en_US",
    type: "website",
  },
};

export default function EnRentCostCalculatorPage() {
  return (
    <>
      <Header />
      <CostCalculatorPageClient />
      <Footer />
    </>
  );
}
