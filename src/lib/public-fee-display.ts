import {
  formatVndAmount,
  type Currency,
  type Locale,
} from "./i18n";
import type {
  ApartmentPricingBreakdown,
  FeeFieldKey,
  ServiceFeeBreakdownItem,
} from "./types";

export interface PublicFeeMeta {
  amount: number | null;
  unit: string;
  display: string;
}

export interface PublicServiceFeeItem {
  label: string;
  amount: number | null;
  unit: string;
  display: string;
  ambiguous?: boolean;
  sameUnitAsPrimary?: boolean;
}

export interface PublicPricingBreakdown {
  electricity?: PublicFeeMeta;
  water?: PublicFeeMeta;
  wifi?: PublicFeeMeta;
  serviceFee?: PublicFeeMeta & {
    breakdown: PublicServiceFeeItem[];
    otherUnitCount: number;
  };
}

export interface ApartmentFeeInput {
  electricityFee?: string | null;
  waterFee?: string | null;
  internetFee?: string | null;
  serviceFees?: string | null;
  deposit?: string | null;
  minimumLease?: string | null;
  pricingBreakdown?: ApartmentPricingBreakdown | PublicPricingBreakdown | null;
}

export interface PublicFeeCoreRow {
  key: FeeFieldKey;
  label: string;
  value: string;
  hasValue: boolean;
}

export interface PublicFeeSummary {
  coreRows: PublicFeeCoreRow[];
  extraItems: Array<{ label: string; display: string; isParking: boolean }>;
  parkingHighlight: string;
  otherExtraItems: Array<{ label: string; display: string }>;
  hasAnyFee: boolean;
  hasAnyExtra: boolean;
}

function sanitizeMeta(
  meta:
    | { amount?: unknown; unit?: unknown; display?: unknown }
    | null
    | undefined,
): PublicFeeMeta | undefined {
  if (!meta || typeof meta !== "object") return undefined;
  const display = typeof meta.display === "string" ? meta.display.trim() : "";
  const unit = typeof meta.unit === "string" ? meta.unit.trim() : "";
  const amount =
    typeof meta.amount === "number" && Number.isFinite(meta.amount)
      ? meta.amount
      : null;
  if (!display && amount === null) return undefined;
  return { amount, unit, display };
}

/**
 * Whitelist strict public display fields for service fees.
 * Strips rawText, source, origin, needsReview, and reviewReasons so internal/raw snippets never leak.
 */
export function sanitizePublicPricingBreakdown(
  raw: ApartmentPricingBreakdown | PublicPricingBreakdown | null | undefined,
): PublicPricingBreakdown | null {
  if (!raw || typeof raw !== "object") return null;

  const electricity = sanitizeMeta(raw.electricity);
  const water = sanitizeMeta(raw.water);
  const wifi = sanitizeMeta(raw.wifi);

  let serviceFee: PublicPricingBreakdown["serviceFee"];
  const rawService = raw.serviceFee;
  if (rawService && typeof rawService === "object") {
    const base = sanitizeMeta(rawService);
    const rawItems = Array.isArray(rawService.breakdown)
      ? rawService.breakdown
      : [];
    const breakdown: PublicServiceFeeItem[] = rawItems
      .filter((item): item is ServiceFeeBreakdownItem | PublicServiceFeeItem =>
        Boolean(item && typeof item === "object"),
      )
      .map((item) => {
        const clean: PublicServiceFeeItem = {
          label: typeof item.label === "string" ? item.label.trim() : "",
          amount:
            typeof item.amount === "number" && Number.isFinite(item.amount)
              ? item.amount
              : null,
          unit: typeof item.unit === "string" ? item.unit.trim() : "",
          display: typeof item.display === "string" ? item.display.trim() : "",
        };
        if (item.ambiguous) clean.ambiguous = true;
        if (item.sameUnitAsPrimary) clean.sameUnitAsPrimary = true;
        return clean;
      })
      .filter((item) => Boolean(item.label || item.display));

    if (base || breakdown.length > 0) {
      serviceFee = {
        amount: base?.amount ?? null,
        unit: base?.unit ?? "",
        display: base?.display ?? "",
        breakdown,
        otherUnitCount:
          typeof rawService.otherUnitCount === "number" &&
          Number.isFinite(rawService.otherUnitCount)
            ? rawService.otherUnitCount
            : 0,
      };
    }
  }

  if (!electricity && !water && !wifi && !serviceFee) return null;
  return {
    ...(electricity ? { electricity } : {}),
    ...(water ? { water } : {}),
    ...(wifi ? { wifi } : {}),
    ...(serviceFee ? { serviceFee } : {}),
  };
}

