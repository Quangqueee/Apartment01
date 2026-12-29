"use client";

import Link from "next/link";
import { getApartmentById } from "@/lib/data-client";
import { notFound } from "next/navigation";
import { useEffect, useState, use } from "react";
import { ArrowLeft, Building2 } from "lucide-react";
import { Apartment } from "@/lib/types";
import dynamic from "next/dynamic";
import ApartmentFormSkeleton from "@/components/apartment-form-skeleton";
import { ADMIN_PATH } from "@/lib/constants";
import { Button } from "@/components/ui/button";

const ApartmentForm = dynamic(() => import("@/components/apartment-form"), {
  loading: () => <ApartmentFormSkeleton />,
  ssr: false,
});

type EditApartmentPageProps = {
  params: Promise<{ id: string }>;
};

export default function EditApartmentPage({ params }: EditApartmentPageProps) {
  const { id } = use(params);

  const [apartment, setApartment] = useState<Apartment | null | undefined>(
    undefined,
  );

  useEffect(() => {
    async function fetchApartment() {
      const data = await getApartmentById(id);
      setApartment(data);
    }
    fetchApartment();
  }, [id]);

  if (apartment === null) {
    notFound();
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Building2 className="h-6 w-6 text-[#cda533]" />
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">
              Chỉnh sửa căn hộ
            </h1>
          </div>
          {apartment?.sourceCode && (
            <p className="text-sm text-muted-foreground">
              Mã nguồn: <strong className="text-gray-800">{apartment.sourceCode}</strong>
              {apartment.title ? ` · ${apartment.title}` : ""}
            </p>
          )}
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href={`/${ADMIN_PATH}/apartments`}>
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Danh sách căn hộ
          </Link>
        </Button>
      </div>
      {apartment === undefined ? (
        <ApartmentFormSkeleton />
      ) : (
        <ApartmentForm apartment={apartment} />
      )}
    </div>
  );
}
