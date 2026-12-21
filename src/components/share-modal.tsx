"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Link as LinkIcon, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  copyFromElement,
  copyOrShareText,
  copyTextNow,
  ensureCopyField,
  getPageShareUrl,
  openMessengerWithLink,
  openZaloWithLink,
  prefersNativeShare,
  type SharePayload,
} from "@/lib/web-share";

const MessengerSvgIcon = ({ className }: { className?: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    className={className}
  >
    <defs>
      <linearGradient
        id="messenger-grad"
        x1="12.0229"
        y1="23.3662"
        x2="11.9644"
        y2="2.57322"
        gradientUnits="userSpaceOnUse"
      >
        <stop stopColor="#0068FF" />
        <stop offset="0.77" stopColor="#A033FF" />
        <stop offset="1" stopColor="#FF5280" />
      </linearGradient>
    </defs>
    <path
      fill="url(#messenger-grad)"
      d="M12 2C6.18 2 1.5 6.36 1.5 11.75C1.5 14.86 3.03 17.63 5.48 19.38V23C5.48 23.28 5.76 23.46 6.02 23.33L8.85 21.84C9.85 22.09 10.91 22.25 12 22.25C17.82 22.25 22.5 17.89 22.5 12.5C22.5 7.11 17.82 2 12 2ZM12.7 14.84L10.23 12.19L5.34 14.84L10.74 9.1L13.29 11.77L18.11 9.12L12.7 14.84Z"
    />
  </svg>
);

const ZaloSvgIcon = ({ className }: { className?: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 48 48"
    className={className}
  >
    <path
      fill="#2962ff"
      d="M15,36V6.827l-1.211-0.811C8.64,8.083,5,13.112,5,19v10c0,7.732,6.268,14,14,14h10  c4.722,0,8.883-2.348,11.417-5.931V36H15z"
    ></path>
    <path
      fill="#eee"
      d="M29,5H19c-1.845,0-3.601,0.366-5.214,1.014C10.453,9.25,8,14.528,8,19  c0,6.771,0.936,10.735,3.712,14.607c0.216,0.301,0.357,0.653,0.376,1.022c0.043,0.835-0.129,2.365-1.634,3.742  c-0.162,0.148-0.059,0.419,0.16,0.428c0.942,0.041,2.843-0.014,4.797-0.877c0.557-0.246,1.191-0.203,1.729,0.083  C20.453,39.764,24.333,40,28,40c4.676,0,9.339-1.04,12.417-2.916C42.038,34.799,43,32.014,43,29V19C43,11.268,36.732,5,29,5z"
    ></path>
    <path
      fill="#2962ff"
      d="M36.75,27C34.683,27,33,25.317,33,23.25s1.683-3.75,3.75-3.75s3.75,1.683,3.75,3.75 S38.817,27,36.75,27z M36.75,21c-1.24,0-2.25,1.01-2.25,2.25s1.01,2.25,2.25,2.25S39,24.49,39,23.25S37.99,21,36.75,21z"
    ></path>
    <path
      fill="#2962ff"
      d="M31.5,27h-1c-0.276,0-0.5-0.224-0.5-0.5V18h1.5V27z"
    ></path>
    <path
      fill="#2962ff"
      d="M27,19.75v0.519c-0.629-0.476-1.403-0.769-2.25-0.769c-2.067,0-3.75,1.683-3.75,3.75  S22.683,27,24.75,27c0.847,0,1.621-0.293,2.25-0.769V26.5c0,0.276,0.224,0.5,0.5,0.5h1v-7.25H27z M24.75,25.5 c-1.24,0-2.25-1.01-2.25-2.25S23.51,21,24.75,21S27,22.01,27,23.25S25.99,25.5,24.75,25.5z"
    ></path>
    <path
      fill="#2962ff"
      d="M21.25,18h-8v1.5h5.321L13,26h0.026c-0.163,0.211-0.276,0.463-0.276,0.75V27h7.5  c0.276,0,0.5-0.224,0.5-0.5v-1h-5.321L21,19h-0.026c0.163-0.211,0.276-0.463,0.276-0.75V18z"
    ></path>
  </svg>
);

export default function ShareModal({
  isOpen,
  onClose,
  payload,
}: {
  isOpen: boolean;
  onClose: () => void;
  payload: SharePayload;
}) {
  const [copied, setCopied] = useState(false);
  const copyFieldRef = useRef<HTMLTextAreaElement>(null);
  const actionLockRef = useRef(false);
  const { toast } = useToast();

  const runShareAction = (action: () => void) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    action();
    window.setTimeout(() => {
      actionLockRef.current = false;
    }, 700);
  };

  useEffect(() => {
    if (!isOpen) {
      setCopied(false);
      return;
    }
    ensureCopyField();
  }, [isOpen]);

  const shareUrl = () => payload.url || getPageShareUrl();

  const copyLinkNow = (url: string) =>
    copyFromElement(copyFieldRef.current, url) || copyTextNow(url);

  const handleCopyLink = () => {
    runShareAction(() => {
      void (async () => {
        const url = shareUrl();
        const result = await copyOrShareText(url, {
          title: payload.title,
          url,
        });

        if (result === "copied") {
          setCopied(true);
          toast({
            title: "Đã sao chép liên kết!",
            className: "bg-black text-white border-none",
          });
          setTimeout(() => setCopied(false), 2000);
          return;
        }

        if (result === "shared" || result === "cancelled") {
          onClose();
          return;
        }

        toast({
          variant: "destructive",
          title: "Không sao chép được",
          description: "Hãy chọn Zalo hoặc Messenger trong danh sách chia sẻ.",
        });
      })();
    });
  };

  const handleMessengerShare = () => {
    runShareAction(() => {
      const url = shareUrl();
      copyLinkNow(url);
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        void navigator.clipboard.writeText(url);
      }
      openMessengerWithLink(url);

      toast({
        title: "Đã sao chép link!",
        description: "Đang mở Messenger để bạn dán gửi bạn bè.",
        className: "bg-purple-50 text-purple-900 border-purple-200",
      });
    });
  };

  const handleZaloShare = () => {
    runShareAction(() => {
      const url = shareUrl();
      if (!prefersNativeShare()) {
        copyLinkNow(url);
      }
      openZaloWithLink(url);

      toast({
        title: "Đang mở Zalo",
        description: "Nếu không tự điền, dán link từ Chia sẻ → Copy.",
        className: "bg-blue-50 text-blue-900 border-blue-100",
      });
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          "p-0 border-none shadow-2xl z-[100] gap-0 bg-white flex flex-col overflow-hidden [&>button.absolute]:hidden",
          "sm:max-w-[400px] sm:rounded-[2rem]",
          "dialog-sheet-mobile max-sm:w-full max-sm:rounded-t-[2rem] max-sm:rounded-b-none max-sm:pb-[var(--safe-bottom)]",
          "max-sm:data-[state=open]:animate-in max-sm:data-[state=closed]:animate-out",
          "max-sm:data-[state=open]:slide-in-from-bottom-full max-sm:data-[state=closed]:slide-out-to-bottom-full",
          "max-sm:duration-300 max-sm:ease-out",
        )}
      >
        <DialogHeader className="px-6 py-5 border-b border-gray-100 flex flex-row items-center justify-between sticky top-0 bg-white z-10 shrink-0 text-left">
          <DialogTitle className="font-headline text-[18px] font-bold text-gray-900 m-0 !mt-0 leading-none">
            Chia sẻ căn hộ này
          </DialogTitle>
          <button
            onClick={onClose}
            className="p-1.5 -mr-1.5 rounded-full hover:bg-gray-100 transition-colors focus:outline-none"
          >
            <X className="h-5 w-5 text-gray-500" />
          </button>
        </DialogHeader>

        <div className="relative flex flex-col gap-3 p-5 bg-white rounded-b-[2rem]">
          <textarea
            ref={copyFieldRef}
            aria-hidden="true"
            tabIndex={-1}
            readOnly
            inputMode="none"
            autoComplete="off"
            className="pointer-events-none absolute left-0 top-0 h-px w-px caret-transparent opacity-[0.01]"
            style={{ fontSize: 16 }}
          />
          <button
            type="button"
            onClick={handleCopyLink}
            aria-label="Sao chép liên kết căn hộ"
            className="flex items-center gap-4 p-3.5 rounded-[1.25rem] bg-white border border-gray-100 shadow-[0_2px_15px_rgba(0,0,0,0.03)] hover:border-gray-300 transition-all group"
          >
            <div
              className={cn(
                "p-2.5 rounded-full text-white transition-colors",
                copied ? "bg-green-500" : "bg-gray-400 group-hover:bg-gray-600",
              )}
            >
              {copied ? (
                <Check className="h-5 w-5" />
              ) : (
                <LinkIcon className="h-5 w-5" />
              )}
            </div>
            <div className="text-left min-w-0">
              <p className="font-bold text-gray-900 text-[15px] mb-0.5">
                Sao chép liên kết
              </p>
              <p className="text-[13px] text-gray-500 leading-snug">
                Copy link
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleMessengerShare}
            aria-label="Chia sẻ qua Facebook Messenger"
            className="flex items-center gap-4 p-3.5 rounded-[1.25rem] bg-white border border-purple-100 shadow-[0_2px_15px_rgba(160,51,255,0.06)] hover:border-purple-300 transition-all"
          >
            <div className="p-1 rounded-full bg-white text-white shrink-0">
              <MessengerSvgIcon className="h-[40px] w-[40px]" />
            </div>
            <div className="text-left">
              <p className="font-bold text-transparent bg-clip-text bg-gradient-to-r from-[#0068FF] to-[#FF5280] text-[15px] mb-0.5">
                Messenger
              </p>
              <p className="text-[13px] text-gray-500 leading-snug">
                Gửi tin nhắn riêng tư
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleZaloShare}
            aria-label="Chia sẻ qua Zalo"
            className="flex items-center gap-4 p-3.5 rounded-[1.25rem] bg-white border border-[#0068FF]/20 shadow-[0_2px_15px_rgba(0,104,255,0.05)] hover:border-[#0068FF]/40 transition-all"
          >
            <div className="p-1 rounded-full bg-white text-white">
              <ZaloSvgIcon className="h-[40px] w-[40px]" />
            </div>
            <div className="text-left">
              <p className="font-bold text-[#0068FF] text-[15px] mb-0.5">
                Zalo
              </p>
              <p className="text-[13px] text-[#0068FF]/70 leading-snug">
                Sao chép & mở Zalo
              </p>
            </div>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
