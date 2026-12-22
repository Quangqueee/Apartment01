"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Phone, MessageCircle } from "lucide-react";
import Link from "next/link";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { ZaloSvgIcon } from "@/components/icons/zalo-icon";

type ContactCardProps = {
  phoneNumber: string;
};

export default function ContactCard({ phoneNumber }: ContactCardProps) {
  const cleanPhoneNumber = phoneNumber.replace(/\D/g, "");
  const phoneLink = `tel:${phoneNumber}`;
  const zaloLink = `https://zalo.me/${cleanPhoneNumber}`;
  const whatsappLink = `https://wa.me/${cleanPhoneNumber}`;

  return (
    <Card className="bg-muted/50 border-dashed">
      <CardContent className="p-4">
        <div className="flex items-center gap-4 mb-4">
          <Avatar className="h-14 w-14 border-2 border-primary">
            <AvatarImage src="/placeholder-avatar.jpg" alt="Quang Apartment" />
            <AvatarFallback>QA</AvatarFallback>
          </Avatar>
          <div>
            <p className="font-bold">Quang Apartment</p>
            <p className="text-sm text-muted-foreground">Hỗ trợ siêu tốc 24/7</p>
          </div>
        </div>

        {/* Mobile view: Icon buttons */}
        <div className="flex justify-around sm:hidden">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  asChild
                  size="icon"
                  variant="outline"
                  className="rounded-full h-14 w-14 bg-background"
                >
                  <Link href={phoneLink}>
                    <Phone className="h-7 w-7" />
                    <span className="sr-only">Call Now</span>
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Call Now</p>
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  asChild
                  size="icon"
                  className="rounded-full h-14 w-14 bg-[#0068FF] hover:bg-[#0052CC] text-white"
                >
                  <Link href={zaloLink} target="_blank">
                    <ZaloSvgIcon size={28} />
                    <span className="sr-only">Zalo</span>
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Chat Zalo</p>
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  asChild
                  size="icon"
                  className="rounded-full h-14 w-14 bg-[#25D366] hover:bg-[#1DA851] text-white"
                >
                  <Link href={whatsappLink} target="_blank">
                    <MessageCircle className="h-7 w-7" />
                    <span className="sr-only">WhatsApp</span>
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Chat WhatsApp</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>

        {/* Desktop view: Full buttons */}
        <div className="hidden sm:grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Button asChild variant="outline" className="bg-background">
            <Link href={phoneLink}>
              <Phone className="mr-2" /> Call Now
            </Link>
          </Button>
          <Button
            asChild
            className="bg-[#0068FF] hover:bg-[#0052CC] text-white"
          >
            <Link href={zaloLink} target="_blank">
              <ZaloSvgIcon size={20} className="mr-2 shrink-0" /> Zalo
            </Link>
          </Button>
          <Button
            asChild
            className="bg-[#25D366] hover:bg-[#1DA851] text-white"
          >
            <Link href={whatsappLink} target="_blank">
              <MessageCircle className="mr-2" /> WhatsApp
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
