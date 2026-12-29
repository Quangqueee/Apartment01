import type { Metadata } from "next";
import ViewingCartPageClient from "@/components/viewing-cart-page-client";

export const metadata: Metadata = {
  title: "Giỏ xem nhà",
  description:
    "Đặt lịch đi xem nhiều căn hộ cùng một lượt (tối đa 4 căn) hoàn toàn miễn phí tại Hanoi Residences.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function ViewingCartPage() {
  return <ViewingCartPageClient />;
}
