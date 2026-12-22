import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Phone } from "lucide-react";
import { ZaloSvgIcon } from "@/components/icons/zalo-icon";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { getDictionary } from "@/lib/i18n";
import { SITE } from "@/lib/site";
import { HOTLINE_TEL_HREF, ZALO_PHONE_NUMBER } from "@/lib/zalo-contact";

export const metadata: Metadata = {
  title: "Hanoi Residences — Apartments for Rent in Hanoi (English Coming Soon)",
  description:
    "English version of Hanoi Residences is launching soon. Contact us via Zalo or phone for verified apartment viewings in Hanoi with zero tenant brokerage fee.",
  robots: {
    index: false,
    follow: true,
  },
  alternates: {
    canonical: "/en",
    languages: {
      "vi-VN": "/",
      "en": "/en",
    },
  },
};

export default function EnglishHomeScaffoldPage() {
  const dict = getDictionary("en");

  return (
    <>
      <Header />
      <div className="min-h-[70vh] bg-[#F7F8F5] py-16" lang="en">
        <div className="container mx-auto px-4 md:px-6">
          <div className="mx-auto max-w-2xl rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-sm md:p-12">
            <span className="inline-flex rounded-full bg-[#2D4A3E]/10 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-[#2D4A3E]">
              English Version Coming Soon
            </span>
            <h1 className="mt-4 font-headline text-3xl font-bold text-[#1E332A] md:text-4xl">
              {dict.tagline}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-stone-600 md:text-base">
              We are preparing a full English experience for expatriates and
              international specialists moving to Hanoi. In the meantime, our
              team can assist you directly in English via Zalo or Hotline with{" "}
              <strong>{dict.zeroBrokerFee}</strong>.
            </p>

            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <a
                href={`https://zalo.me/${ZALO_PHONE_NUMBER}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#2D4A3E] px-6 py-3 text-sm font-bold text-white hover:bg-[#233B31]"
              >
                <ZaloSvgIcon size={18} className="shrink-0" />
                {dict.ctaZalo}
              </a>
              <a
                href={HOTLINE_TEL_HREF}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#CDA533] px-6 py-3 text-sm font-bold text-[#1A2D25] hover:bg-[#B89124]"
              >
                <Phone className="h-4 w-4" />
                {SITE.telephoneDisplay}
              </a>
            </div>

            <div className="mt-6">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2D4A3E] hover:text-[#B89124]"
              >
                <span>{dict.ctaExplore}</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      </div>
      <Footer />
    </>
  );
}
