"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calculator,
  ChevronRight,
  CircleHelp,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import EvnCostCalculator from "@/components/evn-cost-calculator";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { PUBLIC_MAP_ENABLED } from "@/lib/constants";
import { districtPath } from "@/lib/districts";
import { FAQ_ITEMS, FAQ_ITEMS_EN } from "@/lib/faq";
import { localizeDistrictName } from "@/lib/i18n";
import { localizeHref } from "@/lib/i18n-routes";
import { SITE, SITE_PATHS } from "@/lib/site";

type LegalSection = {
  title: string;
  body: string;
};

const SITE_ADDRESS_EN = `${localizeDistrictName(SITE.streetAddress, "en")}, ${localizeDistrictName(SITE.addressLocality, "en")}, ${localizeDistrictName(SITE.addressRegion, "en")}`;
const SITE_FOUNDER_EN = localizeDistrictName(SITE.founderName, "en");

const TERMS_SECTIONS_VI: LegalSection[] = [
  {
    title: "1. Chấp nhận điều khoản",
    body: `Khi truy cập ${SITE.url}, bạn đồng ý với các điều khoản này và với Chính sách bảo mật. Nếu không đồng ý, vui lòng ngừng sử dụng website.`,
  },
  {
    title: "2. Vai trò của Hanoi Residences",
    body: `${SITE.name} là đơn vị môi giới / tư vấn cho thuê căn hộ và căn hộ dịch vụ tại Hà Nội. Một số căn do chúng tôi quản lý, một số căn thuộc chủ nhà hợp tác. Thông tin trên website nhằm hỗ trợ tìm kiếm; điều kiện thuê chính thức được xác nhận khi xem nhà và ký hợp đồng.`,
  },
  {
    title: "3. Thông tin căn hộ",
    body: "Giá, tình trạng còn trống, nội thất, phí dịch vụ và hình ảnh có thể thay đổi theo nguồn. Chúng tôi nỗ lực cập nhật, nhưng không cam kết mọi tin đăng luôn khớp 100% thực tế tại mọi thời điểm. Khách nên xem nhà trực tiếp trước khi đặt cọc.",
  },
  {
    title: "4. Đặt lịch, đặt cọc và hợp đồng",
    body: "Việc đặt lịch xem nhà không tạo nghĩa vụ thuê. Tiền đặt cọc, thời hạn hợp đồng, phí phát sinh và quy định tòa nhà do các bên thỏa thuận bằng văn bản. Không coi tin nhắn mạng xã hội là hợp đồng trừ khi được xác nhận chính thức.",
  },
  {
    title: "5. Tài khoản người dùng",
    body: "Bạn chịu trách nhiệm bảo mật tài khoản đăng nhập. Không đăng nội dung sai sự thật, spam, hoặc sử dụng website cho mục đích trái pháp luật. Chúng tôi có thể tạm khóa tài khoản khi phát hiện lạm dụng.",
  },
  {
    title: "6. Chủ nhà và đối tác",
    body: "Chủ nhà cam kết thông tin đăng ký và căn hộ là chính xác, có quyền cho thuê. Hoa hồng, phạm vi quản lý và thời hạn hợp tác được thỏa thuận riêng sau khi đăng ký trên trang đối tác.",
  },
  {
    title: "7. Sở hữu trí tuệ",
    body: `Tên thương hiệu, giao diện, mô tả do ${SITE.name} tạo và hình ảnh do chúng tôi sản xuất thuộc quyền của đơn vị. Không sao chép hàng loạt tin đăng để đăng lại nơi khác khi chưa được phép.`,
  },
  {
    title: "8. Giới hạn trách nhiệm",
    body: "Website cung cấp thông tin theo hiện trạng. Chúng tôi không chịu trách nhiệm đối với thiệt hại gián tiếp phát sinh từ việc dựa hoàn toàn vào tin đăng mà không xem nhà, hoặc từ tranh chấp giữa khách thuê và chủ nhà ngoài phạm vi dịch vụ đã thỏa thuận.",
  },
  {
    title: "9. Liên hệ",
    body: `${SITE.name} — ${SITE.streetAddress}, ${SITE.addressLocality}, ${SITE.addressRegion}. Điện thoại: ${SITE.telephoneDisplay}. Email: ${SITE.email}. Người đại diện liên hệ: ${SITE.founderName}.`,
  },
];

