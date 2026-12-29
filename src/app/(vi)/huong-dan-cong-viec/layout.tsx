import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Tài liệu hướng dẫn công việc | Hanoi Residences",
  robots: {
    index: false,
    follow: false,
  },
};

export default function HuongDanCongViecLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
