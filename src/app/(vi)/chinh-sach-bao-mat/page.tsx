import type { Metadata } from "next";
import { PublicPageShell } from "@/components/public-page-shell";
import { PrivacyPageClient } from "@/components/help/help-pages-client";
import { SITE_PATHS } from "@/lib/site";

export const metadata: Metadata = {
  title: "Chính sách bảo mật",
  description:
    "Cách Hanoi Residences thu thập, sử dụng và bảo vệ thông tin cá nhân khi bạn tìm thuê căn hộ, đặt lịch xem nhà hoặc đăng ký hợp tác.",
  alternates: {
    canonical: SITE_PATHS.privacy,
    languages: {
      "vi-VN": SITE_PATHS.privacy,
      en: "/en/privacy",
      "x-default": SITE_PATHS.privacy,
    },
  },
};

export default function PrivacyPage() {
  return (
    <PublicPageShell>
      <PrivacyPageClient />
    </PublicPageShell>
  );
}
