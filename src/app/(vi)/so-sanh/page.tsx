import type { Metadata } from "next";
import ComparePageClient from "@/components/compare-page-client";

export const metadata: Metadata = {
  title: "So sánh căn hộ",
  description:
    "So sánh chi tiết giá thuê, diện tích, chi phí và tiện ích giữa các căn hộ tại Hanoi Residences.",
};

export default function ComparePage() {
  return <ComparePageClient />;
}
