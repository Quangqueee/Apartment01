"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { HOME_FAQ_ITEMS } from "@/lib/faq";
import { SITE_PATHS } from "@/lib/site";

export default function HomeFaqSection() {
  return (
    <section
      aria-labelledby="home-faq-heading"
      className="bg-white py-12 lg:py-16"
    >
      <div className="container mx-auto px-4 md:px-6">
        <div className="mx-auto max-w-3xl">
          <div className="mb-8 text-center">
            <p className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
              Giải đáp nhanh
            </p>
            <h2
              id="home-faq-heading"
              className="mt-1.5 font-headline text-2xl font-bold tracking-tight text-[#1E332A] md:text-3xl"
            >
              Câu hỏi thường gặp khi thuê căn hộ tại Hà Nội
            </h2>
          </div>

          <Accordion
            type="single"
            collapsible
            defaultValue="faq-0"
            className="space-y-3"
          >
            {HOME_FAQ_ITEMS.map((item, index) => (
              <AccordionItem
                key={item.question}
                value={`faq-${index}`}
                className="rounded-2xl border border-stone-200 bg-[#FAFBF9] px-5 transition-colors data-[state=open]:border-[#CDA533]/70 data-[state=open]:bg-white"
              >
                <AccordionTrigger className="py-4 text-left text-sm font-bold text-[#1E332A] hover:no-underline sm:text-base">
                  {item.question}
                </AccordionTrigger>
                <AccordionContent className="pb-4 text-sm leading-relaxed text-stone-600">
                  {item.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>

          <div className="mt-8 text-center">
            <Link
              href={SITE_PATHS.faq}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2D4A3E] transition-colors hover:text-[#B89124]"
            >
              <span>Xem thêm các câu hỏi khác</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
