'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import { ArrowLeft, Building2 } from 'lucide-react';
import ApartmentFormSkeleton from "@/components/apartment-form-skeleton";
import { ADMIN_PATH } from '@/lib/constants';
import { Button } from '@/components/ui/button';

const ApartmentForm = dynamic(() => import('@/components/apartment-form'), {
  loading: () => <ApartmentFormSkeleton />,
});

export default function NewApartmentPage() {
  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Building2 className="h-6 w-6 text-[#cda533]" />
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">
              Thêm căn hộ mới
            </h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Dán nhanh tin gốc để tự tách thông số &amp; chi phí, tùy chỉnh Prompt AI viết bài chuẩn SEO, tải ảnh và lưu ngay số chủ nhà thật.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href={`/${ADMIN_PATH}/apartments`}>
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Danh sách căn hộ
          </Link>
        </Button>
      </div>
      <ApartmentForm />
    </div>
  );
}