const TERMS_SECTIONS_EN: LegalSection[] = [
  {
    title: "1. Acceptance of Terms",
    body: `By accessing ${SITE.url}, you agree to these Terms of Service and our Privacy Policy. If you do not agree, please discontinue using the website.`,
  },
  {
    title: "2. Role of Hanoi Residences",
    body: `${SITE.name} is an apartment leasing advisory and brokerage platform in Hanoi. Some properties are directly operated by us, while others belong to partner landlords and building operators. Listing information is provided to help you search; official lease terms are confirmed during your viewing and in the written lease agreement.`,
  },
  {
    title: "3. Listing Information",
    body: "Monthly rent, availability, furnishings, utility rates, and photos may change depending on landlord updates. While we strive to keep listings accurate and verified, we cannot guarantee that every listing reflects real-time conditions at all times. Tenants are advised to inspect apartments in person before placing a deposit.",
  },
  {
    title: "4. Viewings, Deposits & Lease Agreements",
    body: "Scheduling a viewing creates no obligation to rent. Security deposits, minimum lease duration, service fees, and building rules are agreed in writing between the parties. Social media or chat messages do not constitute a binding lease unless formally confirmed.",
  },
  {
    title: "5. User Accounts",
    body: "You are responsible for safeguarding your login credentials. Do not submit false listings, spam, or use the platform for unlawful purposes. We reserve the right to suspend accounts if misuse or abuse is detected.",
  },
  {
    title: "6. Landlords & Partners",
    body: "Landlords warrant that submitted property details are accurate and that they hold the legal right to lease the premises. Brokerage commission, management scope, and partnership duration are agreed separately after partner registration.",
  },
  {
    title: "7. Intellectual Property",
    body: `The brand name, interface design, original listing descriptions, and photography produced by ${SITE.name} belong to us. Bulk scraping or republishing listings elsewhere without prior permission is prohibited.`,
  },
  {
    title: "8. Limitation of Liability",
    body: "This website is provided on an 'as-is' basis. We are not liable for indirect losses arising from relying solely on online listings without an in-person viewing, or for disputes between tenants and landlords outside the agreed scope of our services.",
  },
  {
    title: "9. Contact",
    body: `${SITE.name} — ${SITE_ADDRESS_EN}. Phone: ${SITE.telephoneDisplay}. Email: ${SITE.email}. Contact person: ${SITE_FOUNDER_EN}.`,
  },
];

const PRIVACY_SECTIONS_VI: LegalSection[] = [
  {
    title: "1. Phạm vi áp dụng",
    body: `Chính sách này áp dụng cho website ${SITE.url} và các dịch vụ liên quan của ${SITE.name} khi bạn tìm kiếm căn hộ, tạo tài khoản, lưu yêu thích, đặt lịch xem nhà, hoặc đăng ký hợp tác với tư cách chủ nhà / đối tác.`,
  },
  {
    title: "2. Thông tin chúng tôi thu thập",
    body: "Tùy thao tác, chúng tôi có thể thu thập: họ tên, số điện thoại, email, nội dung tin nhắn, thông tin tài khoản đăng nhập (Firebase Authentication), căn hộ yêu thích, yêu cầu hợp tác, và dữ liệu kỹ thuật như địa chỉ IP, loại trình duyệt, trang đã xem thông qua Google Analytics / Google Tag Manager.",
  },
  {
    title: "3. Mục đích sử dụng",
    body: "Thông tin được dùng để liên hệ tư vấn thuê nhà, sắp xếp xem nhà, xử lý đăng ký đối tác, cải thiện trải nghiệm website, đo lường hiệu quả truyền thông, và tuân thủ nghĩa vụ pháp lý khi có yêu cầu hợp lệ.",
  },
  {
    title: "4. Lưu trữ và bên thứ ba",
    body: "Dữ liệu được lưu trên hạ tầng Firebase (Google). Một số nhà cung cấp hỗ trợ vận hành (phân tích truy cập, hosting) có thể xử lý dữ liệu thay mặt chúng tôi. Chúng tôi không bán danh sách khách hàng cho bên thứ ba để quảng cáo không liên quan.",
  },
  {
    title: "5. Thời gian lưu và quyền của bạn",
    body: "Chúng tôi lưu thông tin trong thời gian cần thiết cho mục đích nêu trên hoặc theo luật áp dụng. Bạn có thể yêu cầu xem, chỉnh sửa hoặc xóa thông tin liên hệ bằng cách gửi email tới địa chỉ bên dưới. Một số dữ liệu giao dịch / hợp đồng có thể được giữ lại để giải quyết tranh chấp.",
  },
  {
    title: "6. Cookie và đo lường",
    body: "Website sử dụng cookie / thẻ đo lường để hiểu cách khách truy cập sử dụng trang. Bạn có thể chặn cookie trong trình duyệt; một số tính năng có thể hoạt động không đầy đủ.",
  },
  {
    title: "7. Liên hệ về quyền riêng tư",
    body: `Đơn vị: ${SITE.name}. Địa chỉ: ${SITE.streetAddress}, ${SITE.addressLocality}, ${SITE.addressRegion}. Email: ${SITE.email}. Điện thoại: ${SITE.telephoneDisplay}. Người liên hệ: ${SITE.founderName}.`,
  },
];

