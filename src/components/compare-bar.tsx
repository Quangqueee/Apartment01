"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, FolderPlus, Scale, ShoppingBag, Trash2, X } from "lucide-react";
import { useCompare } from "@/context/compare-context";
import { useAuth } from "@/context/auth-context";
import CreateProposalDialog from "@/components/create-proposal-dialog";
import { ADMIN_PATH } from "@/lib/constants";
import { formatCardTitleUppercase } from "@/lib/utils";

type BarMode = "proposal" | "viewing" | "compare";

export default function CompareBar() {
  const pathname = usePathname();
  const { userData } = useAuth();
  const {
    items,
    maxItems,
    removeCompare,
    clearCompare,
    proposalItems,
    maxProposalItems,
    removeFromProposalCart,
    clearProposalCart,
    viewingCartItems,
    removeFromViewingCart,
    clearViewingCart,
  } = useCompare();
  const [proposalOpen, setProposalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<BarMode>("proposal");

  const role = (userData?.role || "").toLowerCase();
  const isStaff =
    role === "collaborator" ||
    role === "agent" ||
    role === "admin" ||
    role === "director";

  const hasProposal = isStaff && proposalItems.length > 0;
  const hasViewingCart =
    !isStaff && viewingCartItems.length > 0 && pathname !== "/gio-xem-nha";
  const hasCompare = items.length > 0 && pathname !== "/so-sanh";

  useEffect(() => {
    if (isStaff) {
      if (hasProposal && !hasCompare) setActiveTab("proposal");
      else if (!hasProposal && hasCompare) setActiveTab("compare");
    } else {
      if (hasViewingCart && !hasCompare) setActiveTab("viewing");
      else if (!hasViewingCart && hasCompare) setActiveTab("compare");
    }
  }, [isStaff, hasProposal, hasViewingCart, hasCompare]);

  const isListingDetailPage = /^\/(apartments|can-ho|can-ho-ngan-han)\/[^/]+/.test(
    pathname,
  );
  const isShortTermDetailPage = /^\/can-ho-ngan-han\/[^/]+/.test(pathname);

  const showBar =
    !pathname.startsWith(`/${ADMIN_PATH}`) &&
    !pathname.startsWith("/ban-do") &&
    !pathname.startsWith("/huong-dan-cong-viec") &&
    (hasProposal || hasViewingCart || hasCompare);

  if (!showBar && !(isStaff && proposalOpen)) {
    return null;
  }

  const effectiveMode: BarMode = isStaff
    ? hasProposal && (activeTab === "proposal" || !hasCompare)
      ? "proposal"
      : "compare"
    : hasViewingCart && (activeTab === "viewing" || !hasCompare)
      ? "viewing"
      : "compare";

  const displayItems =
    effectiveMode === "proposal"
      ? proposalItems
      : effectiveMode === "viewing"
        ? viewingCartItems
        : items;

  const showSwitcher =
    (isStaff && hasProposal && hasCompare) ||
    (!isStaff && hasViewingCart && hasCompare);

  return (
    <>
      {showBar && (
        <div
          className={`pwa-fixed-bar pointer-events-none fixed inset-x-0 z-[55] flex justify-center px-3 md:px-6 ${
            isShortTermDetailPage
              ? "bottom-[calc(var(--mobile-nav-height)+var(--safe-bottom)+80px)] md:bottom-[88px] lg:bottom-5"
              : isListingDetailPage
                ? "bottom-[calc(var(--mobile-nav-height)+var(--safe-bottom)+74px)] md:bottom-5"
                : "bottom-[calc(var(--mobile-nav-height)+var(--safe-bottom)+8px)] md:bottom-5"
          }`}
        >
        <div className="pointer-events-auto flex w-full max-w-3xl flex-col gap-2 rounded-2xl border border-white/15 bg-[#161615] md:bg-[#161615]/95 md:backdrop-blur-md px-3 sm:px-3.5 py-2.5 text-white shadow-[0_18px_45px_rgba(0,0,0,0.32)]">
          {showSwitcher && (
            <div className="flex items-center gap-1.5 border-b border-white/10 pb-2 text-[11px]">
              {isStaff ? (
                <button
                  type="button"
                  onClick={() => setActiveTab("proposal")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                    effectiveMode === "proposal"
                      ? "bg-[#cda533] text-stone-950"
                      : "bg-white/5 text-stone-300 hover:bg-white/10"
                  }`}
                >
                  <FolderPlus className="h-3 w-3" />
                  Giỏ đề xuất ({proposalItems.length}/{maxProposalItems})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab("viewing")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                    effectiveMode === "viewing"
                      ? "bg-[#cda533] text-stone-950"
                      : "bg-white/5 text-stone-300 hover:bg-white/10"
                  }`}
                >
                  <ShoppingBag className="h-3 w-3" />
                  Giỏ xem nhà ({viewingCartItems.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab("compare")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                  effectiveMode === "compare"
                    ? "bg-white text-stone-950"
                    : "bg-white/5 text-stone-300 hover:bg-white/10"
                }`}
              >
                <Scale className="h-3 w-3" />
                So sánh ({items.length}/{maxItems})
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#cda533]/20 text-[#e7c564] sm:flex">
                {effectiveMode === "proposal" ? (
                  <FolderPlus className="h-4 w-4" />
                ) : effectiveMode === "viewing" ? (
                  <ShoppingBag className="h-4 w-4" />
                ) : (
                  <Scale className="h-4 w-4" />
                )}
              </div>

              <div className="flex items-center gap-2 overflow-x-auto [&::-webkit-scrollbar]:hidden">
                {displayItems.map((item) => (
                  <div
                    key={item.id}
                    className="group relative flex shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-white/5 py-1 pl-1 pr-2"
                  >
                    <div className="h-8 w-8 overflow-hidden rounded-lg bg-stone-800 shrink-0">
                      {item.imageUrls?.[0] ? (
                        <img
                          src={item.imageUrls[0]}
                          alt={item.title}
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                    </div>
                    <span
                      className="hidden max-w-[96px] truncate text-xs font-medium uppercase text-stone-200 md:inline"
                      title={formatCardTitleUppercase(item.title)}
                    >
                      {formatCardTitleUppercase(item.title)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        effectiveMode === "proposal"
                          ? removeFromProposalCart(item.id)
                          : effectiveMode === "viewing"
                            ? removeFromViewingCart(item.id)
                            : removeCompare(item.id)
                      }
                      aria-label={`Bỏ ${item.title}`}
                      className="rounded-full p-0.5 text-stone-400 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={
                  effectiveMode === "proposal"
                    ? clearProposalCart
                    : effectiveMode === "viewing"
                      ? clearViewingCart
                      : clearCompare
                }
                aria-label="Xóa tất cả"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 text-stone-400 transition-colors hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-rose-300"
              >
                <Trash2 className="h-4 w-4" />
              </button>

              {effectiveMode === "proposal" ? (
                <button
                  type="button"
                  onClick={() => setProposalOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#cda533] px-3 sm:px-4 text-xs font-bold text-stone-950 shadow-sm transition-all hover:bg-[#dfb94b] md:text-sm"
                >
                  <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Tạo link khách ({proposalItems.length}/{maxProposalItems})
                  </span>
                </button>
              ) : effectiveMode === "viewing" ? (
                <Link
                  href="/gio-xem-nha"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#cda533] px-3 sm:px-4 text-xs font-bold text-stone-950 shadow-sm transition-all hover:bg-[#dfb94b] md:text-sm"
                >
                  <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Giỏ xem nhà ({viewingCartItems.length})
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <Link
                  href="/so-sanh"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#cda533] px-3 sm:px-3.5 text-xs font-bold text-stone-950 shadow-sm transition-all hover:bg-[#dfb94b] md:px-4 md:text-sm"
                >
                  <span>
                    So sánh ({items.length}/{maxItems})
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>
      )}

      {isStaff && (
        <CreateProposalDialog
          open={proposalOpen}
          onOpenChange={setProposalOpen}
          apartments={proposalItems.map((apt) => ({
            id: apt.id,
            title: apt.title,
            district: apt.district,
            price: apt.price,
            imageUrl: apt.imageUrls?.[0],
          }))}
          onSaved={clearProposalCart}
        />
      )}
    </>
  );
}
