import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { PublicPageShell } from "@/components/public-page-shell";
import { FaqPageClient } from "@/components/help/help-pages-client";
import { SITE_PATHS } from "@/lib/site";
import { buildFaqJsonLd } from "@/lib/structured-data";

export const metadata: Metadata = {
  title: "Câu hỏi thường gặp",
  description:
    "Giải đáp về thuê căn hộ Hà Nội tại Hanoi Residences: khu vực cho thuê, giá, xem nhà, đặt cọc, thú cưng, phí dịch vụ và hỗ trợ khách nước ngoài.",
  alternates: {
    canonical: SITE_PATHS.faq,
    languages: {
      "vi-VN": SITE_PATHS.faq,
      en: "/en/faq",
      "x-default": SITE_PATHS.faq,
    },
  },
  openGraph: {
    title: "Câu hỏi thường gặp | Hanoi Residences",
    description:
      "Giải đáp về thuê căn hộ Hà Nội tại Hanoi Residences: khu vực cho thuê, giá, xem nhà, đặt cọc, thú cưng, phí dịch vụ và hỗ trợ khách nước ngoài.",
    url: SITE_PATHS.faq,
    type: "website",
  },
};

export default function FaqPage() {
  return (
    <PublicPageShell>
      <JsonLd id="schema-faq" data={buildFaqJsonLd()} />
      <FaqPageClient />
    </PublicPageShell>
  );
}