const PARKING_RE =
  /(?:gửi\s*xe|để\s*xe|chỗ\s*xe|bãi\s*xe|xe\s*máy|ô\s*tô|oto|xe\s*điện|xe\s*đạp|parking|motorbike|scooter|car)/i;

const UNIT_EN_MAP: Array<[RegExp, string]> = [
  [/\/người\b/gi, "/person"],
  [/\/phòng\b/gi, "/room"],
  [/\/căn\b/gi, "/unit"],
  [/\/tháng\b/gi, "/mo"],
  [/\/xe\s*máy\b/gi, "/motorbike"],
  [/\/ô\s*tô\b/gi, "/car"],
  [/\/xe\b/gi, "/vehicle"],
  [/\/thẻ\b/gi, "/card"],
  [/\/lần\b/gi, "/time"],
  [/\/con\b/gi, "/pet"],
  [/\/số\b/gi, "/kWh"],
  [/\/khối\b/gi, "/m³"],
];

const LABEL_EN_MAP: Array<[RegExp, string]> = [
  [/gửi\s*xe\s*máy|để\s*xe\s*máy|xe\s*máy/gi, "Motorbike parking"],
  [/gửi\s*xe\s*ô\s*tô|gửi\s*ô\s*tô|để\s*ô\s*tô|ô\s*tô|(?<![a-zA-Z])oto(?![a-zA-Z])/gi, "Car parking"],
  [/xe\s*điện/gi, "E-bike / EV"],
  [/xe\s*đạp/gi, "Bicycle"],
  [/dọn\s*phòng|vệ\s*sinh\s*phòng/gi, "Housekeeping"],
  [/vệ\s*sinh/gi, "Cleaning"],
  [/tiền\s*rác|rác\s*thải|rác/gi, "Trash collection"],
  [/thang\s*máy/gi, "Elevator"],
  [/máy\s*giặt/gi, "Laundry"],
  [/bảo\s*vệ/gi, "Security"],
  [/thẻ\s*từ/gi, "Access card"],
  [/thú\s*cưng/gi, "Pet fee"],
  [/quản\s*lý/gi, "Management"],
  [/dịch\s*vụ\s*chung|phí\s*dịch\s*vụ|dịch\s*vụ/gi, "Service fee"],
  [/nước\s*uống/gi, "Drinking water"],
];

export function translateFeeUnit(unit: string, locale: Locale): string {
  if (!unit || locale !== "en") return unit;
  let out = unit;
  for (const [re, replacement] of UNIT_EN_MAP) {
    out = out.replace(re, replacement);
  }
  return out;
}

export function translateFeeLabel(label: string, locale: Locale): string {
  const clean = label.trim();
  if (!clean || locale !== "en") return clean;
  let out = clean;
  for (const [re, replacement] of LABEL_EN_MAP) {
    out = out.replace(re, replacement);
  }
  return out;
}

function translateFeePhrasesToEn(text: string): string {
  let out = text
    .replace(/giá\s*dân|theo\s*giá\s*nhà\s*nước|giá\s*nhà\s*nước|giá\s*evn/gi, "EVN / Gov. rate")
    .replace(/miễn\s*phí\s*\(\s*0\s*(?:đ|vnd|vnđ)\s*\)|free\s*\(\s*0\s*(?:đ|vnd|vnđ)\s*\)/gi, "Free")
    .replace(/đã\s*bao\s*gồm\s+trong\s+giá\s+thuê|bao\s*gồm\s+trong\s+giá\s+thuê/gi, "Included in rent")
    .replace(/trong\s+giá\s+thuê/gi, "in rent")
    .replace(/miễn\s*phí|free/gi, "Free")
    .replace(/đã\s*bao\s*gồm|bao\s*gồm/gi, "Included")
    .replace(/theo\s*to[àa]\s*nhà|theo\s*bql/gi, "Per building rate")
    .replace(/theo\s*công\s*tơ|theo\s*đồng\s*hồ/gi, "By meter")
    .replace(/tự\s*lắp\s*đặt|tự\s*kéo|tự\s*túc/gi, "Self-installed")
    .replace(/thỏa\s*thuận|thoả\s*thuận/gi, "Negotiable")
    .replace(/liên\s*hệ/gi, "Contact")
    .replace(/chưa\s*cập\s*nhật/gi, "Not updated")
    .replace(/theo\s*thực\s*tế/gi, "Actual usage")
    .replace(/không\s*thu|(?<![\d.,])0\s*(?:đ|vnd|vnđ)\b/gi, "Free");
  out = translateFeeUnit(out, "en");
  return out;
}

