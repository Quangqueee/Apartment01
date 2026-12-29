import type { Metadata } from "next";
import ProposalViewClient from "@/components/proposal-view-client";

export const metadata: Metadata = {
  title: "Bộ đề xuất căn hộ dành riêng cho bạn",
  description:
    "Danh sách căn hộ cho thuê chọn lọc kèm hình ảnh, giá thuê và chi phí minh bạch từ Hanoi Residences.",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function ProposalPublicPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProposalViewClient proposalId={id} />;
}
