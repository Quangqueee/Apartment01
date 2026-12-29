"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { HOME_FAQ_ITEMS, HOME_FAQ_ITEMS_EN } from "@/lib/faq";
import { SITE_PATHS } from "@/lib/site";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { localizeHref } from "@/lib/i18n-routes";

export default function HomeFaqSection() {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const items = isEn ? HOME_FAQ_ITEMS_EN : HOME_FAQ_ITEMS;
  const [openValue, setOpenValue] = useState<string>("faq-0");

  return (
    <section
      aria-labelledby="home-faq-heading"
      className="bg-white py-12 lg:py-16"
    >
      <div className="container mx-auto px-4 md:px-6">
        <div className="mx-auto max-w-3xl">
          <div className="mb-8 text-center">
            <p className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
              {isEn ? "Quick answers" : "Giải đáp nhanh"}
            </p>
            <h2
              id="home-faq-heading"
              className="mt-1.5 font-headline text-2xl font-bold tracking-tight text-[#1E332A] md:text-3xl"
            >
              {isEn
                ? "Frequently asked questions about renting in Hanoi"
                : "Câu hỏi thường gặp khi thuê căn hộ tại Hà Nội"}
            </h2>
          </div>

          <Accordion
            type="single"
            collapsible
            value={openValue}
            onValueChange={setOpenValue}
            className="space-y-3"
          >
            {items.map((item, index) => {
              const itemValue = `faq-${index}`;
              const triggerId = `home-faq-trigger-${index}`;
              const panelId = `home-faq-panel-${index}`;
              const isOpen = openValue === itemValue;

              return (
                <AccordionItem
                  key={itemValue}
                  value={itemValue}
                  className="rounded-2xl border border-stone-200 bg-[#FAFBF9] px-5 transition-colors data-[state=open]:border-[#CDA533]/70 data-[state=open]:bg-white"
                >
                  <AccordionTrigger
                    id={triggerId}
                    aria-controls={isOpen ? panelId : undefined}
                    className="py-4 text-left text-sm font-bold text-[#1E332A] hover:no-underline sm:text-base"
                  >
                    {item.question}
                  </AccordionTrigger>
                  <AccordionContent
                    id={panelId}
                    aria-labelledby={triggerId}
                    className="pb-4 text-sm leading-relaxed text-stone-600"
                  >
                    {item.answer}
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>

          <div className="mt-8 text-center">
            <Link
              href={localizeHref(SITE_PATHS.faq, locale)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2D4A3E] transition-colors hover:text-[#B89124]"
            >
              <span>
                {isEn ? "View more FAQs" : "Xem thêm các câu hỏi khác"}
              </span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