function convertInlineVndToUsd(text: string, locale: Locale): string {
  // Match tokens like "4.000đ", "150,000 VND", "150k", "1.5tr", "2 triệu"
  return text.replace(
    /(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(đ|vnd|vnđ|d(?=\/|\s|$)|k\b|tr\b|triệu\b)/gi,
    (match, numRaw: string, unitRaw: string) => {
      const unitLower = unitRaw.toLowerCase();
      let vnd = 0;
      if (unitLower === "k") {
        vnd = Number(numRaw.replace(",", ".")) * 1000;
      } else if (unitLower === "tr" || unitLower === "triệu") {
        vnd = Number(numRaw.replace(",", ".")) * 1_000_000;
      } else {
        const cleaned = numRaw.replace(/[.,](?=\d{3}(?:\D|$))/g, "").replace(",", ".");
        vnd = Number(cleaned);
      }
      if (!Number.isFinite(vnd) || vnd <= 0) return match;
      return formatVndAmount(vnd, "USD", locale);
    },
  );
}

export function formatFeeDisplay(
  rawDisplay: string,
  meta: { amount?: number | null; unit?: string } | undefined,
  locale: Locale,
  currency: Currency,
): string {
  const base = rawDisplay.trim();
  if (!base && (!meta || meta.amount === null || meta.amount === undefined)) {
    return locale === "en" ? "Not updated" : "Chưa cập nhật";
  }

  if (
    currency === "USD" &&
    meta?.amount !== null &&
    meta?.amount !== undefined &&
    meta.amount > 0
  ) {
    const unit = translateFeeUnit(meta.unit || "", locale);
    return `${formatVndAmount(meta.amount, "USD", locale)}${unit}`;
  }

  let out = base;
  if (currency === "USD") {
    out = convertInlineVndToUsd(out, locale);
  }
  if (locale === "en") {
    out = translateFeePhrasesToEn(out);
    out = translateFeeLabel(out, "en");
  }
  return out;
}

export function formatLeaseTermText(
  value: string | null | undefined,
  locale: Locale,
  fallback: string,
): string {
  const clean = (value || "").trim();
  if (!clean) return fallback;
  if (locale !== "en") return clean;
  return clean
    .replace(/(\d+)\s*năm/gi, (_, n: string) => (Number(n) === 1 ? "1 year" : `${n} years`))
    .replace(/(\d+)\s*tháng/gi, (_, n: string) => (Number(n) === 1 ? "1 month" : `${n} months`))
    .replace(/tiền\s*nhà/gi, "rent")
    .replace(/tiền\s*thuê/gi, "rent")
    .replace(/thỏa\s*thuận|thoả\s*thuận/gi, "Negotiable")
    .replace(/đặt\s*cọc/gi, "Deposit")
    .replace(/linh\s*hoạt/gi, "Flexible")
    .replace(/miễn\s*phí\s*\(\s*0\s*(?:đ|vnd|vnđ)\s*\)|free\s*\(\s*0\s*(?:đ|vnd|vnđ)\s*\)/gi, "Free")
    .replace(/miễn\s*phí/gi, "Free");
}

function getCoreLabel(key: FeeFieldKey, locale: Locale): string {
  if (locale === "en") {
    switch (key) {
      case "electricity":
        return "Electricity";
      case "water":
        return "Water";
      case "wifi":
        return "Internet / Wifi";
      case "serviceFee":
        return "Service fee";
    }
  }
  switch (key) {
    case "electricity":
      return "Điện";
    case "water":
      return "Nước";
    case "wifi":
      return "Internet / Wifi";
    case "serviceFee":
      return "Phí dịch vụ";
  }
}

export function buildPublicFeeSummary(
  apt: ApartmentFeeInput,
  locale: Locale = "vi",
  currency: Currency = "VND",
): PublicFeeSummary {
  const safeBreakdown = sanitizePublicPricingBreakdown(apt.pricingBreakdown);
  const serviceLines = (apt.serviceFees || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const electricityRaw =
    safeBreakdown?.electricity?.display || (apt.electricityFee || "").trim();
  const waterRaw =
    safeBreakdown?.water?.display || (apt.waterFee || "").trim();
  const wifiRaw =
    safeBreakdown?.wifi?.display || (apt.internetFee || "").trim();
  const servicePrimaryRaw =
    safeBreakdown?.serviceFee?.display || serviceLines[0] || "";

  const coreRows: PublicFeeCoreRow[] = [
    {
      key: "electricity",
      label: getCoreLabel("electricity", locale),
      value: formatFeeDisplay(
        electricityRaw,
        safeBreakdown?.electricity,
        locale,
        currency,
      ),
      hasValue: Boolean(electricityRaw),
    },
    {
      key: "water",
      label: getCoreLabel("water", locale),
      value: formatFeeDisplay(waterRaw, safeBreakdown?.water, locale, currency),
      hasValue: Boolean(waterRaw),
    },
    {
      key: "wifi",
      label: getCoreLabel("wifi", locale),
      value: formatFeeDisplay(wifiRaw, safeBreakdown?.wifi, locale, currency),
      hasValue: Boolean(wifiRaw),
    },
    {
      key: "serviceFee",
      label: getCoreLabel("serviceFee", locale),
      value: formatFeeDisplay(
        servicePrimaryRaw,
        safeBreakdown?.serviceFee,
        locale,
        currency,
      ),
      hasValue: Boolean(servicePrimaryRaw),
    },
  ];

  const extraItems: Array<{ label: string; display: string; isParking: boolean }> = [];
  const breakdownItems = safeBreakdown?.serviceFee?.breakdown || [];

  if (breakdownItems.length > 0) {
    for (const item of breakdownItems) {
      const label = translateFeeLabel(item.label || "", locale);
      const display = formatFeeDisplay(
        item.display,
        { amount: item.amount, unit: item.unit },
        locale,
        currency,
      );
      const isParking = PARKING_RE.test(`${item.label} ${item.display}`);
      extraItems.push({ label, display, isParking });
    }
  } else if (serviceLines.length > 1) {
    for (const line of serviceLines.slice(1)) {
      const colonIdx = line.indexOf(":");
      const rawLabel = colonIdx > 0 ? line.slice(0, colonIdx).trim() : "";
      const rawVal = colonIdx > 0 ? line.slice(colonIdx + 1).trim() : line;
      const isParking = PARKING_RE.test(line);
      extraItems.push({
        label: rawLabel ? translateFeeLabel(rawLabel, locale) : "",
        display: formatFeeDisplay(rawVal, undefined, locale, currency),
        isParking,
      });
    }
  }

  // Also check primary line of serviceFees when it explicitly mentions parking and no extra parking item exists
  const hasExtraParking = extraItems.some((item) => item.isParking);
  const parkingLines: string[] = [];
  if (hasExtraParking) {
    for (const item of extraItems) {
      if (item.isParking) {
        parkingLines.push(item.label ? `${item.label}: ${item.display}` : item.display);
      }
    }
  } else if (servicePrimaryRaw && PARKING_RE.test(servicePrimaryRaw)) {
    parkingLines.push(
      formatFeeDisplay(servicePrimaryRaw, safeBreakdown?.serviceFee, locale, currency),
    );
  }

  const otherExtraItems = extraItems
    .filter((item) => !item.isParking)
    .map(({ label, display }) => ({ label, display }));

  return {
    coreRows,
    extraItems,
    parkingHighlight: parkingLines.join(" · "),
    otherExtraItems,
    hasAnyFee: coreRows.some((r) => r.hasValue) || extraItems.length > 0,
    hasAnyExtra: extraItems.length > 0,
  };
}
