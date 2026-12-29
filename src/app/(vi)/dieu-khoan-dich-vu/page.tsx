import type { Metadata } from "next";
import { PublicPageShell } from "@/components/public-page-shell";
import { TermsPageClient } from "@/components/help/help-pages-client";
import { SITE_PATHS } from "@/lib/site";

export const metadata: Metadata = {
  title: "Điều khoản dịch vụ",
  description:
    "Điều kiện sử dụng website Hanoi Residences khi tìm thuê căn hộ, xem nhà, hoặc đăng ký hợp tác với tư cách chủ nhà tại Hà Nội.",
  alternates: {
    canonical: SITE_PATHS.terms,
    languages: {
      "vi-VN": SITE_PATHS.terms,
      en: "/en/terms",
      "x-default": SITE_PATHS.terms,
    },
  },
};

export default function TermsPage() {
  return (
    <PublicPageShell>
      <TermsPageClient />
    </PublicPageShell>
  );
}
