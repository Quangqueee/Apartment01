"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/auth-context";
import { ADMIN_PATH } from "@/lib/constants";

export default function SharedDataRemovedPage() {
  const router = useRouter();
  const { userData, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    const role = (userData?.role || "").toLowerCase();
    if (role === "director" || role === "admin" || role === "agent") {
      router.replace(`/${ADMIN_PATH}`);
    } else {
      router.replace("/profile");
    }
  }, [loading, userData?.role, router]);

  return null;
}