const PRIVACY_SECTIONS_EN: LegalSection[] = [
  {
    title: "1. Scope",
    body: `This Privacy Policy applies to ${SITE.url} and related services provided by ${SITE.name} when you browse apartments, create an account, save favorites, schedule a viewing, or register as a landlord or partner.`,
  },
  {
    title: "2. Information We Collect",
    body: "Depending on how you use the site, we may collect your full name, phone number, email address, message inquiries, account credentials (via Firebase Authentication), saved favorite apartments, partnership inquiries, and technical analytics data such as IP address, browser type, and pages visited via Google Analytics / Google Tag Manager.",
  },
  {
    title: "3. How We Use Information",
    body: "We use your information to provide rental consultation, coordinate apartment viewings, process landlord or partner applications, improve website performance, measure marketing effectiveness, and comply with lawful legal requests.",
  },
  {
    title: "4. Storage & Third Parties",
    body: "Data is stored on Google Firebase infrastructure. Trusted operational providers (analytics, cloud hosting) may process data on our behalf. We never sell customer contact lists to third parties for unrelated advertising.",
  },
  {
    title: "5. Retention & Your Rights",
    body: "We retain personal information only as long as necessary for the purposes above or as required by law. You may request access to, correction of, or deletion of your contact information by emailing us at the address below. Certain lease or transaction records may be retained to resolve disputes.",
  },
  {
    title: "6. Cookies & Analytics",
    body: "Our website uses cookies and measurement tags to understand visitor usage and improve features. You may block cookies in your browser settings, though some functionality may be limited.",
  },
  {
    title: "7. Privacy Contact",
    body: `Organization: ${SITE.name}. Address: ${SITE_ADDRESS_EN}. Email: ${SITE.email}. Phone: ${SITE.telephoneDisplay}. Contact person: ${SITE_FOUNDER_EN}.`,
  },
];

