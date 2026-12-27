"use client";
import { useEffect, useRef } from "react";
import { LogIn, X } from "lucide-react";
import { lockBackgroundScroll } from "@/lib/mobile-scroll-lock";

export default function AuthModal({
  isOpen,
  onClose,
  onConfirm,
}: {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const navigatingRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    navigatingRef.current = false;
    const lock = lockBackgroundScroll();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      lock.release({ isNavigating: navigatingRef.current });
      navigatingRef.current = false;
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 pt-[max(1rem,var(--safe-top))] pb-[max(1rem,var(--safe-bottom))] animate-in fade-in duration-300"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm max-h-[calc(100dvh-2rem-var(--safe-top)-var(--safe-bottom))] overflow-y-auto overscroll-contain rounded-3xl sm:rounded-[3rem] bg-white p-6 sm:p-10 shadow-2xl transition-all scale-100 border border-gray-100"
      >
        <div className="flex justify-end -mt-2 -mr-2 sm:-mt-4 sm:-mr-4">
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="flex h-10 w-10 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors"
          >
            <X size={20} />
          </button>
        </div>
        <div className="text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-2xl bg-orange-50 text-orange-600">
            <LogIn size={26} />
          </div>
          <h3
            id="auth-modal-title"
            className="text-xl font-black uppercase text-gray-900 tracking-tighter"
          >
            Yêu cầu đăng nhập
          </h3>
          <p className="mt-3 text-sm font-medium text-gray-500 leading-relaxed px-2">
            Vui lòng đăng nhập tài khoản để lưu lại những căn hộ yêu thích của
            bạn.
          </p>
          <div className="mt-7 sm:mt-10 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => {
                navigatingRef.current = true;
                onConfirm();
              }}
              className="w-full min-h-[48px] rounded-2xl bg-gray-900 py-3.5 text-xs font-black text-white hover:bg-orange-600 transition-all uppercase tracking-widest shadow-lg"
            >
              Đăng nhập ngay
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] text-[11px] font-black text-gray-400 uppercase tracking-[0.2em] hover:text-gray-600 py-2 transition-colors"
            >
              Để sau
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
