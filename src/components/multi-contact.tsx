"use client";

import { useState } from "react";
import { Phone, X, MessageSquareText } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/auth-context";
import { useCompare } from "@/context/compare-context";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { ADMIN_PATH } from "@/lib/constants";
import { isAdmin, isAgent, isCollaborator } from "@/lib/rbac";
import { trackEvent } from "@/lib/analytics";
import { ZaloSvgIcon } from "@/components/icons/zalo-icon";

export { ZaloSvgIcon };

/* SVG FACEBOOK */
const FacebookSvgIcon = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="28"
    height="28"
    viewBox="0 0 48 48"
  >
    <path fill="#039be5" d="M24 5A19 19 0 1 0 24 43A19 19 0 1 0 24 5Z"></path>
    <path
      fill="#fff"
      d="M26.572,29.036h4.917l0.772-4.995h-5.69v-2.73c0-2.075,0.678-3.915,2.619-3.915h3.119v-4.359c-0.548-0.074-1.707-0.236-3.897-0.236c-4.573,0-7.254,2.415-7.254,7.917v3.323h-4.701v4.995h4.701v13.729C22.089,42.905,23.032,43,24,43c0.875,0,1.729-0.08,2.572-0.194V29.036z"
    ></path>
  </svg>
);

export default function MultiContact() {
  const pathname = usePathname();
  const { user, userData, loading } = useAuth();
  const { items: compareItems, viewingCartItems } = useCompare();
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const [isOpen, setIsOpen] = useState(false);
  const isStaffUi =
    isAdmin(userData?.role) || isCollaborator(userData?.role) || isAgent(userData?.role);

  if (pathname.startsWith(`/${ADMIN_PATH}`)) return null;
  if (pathname.startsWith("/huong-dan-cong-viec")) return null;
  if (pathname === "/ban-do" || pathname.startsWith("/ban-do/")) return null;
  if (/^\/(apartments|can-ho|can-ho-ngan-han)\/[^/]+/.test(pathname)) return null;
  if (isStaffUi) return null;
  if (loading && user) return null;

  const hasViewingCartBar =
    viewingCartItems.length > 0 && pathname !== "/gio-xem-nha";
  const hasCompareBar = compareItems.length > 0 && pathname !== "/so-sanh";
  const compareBarVisible = hasViewingCartBar || hasCompareBar;
  const compareBarDoubleRow = hasViewingCartBar && hasCompareBar;

  return (
    <>
      <div
        className={cn(
          "pwa-fixed-bar fixed z-[35] right-3 md:bottom-6 md:right-6 flex flex-col items-end gap-2.5 pointer-events-none",
          compareBarDoubleRow
            ? "bottom-[calc(var(--mobile-nav-height)+var(--safe-bottom)+116px)]"
            : compareBarVisible
              ? "bottom-[calc(var(--mobile-nav-height)+var(--safe-bottom)+80px)]"
              : "bottom-[calc(var(--mobile-nav-height)+var(--safe-bottom)+12px)]",
        )}
      >
        {/* KHUNG POP-UP LIÊN HỆ */}
        <div
          className={cn(
            "flex flex-col gap-2 p-2.5 bg-white rounded-2xl shadow-[0_10px_30px_rgba(0,0,0,0.15)] border border-gray-100 pointer-events-auto transition-all duration-300 transform origin-bottom-right w-max",
            isOpen
              ? "opacity-100 scale-100 translate-y-0"
              : "opacity-0 scale-95 translate-y-4 pointer-events-none h-0 p-0 overflow-hidden border-0",
          )}
        >
          {/* 1. Messenger */}
          <a
            href="https://www.facebook.com/hanoiiresidence/"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Truy cập trang Facebook của chúng tôi"
            className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-gray-50 transition-colors group"
          >
            <div className="w-7 h-7 flex items-center justify-center shrink-0">
              <FacebookSvgIcon />
            </div>
            <span className="text-sm font-semibold text-gray-700 group-hover:text-[#039be5] whitespace-nowrap pr-2">
              Facebook
            </span>
          </a>

          {/* 2. Zalo Chat */}
          <a
            href="https://zalo.me/0812442111"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackEvent("click_zalo", { placement: "multi_contact_fab" })}
            className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-gray-50 transition-colors group"
          >
            <div className="w-7 h-7 flex items-center justify-center shrink-0">
              <ZaloSvgIcon />
            </div>
            <span className="text-sm font-semibold text-gray-700 group-hover:text-[#2962ff] whitespace-nowrap pr-2">
              Zalo
            </span>
          </a>

          {/* 3. Gọi điện thoại */}
          <a
            href="tel:+84812442111"
            onClick={() => trackEvent("click_call", { placement: "multi_contact_fab" })}
            className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-gray-50 transition-colors group"
          >
            <div className="w-7 h-7 rounded-full bg-yellow-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Phone size={14} className="animate-tada-hard" />
            </div>
            <span className="text-sm font-semibold text-gray-700 group-hover:text-yellow-600 whitespace-nowrap pr-2">
              081 2442 111
            </span>
          </a>
        </div>

        {/* NÚT BẤM CHÍNH — gọn trên mobile 375px để không đè chữ */}
        <div className="relative pointer-events-auto mt-1">
          <div className="absolute inset-[-3px] rounded-full bg-[#CDA533]/35 animate-pulse-hard-ring"></div>

          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            aria-label={isEn ? "Quick contact" : "Liên hệ nhanh"}
            className={cn(
              "relative flex flex-col items-center justify-center w-12 h-12 md:w-14 md:h-14 rounded-full cursor-pointer opacity-90 hover:opacity-100",
              "bg-gradient-to-r from-[#CDA533] to-[#B89124] hover:from-[#e3b944] hover:to-[#CDA533]",
              "text-[#1A2D25] shadow-[0_8px_20px_rgba(205,165,51,0.38)]",
              "transition-all duration-300 hover:scale-105 active:scale-95",
            )}
          >
            {isOpen ? (
              <X size={20} className="transition-transform duration-300" />
            ) : (
              <>
                <MessageSquareText
                  size={18}
                  className="animate-tada-hard md:mb-0.5"
                />
                <span className="hidden md:block text-[9px] font-extrabold tracking-wide leading-none uppercase antialiased">
                  {isEn ? "Contact" : "Liên hệ"}
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      <style jsx global>{`
        @keyframes tada-hard {
          0% {
            transform: scale(1);
          }
          10%,
          20% {
            transform: scale(0.9) rotate(-15deg);
          }
          30%,
          50%,
          70%,
          90% {
            transform: scale(1.2) rotate(15deg);
          }
          40%,
          60%,
          80% {
            transform: scale(1.2) rotate(-15deg);
          }
          100% {
            transform: scale(1) rotate(0);
          }
        }
        .animate-tada-hard {
          animation: tada-hard 2s ease-in-out infinite;
        }
        @keyframes pulse-hard-ring {
          0% {
            transform: scale(0.8);
            opacity: 0.8;
          }
          100% {
            transform: scale(1.6);
            opacity: 0;
          }
        }
        .animate-pulse-hard-ring {
          animation: pulse-hard-ring 2s cubic-bezier(0.25, 0.46, 0.45, 0.94)
            infinite;
        }
      `}</style>
    </>
  );
}