export function FaqPageClient() {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const items = isEn ? FAQ_ITEMS_EN : FAQ_ITEMS;
  const [openValues, setOpenValues] = useState<string[]>([]);

  useEffect(() => {
    document.title = isEn
      ? `Frequently Asked Questions | ${SITE.name}`
      : `Câu hỏi thường gặp | ${SITE.name}`;
  }, [isEn]);

  return (
    <section className="container mx-auto max-w-3xl overflow-x-hidden px-4 py-10 md:py-16">
      <p className="text-sm font-semibold uppercase tracking-widest text-amber-700">
        {isEn ? "Customer Support" : "Hỗ trợ khách hàng"}
      </p>
      <h1 className="mt-2 font-headline text-3xl font-bold tracking-tight text-gray-900 md:text-4xl">
        {isEn ? "Frequently Asked Questions" : "Câu hỏi thường gặp"}
      </h1>
      <p className="mt-4 text-base leading-relaxed text-muted-foreground">
        {isEn ? (
          <>
            Answers to the most common questions from tenants renting apartments
            in Hanoi. Need personal assistance? Contact {SITE_FOUNDER_EN} at{" "}
            {SITE.telephoneDisplay} or via{" "}
            <Link
              href={SITE.sameAs[0]}
              className="font-medium text-primary underline-offset-4 hover:underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              Facebook
            </Link>
            .
          </>
        ) : (
          <>
            Những câu hỏi khách thuê căn hộ tại Hà Nội hỏi nhiều nhất. Cần tư
            vấn thêm, liên hệ {SITE.founderName} qua {SITE.telephoneDisplay}{" "}
            hoặc{" "}
            <Link
              href={SITE.sameAs[0]}
              className="font-medium text-primary underline-offset-4 hover:underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              Facebook
            </Link>
            .
          </>
        )}
      </p>

      <Accordion
        type="multiple"
        value={openValues}
        onValueChange={setOpenValues}
        className="mt-8 w-full"
      >
        {items.map((item, index) => {
          const itemValue = `faq-${index}`;
          const triggerId = `faq-page-trigger-${index}`;
          const panelId = `faq-page-panel-${index}`;
          const isOpen = openValues.includes(itemValue);

          return (
            <AccordionItem key={itemValue} value={itemValue}>
              <AccordionTrigger
                id={triggerId}
                aria-controls={isOpen ? panelId : undefined}
                className="text-left text-base font-semibold"
              >
                {item.question}
              </AccordionTrigger>
              <AccordionContent
                id={panelId}
                aria-labelledby={triggerId}
                className="text-base leading-relaxed text-muted-foreground"
              >
                {item.answer}
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>

      <div className="mt-10 rounded-2xl border border-gray-100 bg-gray-50 p-5 text-sm leading-relaxed text-muted-foreground">
        {isEn ? (
          <>
            Are you a landlord looking to list a unit or delegate management?
            Visit{" "}
            <Link
              href={SITE_PATHS.partnerRegister}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Partner Registration
            </Link>
            . Read how we handle your data in our{" "}
            <Link
              href={localizeHref(SITE_PATHS.privacy, locale)}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Privacy Policy
            </Link>
            .
          </>
        ) : (
          <>
            Chủ nhà muốn đăng tin hoặc ủy thác quản lý? Xem{" "}
            <Link
              href={SITE_PATHS.partnerRegister}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              đăng ký đối tác
            </Link>
            . Chính sách dữ liệu tại{" "}
            <Link
              href={localizeHref(SITE_PATHS.privacy, locale)}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Chính sách bảo mật
            </Link>
            .
          </>
        )}
      </div>
    </section>
  );
}

export function TermsPageClient() {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const sections = isEn ? TERMS_SECTIONS_EN : TERMS_SECTIONS_VI;

  useEffect(() => {
    document.title = isEn
      ? `Terms of Service | ${SITE.name}`
      : `Điều khoản dịch vụ | ${SITE.name}`;
  }, [isEn]);

  return (
    <article className="container mx-auto max-w-3xl overflow-x-hidden px-4 py-10 md:py-16">
      <h1 className="font-headline text-3xl font-bold tracking-tight text-gray-900 md:text-4xl">
        {isEn ? "Terms of Service" : "Điều khoản dịch vụ"}
      </h1>
      <p className="mt-4 text-base leading-relaxed text-muted-foreground">
        {isEn
          ? "Last updated: August 19, 2026."
          : "Cập nhật lần gần nhất: 19/08/2026."}
      </p>
      <div className="mt-8 space-y-8">
        {sections.map((section) => (
          <section key={section.title}>
            <h2 className="text-xl font-semibold text-gray-900">
              {section.title}
            </h2>
            <p className="mt-3 text-base leading-relaxed text-muted-foreground">
              {section.body}
            </p>
          </section>
        ))}
      </div>
      <p className="mt-10 text-sm text-muted-foreground">
        {isEn ? "See also our " : "Xem thêm "}
        <Link
          href={localizeHref(SITE_PATHS.privacy, locale)}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {isEn ? "Privacy Policy" : "Chính sách bảo mật"}
        </Link>
        {isEn ? " and " : " và "}
        <Link
          href={localizeHref(SITE_PATHS.faq, locale)}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {isEn ? "Frequently Asked Questions" : "Câu hỏi thường gặp"}
        </Link>
        .
      </p>
    </article>
  );
}

export function PrivacyPageClient() {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const sections = isEn ? PRIVACY_SECTIONS_EN : PRIVACY_SECTIONS_VI;

  useEffect(() => {
    document.title = isEn
      ? `Privacy Policy | ${SITE.name}`
      : `Chính sách bảo mật | ${SITE.name}`;
  }, [isEn]);

  return (
    <article className="container mx-auto max-w-3xl overflow-x-hidden px-4 py-10 md:py-16">
      <h1 className="font-headline text-3xl font-bold tracking-tight text-gray-900 md:text-4xl">
        {isEn ? "Privacy Policy" : "Chính sách bảo mật"}
      </h1>
      <p className="mt-4 text-base leading-relaxed text-muted-foreground">
        {isEn
          ? `Last updated: August 19, 2026. This policy explains how ${SITE.name} collects and protects personal data on this website.`
          : `Cập nhật lần gần nhất: 19/08/2026. Tài liệu này giải thích cách ${SITE.name} xử lý dữ liệu cá nhân trên website.`}
      </p>
      <div className="mt-8 space-y-8">
        {sections.map((section) => (
          <section key={section.title}>
            <h2 className="text-xl font-semibold text-gray-900">
              {section.title}
            </h2>
            <p className="mt-3 text-base leading-relaxed text-muted-foreground">
              {section.body}
            </p>
          </section>
        ))}
      </div>
      <p className="mt-10 text-sm text-muted-foreground">
        {isEn ? "See also our " : "Xem thêm "}
        <Link
          href={localizeHref(SITE_PATHS.terms, locale)}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {isEn ? "Terms of Service" : "Điều khoản dịch vụ"}
        </Link>
        .
      </p>
    </article>
  );
}

export function CamNangPageClient({
  districts,
}: {
  districts: readonly string[];
}) {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";

  useEffect(() => {
    document.title = isEn
      ? `Hanoi Apartment Rental Guide | ${SITE.name}`
      : `Cẩm nang thuê căn hộ nội đô Hà Nội | ${SITE.name}`;
  }, [isEn]);

  const guideCards = [
    {
      key: "cost-calculator",
      title: isEn
        ? "Calculate Your True Monthly Rent (With Utilities)"
        : "Tính tổng chi phí thuê nhà thật (so sánh EVN)",
      description: isEn
        ? "Estimate your total monthly budget including base rent, electricity, water, building service fees, and internet before signing."
        : "Ước tính chi phí hàng tháng gồm giá thuê gốc, điện, nước, dịch vụ và mạng trước khi chốt căn.",
      href: localizeHref("/cong-cu/tinh-chi-phi-thue-nha", locale),
      cta: isEn ? "Open cost calculator" : "Mở công cụ tính chi phí",
      icon: Calculator,
    },
    {
      key: "faq",
      title: isEn
        ? "Frequently Asked Questions About Renting in Hanoi"
        : "Câu hỏi thường gặp khi thuê nhà Hà Nội",
      description: isEn
        ? "Detailed answers on brokerage fees, security deposits, lease terms, pet policies, and temporary residence registration."
        : "Giải đáp chi tiết về phí môi giới, tiền cọc, thời hạn hợp đồng, thú cưng và thủ tục đăng ký tạm trú.",
      href: localizeHref("/faq", locale),
      cta: isEn ? "Read all answers" : "Xem giải đáp",
      icon: CircleHelp,
    },
    ...(PUBLIC_MAP_ENABLED
      ? [
          {
            key: "map",
            title: isEn
              ? "Interactive Hanoi Apartment Map"
              : "Bản đồ căn hộ theo khu vực",
            description: isEn
              ? "Explore listings visually near your workplace or university and compare rental price levels across districts."
              : "Tìm kiếm trực quan theo vị trí gần nơi làm việc, trường đại học và xem mặt bằng giá từng quận.",
            href: localizeHref("/tim-kiem?view=map", locale),
            cta: isEn ? "Open apartment map" : "Mở bản đồ căn hộ",
            icon: MapPin,
          },
        ]
      : []),
    {
      key: "fire-safety",
      title: isEn
        ? "Essential Fire Safety Checklist for Viewings"
        : "Danh sách kiểm tra PCCC cơ bản khi xem nhà",
      description: isEn
        ? "Check fire extinguishers, clear emergency exits, unobstructed stairwells, and clarify building safety standards with the landlord before signing."
        : "Quan sát bình chữa cháy, lối thoát hiểm, cầu thang bộ thông thoáng và trao đổi rõ với chủ nhà trước khi ký.",
      href: localizeHref("/tim-kiem", locale),
      cta: isEn
        ? "Explore verified apartments"
        : "Khám phá căn hộ đã khảo sát",
      icon: ShieldCheck,
    },
  ];

  return (
    <div className="min-h-screen bg-white py-10 lg:py-14">
      <div className="container mx-auto space-y-12 px-4 md:px-6">
        <div className="max-w-3xl space-y-3">
          <p className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
            {isEn ? "Hanoi Renter's Guide" : "Cẩm nang người thuê Hà Nội"}
          </p>
          <h1 className="font-headline text-3xl font-bold tracking-tight text-[#1E332A] md:text-4xl">
            {isEn
              ? "Practical Guide to Transparent & Safe Renting in Hanoi"
              : "Kinh nghiệm thuê căn hộ nội đô minh bạch & an toàn"}
          </h1>
          <p className="text-sm leading-relaxed text-stone-600 md:text-base">
            {isEn
              ? "Explore our monthly cost estimator, district-by-district rent benchmarks, and practical viewing tips to help you find the right Hanoi apartment on your first visit."
              : "Tổng hợp công cụ dự toán chi phí, mặt bằng giá theo quận và những lưu ý thực tế giúp bạn chọn được không gian sống phù hợp ngay từ lần xem đầu tiên."}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {guideCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.key}
                href={card.href}
                className="group flex flex-col justify-between rounded-2xl border border-stone-200 bg-[#F7F8F5] p-6 transition-all hover:-translate-y-0.5 hover:border-[#CDA533] hover:bg-white hover:shadow-md"
              >
                <div>
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#2D4A3E] text-[#CDA533]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 font-headline text-xl font-bold text-[#1E332A]">
                    {card.title}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-stone-600">
                    {card.description}
                  </p>
                </div>
                <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-[#2D4A3E] group-hover:text-[#B89124]">
                  <span>{card.cta}</span>
                  <ArrowRight className="h-4 w-4" />
                </span>
              </Link>
            );
          })}
        </div>

        <section className="rounded-3xl border border-stone-200 bg-[#FAFBF9] p-6 md:p-8">
          <h2 className="font-headline text-2xl font-bold text-[#1E332A]">
            {isEn
              ? "Explore Rental Markets Across 8 Inner Hanoi Districts"
              : "Khám phá thị trường thuê theo 8 quận nội đô"}
          </h2>
          <p className="mt-1.5 text-sm text-stone-600">
            {isEn
              ? "Browse available apartments and real median monthly rents (shown when 5+ listings are active) in each central district."
              : "Xem danh sách căn hộ đang mở và giá thuê trung vị thực tế (khi đủ mẫu ≥ 5 căn) tại từng quận."}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {districts.map((district) => (
              <Link
                key={district}
                href={districtPath(district, locale)}
                className="flex items-center justify-between rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm font-bold text-[#1E332A] transition-colors hover:border-[#CDA533] hover:text-[#2D4A3E]"
              >
                <span>{localizeDistrictName(district, locale)}</span>
                <ArrowRight className="h-4 w-4 text-[#CDA533]" />
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export function CostCalculatorPageClient() {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";

  useEffect(() => {
    document.title = isEn
      ? `Real Rent Cost Calculator in Hanoi | ${SITE.name}`
      : `Tính tổng chi phí thuê nhà thật tại Hà Nội | ${SITE.name}`;
  }, [isEn]);

  return (
    <div className="min-h-screen bg-[#F7F8F5] py-10 lg:py-14">
      <div className="container mx-auto space-y-8 px-4 md:px-6">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500"
        >
          <Link
            href={localizeHref("/", locale)}
            className="hover:text-[#2D4A3E] hover:underline"
          >
            {isEn ? "Home" : "Trang chủ"}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link
            href={localizeHref("/cam-nang", locale)}
            className="hover:text-[#2D4A3E] hover:underline"
          >
            {isEn ? "Rental Guide" : "Cẩm nang"}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-semibold text-[#1E332A]">
            {isEn ? "Real Rent Cost Calculator" : "Tính tổng chi phí thuê nhà"}
          </span>
        </nav>

        <div className="max-w-3xl space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
            {isEn ? "Transparent Cost Tool" : "Công cụ minh bạch chi phí"}
          </p>
          <h1 className="font-headline text-3xl font-bold tracking-tight text-[#1E332A] md:text-4xl">
            {isEn
              ? "Calculate True Monthly Rent in Hanoi"
              : "Tính tổng chi phí thuê nhà thật tại Hà Nội"}
          </h1>
          <p className="text-sm leading-relaxed text-stone-600 md:text-base">
            {isEn
              ? "Look beyond the headline rent. Enter occupants, electricity usage, water billing (per person or per m³), shared service fees, and internet to estimate your real monthly housing cost."
              : "Đừng chỉ nhìn giá thuê niêm yết. Nhập thêm số người ở, mức dùng điện, đơn giá nước (theo người hoặc theo khối), phí dịch vụ chung và mạng internet để dự trù chính xác tổng chi phí mỗi tháng."}
          </p>
        </div>

        <EvnCostCalculator />
      </div>
    </div>
  );
}
