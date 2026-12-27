"use client";
import { LandlordContact } from "@/components/landlord-contact";
import { MultiPhoneInput } from "@/components/multi-phone-input";
import {
  DuplicateConfirmDialog,
  checkApartmentDuplicates,
} from "@/components/duplicate-warning-panel";
import type { DuplicateMatchItem } from "@/lib/apartment-duplicate";
import {
  getInventorySheetDisplayLabel,
  getSafeInventorySheetUrl,
  normalizeInventorySheetUrl,
} from "@/lib/inventory-sheet";
import {
  normalizePhoneListString,
  validatePhoneListString,
} from "@/lib/phone-list";
import React from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type FieldErrors } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ADMIN_PATH,
  APARTMENT_CATEGORIES,
  DEFAULT_APARTMENT_CATEGORY,
  HANOI_DISTRICTS,
  MAX_APARTMENT_IMAGES,
  ROOM_TYPES,
  normalizeApartmentCategory,
} from "@/lib/constants";
import { Apartment, ApartmentGeo, ApartmentPricingBreakdown, ApartmentStatus, FeatureTag, FeeFieldKey, PricingSource } from "@/lib/types";
import { parseGoogleMapsCoords } from "@/lib/parse-google-maps-coords";
import { ApartmentFeePanel, type FeeValuesState } from "@/components/apartment-fee-panel";
import {
  extractFeesFromSeoContent,
  isCondoCategory,
  mergeExtractedFeesIntoForm,
  normalizeApartmentFeesForSave,
  type FeeFormDiffItem,
} from "@/lib/seo-fee-extractor";
import {
  generateSummaryAction,
  revalidateApartmentCacheAction,
} from "@/app/actions";
import type { SeoLanguageMode } from "@/ai/flows/generate-listing-summary";
import {
  saveAdminApartmentClient,
  saveLandlordApartmentClient,
  notifyPartnerStatusChangeClient,
  type PartnerSyncCreateResult,
} from "@/lib/apartments-write-client";
import {
  getDraftPrefillLeaseAndAvailability,
  type DraftApartmentData,
} from "@/lib/draft-inbox";
import { todayVietnamIso } from "@/lib/apartment-availability";
import { notifyAdmins } from "@/lib/notifications";
import { useAuth as useAppAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import {
  useState,
  useRef,
  DragEvent,
  useCallback,
  useMemo,
  useEffect,
} from "react";

import {
  Loader2,
  Trash2,
  Upload,
  Dog,
  Waves,
  Sparkles,
  Wand2,
  Building2,
  ReceiptText,
  Image as ImageIcon,
  ShieldCheck,
  CheckCircle2,
  GripVertical,
  ArrowRight,
  MapPin,
  ExternalLink,
  FileSpreadsheet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";

import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";
import { hasHyphenSourceCode } from "@/lib/source-code";
import {
  DEFAULT_DEPOSIT,
  DEFAULT_MINIMUM_LEASE,
  LEASE_TERM_FIELDS,
  extractApartmentSpecs,
  extractLeaseTerms,
  fillMissingLeaseTerms,
} from "@/lib/lease-terms-extractor";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { auth, storage } from "@/firebase";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";

const MAX_IMAGE_WIDTH = 1920;
const IMAGE_QUALITY = 0.82;
const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
];
const UPLOAD_RETRY_COUNT = 3;

const formSchema = z
  .object({
    formMode: z.enum(["admin", "landlord"]),
    title: z.string().min(5, "Địa chỉ hiển thị phải có ít nhất 5 ký tự."),
    category: z
      .enum(["serviced_apartment", "condo", "whole_house", "office"])
      .default(DEFAULT_APARTMENT_CATEGORY),
    roomType: z.enum([
      "studio",
      "1n1k",
      "2n1k",
      "3n1k",
      "4n1k",
      "duplex",
      "penthouse",
      "other",
    ]),
    district: z.string().min(1, "Vui lòng chọn Quận."),
    area: z.coerce.number().min(1, "Diện tích phải lớn hơn 0."),
    price: z.coerce.number().min(0, "Giá thuê không được âm."),
    commission: z.string().optional(),
    details: z
      .string()
      .min(20, "Thông tin chi tiết phải có ít nhất 20 ký tự."),

    listingSummary: z.string().optional(),
    seoTitle: z.string().optional(),
    seoDescription: z.string().optional(),
    highlights: z.string().optional(),
    listingSummaryEn: z.string().optional(),
    seoTitleEn: z.string().optional(),
    seoDescriptionEn: z.string().optional(),
    highlightsEn: z.string().optional(),

    imageUrls: z
      .array(z.string())
      .min(
        1,
        "Ảnh đầu tiên được chọn làm ảnh bìa, và các ảnh hiển thị theo thứ tự sắp xếp.",
      )
      .max(
        MAX_APARTMENT_IMAGES,
        `Chỉ được tải lên tối đa ${MAX_APARTMENT_IMAGES} ảnh.`,
      ),
    sourceCode: z.string().optional(),
    address: z.string().optional(),
    landlordPhoneNumber: z.string().optional(),
    inventorySheetUrl: z.string().optional(),
    status: z.enum(["available", "rented"]).optional(),
    tags: z.array(z.enum(["pet_friendly", "lake_view"])).optional(),
    serviceFees: z.string().max(1000).optional(),
    electricityFee: z.string().max(100).optional(),
    waterFee: z.string().max(100).optional(),
    internetFee: z.string().max(100).optional(),
    deposit: z.string().max(100).optional(),
    minimumLease: z.string().max(100).optional(),
    availabilityCheckedAt: z.string().optional(),
    expectedAvailableDate: z.string().optional(),
    contactPhone: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.formMode === "admin") {
      if (!data.sourceCode || !data.sourceCode.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["sourceCode"],
          message: "Vui lòng nhập Mã nguồn nội bộ (ID).",
        });
      }
      if (!data.address || !data.address.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["address"],
          message: "Vui lòng nhập địa chỉ chính xác.",
        });
      }
      const displayPhoneCheck = validatePhoneListString(
        data.landlordPhoneNumber,
        { allowEmpty: false },
      );
      if (!displayPhoneCheck.valid) {
        ctx.addIssue({
          code: "custom",
          path: ["landlordPhoneNumber"],
          message:
            displayPhoneCheck.error || "Vui lòng nhập số liên hệ hiển thị hợp lệ.",
        });
      }
      const sheetCheck = normalizeInventorySheetUrl(data.inventorySheetUrl);
      if (!sheetCheck.ok) {
        ctx.addIssue({
          code: "custom",
          path: ["inventorySheetUrl"],
          message: sheetCheck.error,
        });
      }
      if (!data.status) {
        ctx.addIssue({
          code: "custom",
          path: ["status"],
          message: "Vui lòng chọn trạng thái phòng.",
        });
      }
    } else {
      const contactPhoneCheck = validatePhoneListString(data.contactPhone, {
        allowEmpty: false,
      });
      if (!contactPhoneCheck.valid) {
        ctx.addIssue({
          code: "custom",
          path: ["contactPhone"],
          message: contactPhoneCheck.error || "Số điện thoại không hợp lệ.",
        });
      }
    }
  });

const AI_PROMPT_PRESETS = [
  {
    label: "Khách nước ngoài / Expat",
    text: "Nhấn mạnh không gian yên tĩnh, nội thất hiện đại chuẩn Expat, tiện ích quanh khu vực và hợp đồng rõ ràng.",
  },
  {
    label: "Văn phòng / Cặp đôi trẻ",
    text: "Nhấn mạnh di chuyển thuận tiện, đầy đủ tiện nghi, chi phí minh bạch và sẵn sàng vào ở ngay.",
  },
  {
    label: "Cao cấp / View đẹp",
    text: "Văn phong sang trọng, làm nổi bật ánh sáng tự nhiên, tầm nhìn đẹp, thiết kế tinh tế và an ninh 24/7.",
  },
  {
    label: "Ngắn gọn / Dễ chốt",
    text: "Viết súc tích, gạch đầu dòng rõ ràng các điểm mạnh và chi phí thực tế để khách nhanh chóng đặt lịch xem.",
  },
];

type FormSchema = z.infer<typeof formSchema>;

type SortableImageProps = {
  id: string;
  src: string;
  index: number;
  removeImage: (id: string) => void;
};

const SortableImage = React.memo(function SortableImage({
  id,
  src,
  index,
  removeImage,
}: SortableImageProps) {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    willChange: transform ? "transform" : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className="group relative aspect-video touch-none overflow-hidden rounded-lg border border-gray-200 bg-gray-100 cursor-grab active:cursor-grabbing"
    >
      <img
        src={src}
        alt={`Preview ${index + 1}`}
        className="h-full w-full object-cover pointer-events-none [-webkit-touch-callout:none]"
        draggable={false}
      />
      <div className="pointer-events-none absolute left-1.5 top-1.5 flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
        <GripVertical className="h-3 w-3 opacity-80" />
        {index === 0 ? "Ảnh bìa" : `#${index + 1}`}
      </div>
      <Button
        type="button"
        variant="destructive"
        size="icon"
        className="absolute right-1.5 top-1.5 z-10 h-6 w-6 rounded-md bg-black/65 p-0 text-white hover:bg-red-600"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          removeImage(id);
        }}
        title="Xóa ảnh"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
});

type ApartmentFormProps = {
  apartment?: Apartment;
  mode?: "admin" | "landlord";
  initialDraft?: Partial<DraftApartmentData> | null;
  showPublishAndNext?: boolean;
  onAdminCreated?: (result: {
    id: string;
    publicNumber?: number;
    partnerSync?: PartnerSyncCreateResult | null;
    imageUrls: string[];
    openNext?: boolean;
  }) => Promise<string | void> | string | void;
  onCancel?: () => Promise<void> | void;
  cancelLabel?: string;
  onDismissAndNext?: () => Promise<void> | void;
  cancelBusy?: boolean;
  redirectAfterCreate?: string;
};

type PreviewItem = {
  id: string;
  src: string;
  blob?: Blob;
};

const flattenImageSources = (value: unknown): string[] => {
  const flatImageSources: string[] = [];
  const visitValue = (currentValue: unknown) => {
    if (Array.isArray(currentValue)) {
      currentValue.forEach(visitValue);
      return;
    }
    if (typeof currentValue !== "string") return;
    const normalizedValue = currentValue.trim();
    if (normalizedValue.length > 0) flatImageSources.push(normalizedValue);
  };
  visitValue(value);
  return flatImageSources;
};

const normalizeHighlights = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
};

const getFirstFormErrorMessage = (errors: FieldErrors<FormSchema>): string => {
  const visit = (value: unknown): string | null => {
    if (!value || typeof value !== "object") return null;
    const record = value as { message?: unknown };
    if (typeof record.message === "string" && record.message.length > 0) {
      return record.message;
    }
    for (const [key, nested] of Object.entries(record)) {
      if (key === "ref" || key === "type" || key === "types") continue;
      const found = visit(nested);
      if (found) return found;
    }
    return null;
  };
  return (
    visit(errors) ||
    "Vui lòng kiểm tra các trường còn thiếu hoặc chưa hợp lệ."
  );
};

const isAcceptedImageFile = (file: File) =>
  !file.type || ACCEPTED_IMAGE_TYPES.includes(file.type);

const uploadBlobWithRetry = async (blob: Blob, path: string): Promise<string> => {
  let lastError: unknown;
  for (let attempt = 0; attempt < UPLOAD_RETRY_COUNT; attempt++) {
    try {
      const storageRef = ref(storage, path);
      await uploadBytes(storageRef, blob, {
        contentType: blob.type || "image/jpeg",
        cacheControl: "public, max-age=31536000, immutable",
      });
      return await getDownloadURL(storageRef);
    } catch (error) {
      lastError = error;
      if (attempt < UPLOAD_RETRY_COUNT - 1) {
        await new Promise((resolve) =>
          setTimeout(resolve, 400 * (attempt + 1)),
        );
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Không thể tải ảnh lên máy chủ.");
};

const compressImage = (file: File): Promise<{ src: string; blob: Blob }> => {
  return new Promise((resolve, reject) => {
    const fail = (reason: unknown) => {
      reject(
        reason instanceof Error
          ? reason
          : new Error(`Không xử lý được ảnh: ${file.name}`),
      );
    };

    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = document.createElement("img");
      img.src = event.target?.result as string;
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            fail(new Error("Trình duyệt không hỗ trợ xử lý ảnh."));
            return;
          }

          let { width, height } = img;
          if (width > MAX_IMAGE_WIDTH) {
            height = (height * MAX_IMAGE_WIDTH) / width;
            width = MAX_IMAGE_WIDTH;
          }
          canvas.width = width;
          canvas.height = height;
          ctx.drawImage(img, 0, 0, width, height);

          canvas.toBlob(
            (blob) => {
              if (!blob) {
                fail(new Error(`Lỗi xử lý ảnh trên canvas: ${file.name}`));
                return;
              }
              const objectUrl = URL.createObjectURL(blob);
              resolve({ src: objectUrl, blob });
            },
            "image/jpeg",
            IMAGE_QUALITY,
          );
        } catch (error) {
          fail(error);
        }
      };
      img.onerror = () =>
        fail(new Error(`Không đọc được ảnh: ${file.name}`));
    };
    reader.onerror = () =>
      fail(new Error(`Không đọc được file: ${file.name}`));
  });
};

const createPreviewId = () =>
  `img-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const createInitialPreviewItems = (imageUrls: unknown): PreviewItem[] =>
  flattenImageSources(imageUrls).map((src, index) => ({
    id: `initial-${index}`,
    src,
  }));

const getPreviewSources = (previewItems: PreviewItem[]) =>
  previewItems.map((item) => item.src);

export default function ApartmentForm({
  apartment,
  mode = "admin",
  initialDraft = null,
  showPublishAndNext = false,
  onAdminCreated,
  onCancel,
  cancelLabel,
  onDismissAndNext,
  cancelBusy = false,
  redirectAfterCreate,
}: ApartmentFormProps) {
  const { toast } = useToast();
  const router = useRouter();
  const { user, userData } = useAppAuth();
  const isDirector = userData?.role === "director";
  const isAdminRole =
    mode !== "landlord" &&
    (userData?.role === "admin" || userData?.role === "director");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingDuplicates, setIsCheckingDuplicates] = useState(false);
  const [duplicateMatches, setDuplicateMatches] = useState<DuplicateMatchItem[]>([]);
  const [duplicateDialogOpen, setDuplicateDialogOpen] = useState(false);
  const [pendingSubmitValues, setPendingSubmitValues] = useState<z.infer<
    typeof formSchema
  > | null>(null);
  const [isProcessingImages, setIsProcessingImages] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [generatingAiMode, setGeneratingAiMode] =
    useState<SeoLanguageMode | null>(null);
  const [seoTab, setSeoTab] = useState<"vi" | "en">("vi");
  const [customAiPrompt, setCustomAiPrompt] = useState("");
  const [actualLandlordPhone, setActualLandlordPhone] = useState("");
  const [geoInput, setGeoInput] = useState<string>(() =>
    apartment?.geo &&
    Number.isFinite(apartment.geo.lat) &&
    Number.isFinite(apartment.geo.lng)
      ? `${apartment.geo.lat}, ${apartment.geo.lng}`
      : "",
  );
  const [geoDirty, setGeoDirty] = useState(false);
  const parsedGeo = useMemo(
    () => (geoInput.trim() ? parseGoogleMapsCoords(geoInput) : null),
    [geoInput],
  );
  const [pricingSource, setPricingSource] = useState<PricingSource | undefined>(
    apartment?.pricingSource,
  );
  const [needsReview, setNeedsReview] = useState<boolean>(
    Boolean(apartment?.needsReview),
  );
  const [pricingBreakdown, setPricingBreakdown] =
    useState<ApartmentPricingBreakdown | null>(
      apartment?.pricingBreakdown || null,
    );
  const [manualFeeFields, setManualFeeFields] = useState<Set<FeeFieldKey>>(
    () => new Set(),
  );
  const [feeSourceExcerpts, setFeeSourceExcerpts] = useState<string[]>([]);
  const [pendingNormalizeDiffs, setPendingNormalizeDiffs] = useState<
    FeeFormDiffItem[] | null
  >(null);
  const [undoFeeSnapshot, setUndoFeeSnapshot] = useState<{
    values: FeeValuesState;
    pricingBreakdown: ApartmentPricingBreakdown | null;
    pricingSource?: PricingSource;
    needsReview: boolean;
    sourceExcerpts: string[];
  } | null>(null);

  const aiData = apartment?.aiContent || {};
  const aiEnData = aiData?.en || {};
  const hasOldSeo = Boolean(
    aiData?.description || aiEnData?.description || aiEnData?.seoTitle,
  );
  const [isSeoEnabled, setIsSeoEnabled] = useState(!apartment || hasOldSeo);

  const initialSeed = apartment || initialDraft;
  const initialDraftPrefill = useMemo(
    () => (apartment ? null : getDraftPrefillLeaseAndAvailability(initialDraft)),
    [apartment, initialDraft],
  );
  const initialImages = useMemo(
    () =>
      flattenImageSources(initialSeed?.imageUrls || []).slice(
        0,
        MAX_APARTMENT_IMAGES,
      ),
    [initialSeed?.imageUrls],
  );

  const [previewItems, setPreviewItems] = useState<PreviewItem[]>(
    createInitialPreviewItems(initialImages),
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const createRequestIdRef = useRef<string | null>(null);
  const publishAndNextRef = useRef(false);
  const lastAiGeneratedRef = useRef<{
    seoTitle: string;
    seoDescription: string;
    listingSummary: string;
    highlights: string;
    seoTitleEn: string;
    seoDescriptionEn: string;
    listingSummaryEn: string;
    highlightsEn: string;
  } | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const form = useForm<FormSchema, unknown, FormSchema>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      formMode: mode,
      title: initialSeed?.title || "",
      sourceCode: initialSeed?.sourceCode || "",
      category: normalizeApartmentCategory(initialSeed?.category),
      roomType: initialSeed?.roomType || "studio",
      district: initialSeed?.district || "",
      area: initialSeed?.area || 0,
      price: initialSeed?.price || 0,
      commission:
        initialSeed?.commission !== undefined
          ? String(initialSeed.commission)
          : "",
      details: initialSeed?.details || "",

      listingSummary: aiData?.description || "",
      seoTitle: aiData?.seoTitle || "",
      seoDescription: aiData?.seoDescription || "",
      highlights: aiData?.highlights
        ? Array.isArray(aiData.highlights)
          ? aiData.highlights.join("\n")
          : aiData.highlights
        : "",
      listingSummaryEn: aiEnData?.description || "",
      seoTitleEn: aiEnData?.seoTitle || "",
      seoDescriptionEn: aiEnData?.seoDescription || "",
      highlightsEn: aiEnData?.highlights
        ? Array.isArray(aiEnData.highlights)
          ? aiEnData.highlights.join("\n")
          : aiEnData.highlights
        : "",

      address: initialSeed?.address || "",
      landlordPhoneNumber: initialSeed?.landlordPhoneNumber || "",
      inventorySheetUrl: apartment?.landlordId
        ? ""
        : (initialSeed?.inventorySheetUrl || ""),
      status: apartment
        ? apartment.status || "available"
        : initialDraftPrefill?.status || "available",
      tags: initialSeed?.tags || [],
      imageUrls: initialImages,
      serviceFees: apartment
        ? apartment.serviceFees || ""
        : initialDraftPrefill?.serviceFees || "",
      electricityFee: apartment
        ? apartment.electricityFee || ""
        : initialDraftPrefill?.electricityFee || "",
      waterFee: apartment
        ? apartment.waterFee || ""
        : initialDraftPrefill?.waterFee || "",
      internetFee: apartment
        ? apartment.internetFee || ""
        : initialDraftPrefill?.internetFee || "",
      deposit: !apartment ? DEFAULT_DEPOSIT : initialSeed?.deposit || "",
      minimumLease: !apartment ? DEFAULT_MINIMUM_LEASE : initialSeed?.minimumLease || "",
      availabilityCheckedAt: apartment
        ? apartment.availabilityCheckedAt || ""
        : initialDraftPrefill?.availabilityCheckedAt || todayVietnamIso(),
      expectedAvailableDate: apartment
        ? apartment.expectedAvailableDate || ""
        : initialDraftPrefill?.expectedAvailableDate || "",
      contactPhone: apartment?.contactPhone || "",
    },
  });

  const updatePreviewItems = useCallback(
    (
      updater:
        | PreviewItem[]
        | ((currentPreviewItems: PreviewItem[]) => PreviewItem[]),
    ) => {
      setPreviewItems(updater);
    },
    [],
  );

  useEffect(() => {
    form.setValue("imageUrls", getPreviewSources(previewItems), {
      shouldValidate: true,
    });
  }, [previewItems, form]);

  useEffect(() => {
    if (apartment) {
      const currentAiData = apartment?.aiContent || {};
      const currentAiEnData = currentAiData?.en || {};
      form.reset({
        formMode: mode,
        title: apartment.title || "",
        sourceCode: apartment.sourceCode || "",
        category: normalizeApartmentCategory(apartment.category),
        roomType: apartment.roomType || "studio",
        district: apartment.district || "",
        area: apartment.area || 0,
        price: apartment.price || 0,
        commission:
          apartment.commission !== undefined
            ? String(apartment.commission)
            : "",
        details: apartment.details || "",

        listingSummary: currentAiData.description || "",
        seoTitle: currentAiData.seoTitle || "",
        seoDescription: currentAiData.seoDescription || "",
        highlights: currentAiData.highlights
          ? Array.isArray(currentAiData.highlights)
            ? currentAiData.highlights.join("\n")
            : currentAiData.highlights
          : "",
        listingSummaryEn: currentAiEnData.description || "",
        seoTitleEn: currentAiEnData.seoTitle || "",
        seoDescriptionEn: currentAiEnData.seoDescription || "",
        highlightsEn: currentAiEnData.highlights
          ? Array.isArray(currentAiEnData.highlights)
            ? currentAiEnData.highlights.join("\n")
            : currentAiEnData.highlights
          : "",

        address: apartment.address || "",
        landlordPhoneNumber: apartment.landlordPhoneNumber || "",
        inventorySheetUrl: apartment.landlordId
          ? ""
          : (apartment.inventorySheetUrl || ""),
        status: apartment.status || "available",
        tags: apartment.tags || [],
        imageUrls: flattenImageSources(apartment.imageUrls || []),
        serviceFees: apartment.serviceFees || "",
        electricityFee: apartment.electricityFee || "",
        waterFee: apartment.waterFee || "",
        internetFee: apartment.internetFee || "",
        deposit: apartment.deposit || "",
        minimumLease: apartment.minimumLease || "",
        availabilityCheckedAt: apartment.availabilityCheckedAt || "",
        expectedAvailableDate: apartment.expectedAvailableDate || "",
        contactPhone: apartment.contactPhone || "",
      });

      setPreviewItems(createInitialPreviewItems(apartment.imageUrls || []));
      setPricingSource(apartment.pricingSource);
      setNeedsReview(Boolean(apartment.needsReview));
      setPricingBreakdown(apartment.pricingBreakdown || null);
      setManualFeeFields(new Set());
      setFeeSourceExcerpts([]);
      setPendingNormalizeDiffs(null);
      setUndoFeeSnapshot(null);
    }
  }, [apartment, mode, form]);

  useEffect(() => {
    if (apartment || !initialDraft) return;
    const draftImages = flattenImageSources(initialDraft.imageUrls || []).slice(
      0,
      MAX_APARTMENT_IMAGES,
    );
    const draftPrefill = getDraftPrefillLeaseAndAvailability(initialDraft);

    form.reset({
      formMode: mode,
      title: initialDraft.title || "",
      sourceCode: initialDraft.sourceCode || "",
      category: normalizeApartmentCategory(initialDraft.category),
      roomType: initialDraft.roomType || "studio",
      district: initialDraft.district || "",
      area: initialDraft.area || 0,
      price: initialDraft.price || 0,
      commission:
        initialDraft.commission !== undefined
          ? String(initialDraft.commission)
          : "",
      details: initialDraft.details || "",
      listingSummary: "",
      seoTitle: "",
      seoDescription: "",
      highlights: "",
      listingSummaryEn: "",
      seoTitleEn: "",
      seoDescriptionEn: "",
      highlightsEn: "",
      address: initialDraft.address || "",
      landlordPhoneNumber: initialDraft.landlordPhoneNumber || "",
      inventorySheetUrl: initialDraft.inventorySheetUrl || "",
      status: draftPrefill.status,
      tags: initialDraft.tags || [],
      imageUrls: draftImages,
      serviceFees: draftPrefill.serviceFees,
      electricityFee: draftPrefill.electricityFee,
      waterFee: draftPrefill.waterFee,
      internetFee: draftPrefill.internetFee,
      deposit: DEFAULT_DEPOSIT,
      minimumLease: DEFAULT_MINIMUM_LEASE,
      availabilityCheckedAt: draftPrefill.availabilityCheckedAt,
      expectedAvailableDate: draftPrefill.expectedAvailableDate,
      contactPhone: "",
    });
    setPreviewItems(createInitialPreviewItems(draftImages));
  }, [apartment, initialDraft, mode, form]);

  const removeImage = useCallback(
    (idToRemove: string) => {
      updatePreviewItems((currentPreviewItems) => {
        const itemToRemove = currentPreviewItems.find(
          (i) => i.id === idToRemove,
        );
        if (itemToRemove?.blob) URL.revokeObjectURL(itemToRemove.src);
        return currentPreviewItems.filter((item) => item.id !== idToRemove);
      });
    },
    [updatePreviewItems],
  );

  const sortableIds = useMemo(
    () => previewItems.map((item) => item.id),
    [previewItems],
  );

  // TỐI ƯU TỐC ĐỘ UPLOAD: Nén ảnh song song, giữ lại ảnh hợp lệ nếu một file lỗi
  const handleFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      if (previewItems.length + files.length > MAX_APARTMENT_IMAGES) {
        toast({
          variant: "destructive",
          title: "Quá nhiều ảnh",
          description: `Bạn chỉ có thể tải lên tối đa ${MAX_APARTMENT_IMAGES} ảnh.`,
        });
        return;
      }

      setIsProcessingImages(true);

      Promise.allSettled(
        files.map(async (file) => {
          if (!isAcceptedImageFile(file)) {
            throw new Error(`Định dạng file không được hỗ trợ: ${file.name}`);
          }
          return compressImage(file);
        }),
      )
        .then((results) => {
          const succeeded: { src: string; blob: Blob }[] = [];
          const failedMessages: string[] = [];

          results.forEach((result, index) => {
            if (result.status === "fulfilled") {
              succeeded.push(result.value);
              return;
            }
            const reason = result.reason;
            failedMessages.push(
              typeof reason === "string"
                ? reason
                : reason instanceof Error
                  ? reason.message
                  : `Không xử lý được: ${files[index]?.name || "ảnh"}`,
            );
          });

          if (succeeded.length > 0) {
            updatePreviewItems((currentPreviewItems) => [
              ...currentPreviewItems,
              ...succeeded.map((img) => ({
                id: createPreviewId(),
                src: img.src,
                blob: img.blob,
              })),
            ]);
          }

          if (failedMessages.length > 0) {
            toast({
              variant: "destructive",
              title:
                succeeded.length > 0
                  ? "Một số ảnh bị bỏ qua"
                  : "Lỗi xử lý ảnh",
              description: failedMessages.slice(0, 3).join(" "),
            });
          }
        })
        .catch((error) => {
          toast({
            variant: "destructive",
            title: "Lỗi xử lý ảnh",
            description:
              typeof error === "string"
                ? error
                : "Đã xảy ra lỗi không mong muốn.",
          });
        })
        .finally(() => {
          setIsProcessingImages(false);
        });
    },
    [previewItems.length, toast, updatePreviewItems],
  );

  const handleFileChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      handleFiles(Array.from(event.target.files || []));
      event.target.value = "";
    },
    [handleFiles],
  );

  const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      handleFiles(Array.from(e.dataTransfer.files));
    },
    [handleFiles],
  );

  const getCurrentFeeValues = (): FeeValuesState => ({
    electricityFee: form.getValues("electricityFee") || "",
    waterFee: form.getValues("waterFee") || "",
    serviceFees: form.getValues("serviceFees") || "",
    internetFee: form.getValues("internetFee") || "",
  });

  const handleFeeFieldChange = (key: FeeFieldKey, nextValue: string) => {
    const flatKey =
      key === "electricity"
        ? "electricityFee"
        : key === "water"
          ? "waterFee"
          : key === "serviceFee"
            ? "serviceFees"
            : "internetFee";
    form.setValue(flatKey, nextValue, { shouldDirty: true, shouldValidate: true });
    setManualFeeFields((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    setPendingNormalizeDiffs(null);
    setPricingBreakdown((prev) => {
      if (!prev) return null;
      const next: ApartmentPricingBreakdown = { ...prev };
      if (key === "serviceFee" && next.serviceFee) {
        next.serviceFee = {
          ...next.serviceFee,
          source: "manual",
          display: nextValue,
          needsReview: false,
        };
      } else if (key !== "serviceFee" && next[key]) {
        next[key] = { ...next[key]!, source: "manual", display: nextValue };
      }
      return next;
    });
    if (key === "serviceFee") setNeedsReview(false);
    setPricingSource((prev) => (prev === "auto_seo" ? "mixed" : prev || "manual"));
  };

  const runSeoFeeExtraction = () =>
    extractFeesFromSeoContent({
      aiContent: {
        description:
          form.getValues("listingSummary") || apartment?.aiContent?.description,
        highlights:
          form.getValues("highlights") || apartment?.aiContent?.highlights,
        seoDescription:
          form.getValues("seoDescription") || apartment?.aiContent?.seoDescription,
      },
      details: form.getValues("details") || apartment?.details,
    });

  const applyFeeMergeResult = (
    current: FeeValuesState,
    merged: ReturnType<typeof mergeExtractedFeesIntoForm>,
    sourceExcerpts: string[],
  ) => {
    setUndoFeeSnapshot({
      values: current,
      pricingBreakdown,
      pricingSource,
      needsReview,
      sourceExcerpts: feeSourceExcerpts,
    });
    form.setValue("electricityFee", merged.values.electricityFee, {
      shouldDirty: true,
      shouldValidate: true,
    });
    form.setValue("waterFee", merged.values.waterFee, {
      shouldDirty: true,
      shouldValidate: true,
    });
    form.setValue("serviceFees", merged.values.serviceFees, {
      shouldDirty: true,
      shouldValidate: true,
    });
    form.setValue("internetFee", merged.values.internetFee, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setPricingBreakdown(merged.pricingBreakdown);
    setPricingSource(merged.pricingSource);
    setNeedsReview(merged.needsReview);
    setFeeSourceExcerpts(sourceExcerpts);
    setPendingNormalizeDiffs(null);
  };

  const handleAutoFillFeesFromSeo = () => {
    const extracted = runSeoFeeExtraction();
    const category = form.getValues("category") || apartment?.category;
    if (extracted.foundCount === 0 && !isCondoCategory(category)) {
      toast({
        title: "Không tìm thấy chi phí trong SEO/tin gốc",
        description:
          "Vui lòng nhập nội dung chi phí vào bài viết SEO hoặc tin gốc trước khi tự điền.",
      });
      return;
    }
    const current = getCurrentFeeValues();
    const merged = mergeExtractedFeesIntoForm({
      current,
      currentBreakdown: pricingBreakdown,
      manualFields: manualFeeFields,
      extracted,
      mode: "fill_empty",
      category,
    });
    if (merged.filledFields.length === 0) {
      toast({
        title: "Không có ô nào được thay đổi",
        description:
          merged.skippedManualFields.length > 0
            ? "Các ô đã được sửa tay hoặc đã có dữ liệu nên được giữ nguyên."
            : "Các ô có chi phí đều đã được điền sẵn. Dùng 'Chuẩn hoá lại tất cả từ SEO' nếu muốn cập nhật lại.",
      });
      return;
    }
    applyFeeMergeResult(current, merged, extracted.sourceExcerpts);
    const defaultNote =
      merged.filledCondoDefaultFields.length > 0
        ? ` (gồm ${merged.filledCondoDefaultFields.length} mục mặc định Chung cư)`
        : "";
    toast({
      title: `Đã tự điền ${merged.filledFields.length} khoản chi phí${defaultNote}`,
      description: merged.needsReview
        ? "Có cụm chi phí gộp mơ hồ cần kiểm tra lại (nhãn 'Cần kiểm tra')."
        : "Đã giữ nguyên các ô đã sửa tay. Bạn có thể bấm Hoàn tác nếu cần.",
      className: "bg-[#F3F7F5] text-[#1F352C] border-[#D4E2DC]",
    });
  };

  const handlePreviewNormalizeAllFees = () => {
    const extracted = runSeoFeeExtraction();
    const category = form.getValues("category") || apartment?.category;
    if (extracted.foundCount === 0 && !isCondoCategory(category)) {
      toast({
        title: "Không tìm thấy chi phí để chuẩn hoá",
        description:
          "Nội dung SEO và tin gốc chưa có mức phí rõ ràng để chuẩn hoá lại.",
      });
      return;
    }
    const current = getCurrentFeeValues();
    const merged = mergeExtractedFeesIntoForm({
      current,
      currentBreakdown: pricingBreakdown,
      manualFields: manualFeeFields,
      extracted,
      mode: "normalize_all",
      category,
    });
    const hasDiff = merged.diffs.some((d) => d.changed || d.skippedManual);
    if (!hasDiff) {
      setPendingNormalizeDiffs(null);
      toast({
        title: "Dữ liệu đã chuẩn hoá",
        description: "4 ô chi phí hiện tại đã khớp với nội dung SEO.",
      });
      return;
    }
    setFeeSourceExcerpts(extracted.sourceExcerpts);
    setPendingNormalizeDiffs(merged.diffs);
  };

  const handleConfirmNormalizeAllFees = () => {
    const extracted = runSeoFeeExtraction();
    const category = form.getValues("category") || apartment?.category;
    const current = getCurrentFeeValues();
    const merged = mergeExtractedFeesIntoForm({
      current,
      currentBreakdown: pricingBreakdown,
      manualFields: manualFeeFields,
      extracted,
      mode: "normalize_all",
      category,
    });
    applyFeeMergeResult(current, merged, extracted.sourceExcerpts);
    const defaultNote =
      merged.filledCondoDefaultFields.length > 0
        ? ` (gồm ${merged.filledCondoDefaultFields.length} mục mặc định Chung cư)`
        : "";
    toast({
      title: `Đã chuẩn hoá ${merged.filledFields.length} khoản chi phí${defaultNote}`,
      description: merged.needsReview
        ? "Vui lòng kiểm tra lại khoản có nhãn 'Cần kiểm tra' trước khi lưu."
        : "Đã cập nhật định dạng chuẩn. Bạn có thể bấm Hoàn tác bất kỳ lúc nào.",
      className: "bg-[#F3F7F5] text-[#1F352C] border-[#D4E2DC]",
    });
  };

  const handleUndoFeeAutoFill = () => {
    if (!undoFeeSnapshot) return;
    form.setValue("electricityFee", undoFeeSnapshot.values.electricityFee, {
      shouldDirty: true,
      shouldValidate: true,
    });
    form.setValue("waterFee", undoFeeSnapshot.values.waterFee, {
      shouldDirty: true,
      shouldValidate: true,
    });
    form.setValue("serviceFees", undoFeeSnapshot.values.serviceFees, {
      shouldDirty: true,
      shouldValidate: true,
    });
    form.setValue("internetFee", undoFeeSnapshot.values.internetFee, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setPricingBreakdown(undoFeeSnapshot.pricingBreakdown);
    setPricingSource(undoFeeSnapshot.pricingSource);
    setNeedsReview(undoFeeSnapshot.needsReview);
    setFeeSourceExcerpts(undoFeeSnapshot.sourceExcerpts);
    setUndoFeeSnapshot(null);
    setPendingNormalizeDiffs(null);
  };

  const fillFeesFromDescription = (
    aiDescription?: string,
    applyDefaults = false,
  ) => {
    if (mode !== "admin") return [];
    const activeLeaseFields = ["deposit", "minimumLease"] as const;
    const current = Object.fromEntries(
      LEASE_TERM_FIELDS.map((field) => [field, form.getValues(field) || ""]),
    ) as Record<(typeof LEASE_TERM_FIELDS)[number], string>;
    const extraction = extractLeaseTerms({
      details: form.getValues("details"),
      aiDescription:
        aiDescription ??
        form.getValues("listingSummary") ??
        apartment?.aiContent?.description,
    });
    const { values, filled } = fillMissingLeaseTerms(current, extraction, {
      applyDefaults,
      splitLegacyWifi: false,
    });
    const keptFilled = filled.filter((field): field is (typeof activeLeaseFields)[number] =>
      (activeLeaseFields as readonly string[]).includes(field),
    );
    for (const field of keptFilled) {
      form.setValue(field, values[field] || "", {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
    return keptFilled;
  };

  const handleAutoExtractDetails = () => {
    const detailsText = form.getValues("details") || "";
    if (!detailsText.trim()) {
      toast({
        title: "Thiếu dữ liệu",
        description:
          "Vui lòng dán nội dung vào Thông tin căn hộ trước khi trích xuất.",
        variant: "destructive",
      });
      return;
    }

    try {
      const filledLabels: string[] = [];
      const specs = extractApartmentSpecs(
        detailsText,
        `${form.getValues("title") || ""} ${form.getValues("address") || ""}`,
      );

      if (specs.roomType) {
        form.setValue("roomType", specs.roomType, { shouldValidate: true });
        filledLabels.push("Dạng phòng");
      }

      if (specs.area) {
        form.setValue("area", specs.area, { shouldValidate: true });
        filledLabels.push("Diện tích");
      }

      if (specs.price !== undefined) {
        form.setValue("price", specs.price, { shouldValidate: true });
        filledLabels.push("Giá thuê");
      }

      if (specs.commission && !form.getValues("commission")?.trim()) {
        form.setValue("commission", specs.commission, { shouldValidate: true });
        filledLabels.push("Hoa hồng");
      }

      if (specs.district && !form.getValues("district")) {
        form.setValue("district", specs.district, { shouldValidate: true });
        filledLabels.push("Quận");
      }

      const feeFields = fillFeesFromDescription(undefined, true);
      if (filledLabels.length > 0 || feeFields.length > 0) {
        const summaryParts: string[] = [];
        if (filledLabels.length > 0) {
          summaryParts.push(filledLabels.join(", "));
        }
        if (feeFields.length > 0) {
          summaryParts.push(
            feeFields
              .map((f) => (f === "deposit" ? "Tiền cọc" : "Thời hạn tối thiểu"))
              .join(", "),
          );
        }
        toast({
          title: "Điền nhanh thành công",
          description: `Đã điền: ${summaryParts.join(" + ")}. Vui lòng kiểm tra lại trước khi lưu.`,
          className: "bg-green-50 text-green-900 border-green-200",
        });
      } else {
        toast({
          title: "Không tìm thấy dữ liệu mới",
          description:
            "Các trường thông số và điều kiện thuê đã có dữ liệu hoặc chưa nhận diện được thêm.",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Lỗi trích xuất dữ liệu:", error);
    }
  };

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      updatePreviewItems((currentPreviewItems) => {
        const oldIndex = currentPreviewItems.findIndex(
          (item) => item.id === String(active.id),
        );
        const newIndex = currentPreviewItems.findIndex(
          (item) => item.id === String(over.id),
        );
        if (oldIndex === -1 || newIndex === -1) return currentPreviewItems;
        return arrayMove(currentPreviewItems, oldIndex, newIndex);
      });
    },
    [updatePreviewItems],
  );

  const handleGenerateAi = async (mode: SeoLanguageMode = "vi_only") => {
    const title = form.getValues("title");
    const roomType = form.getValues("roomType");
    const district = form.getValues("district");
    const address = form.getValues("address");
    const area = form.getValues("area");
    const price = form.getValues("price");
    const details = form.getValues("details");

    const currentViTitle = (form.getValues("seoTitle") || "").trim();
    const currentViDesc = (form.getValues("listingSummary") || "").trim();
    const currentViSeoDesc = (form.getValues("seoDescription") || "").trim();
    const currentViHighlights = normalizeHighlights(form.getValues("highlights"));
    const hasViForTranslation =
      mode === "en_only" &&
      (currentViDesc.length >= 20 || currentViTitle.length >= 10);

    if (!hasViForTranslation && (!details || details.length < 10)) {
      toast({
        variant: "destructive",
        title: "Thiếu thông tin",
        description:
          mode === "en_only"
            ? "Cần có bài SEO Tiếng Việt hoặc Thông tin căn hộ để tạo bản Tiếng Anh."
            : "Vui lòng nhập Thông tin căn hộ trước khi tạo AI.",
      });
      return;
    }

    setIsSeoEnabled(true);
    setIsGeneratingAi(true);
    setGeneratingAiMode(mode);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error("Vui lòng đăng nhập lại để sử dụng AI.");
      }
      const res = await generateSummaryAction(
        {
          title: title || "Căn hộ cho thuê",
          roomType: roomType || "studio",
          district: district || "Hà Nội",
          address: title ? "" : address || "",
          area: Number(area) || 0,
          price: Number(price) || 0,
          detailedInformation: details || "",
          customPrompt: customAiPrompt.trim() || undefined,
          category: form.getValues("category") || undefined,
          tags: form.getValues("tags") || [],
          electricityFee: form.getValues("electricityFee") || undefined,
          waterFee: form.getValues("waterFee") || undefined,
          internetFee: form.getValues("internetFee") || undefined,
          serviceFees: form.getValues("serviceFees") || undefined,
          deposit: form.getValues("deposit") || undefined,
          minimumLease: form.getValues("minimumLease") || undefined,
          mode,
          ...(hasViForTranslation
            ? {
                existingVi: {
                  seoTitle: currentViTitle,
                  seoDescription: currentViSeoDesc,
                  description: currentViDesc,
                  highlights: currentViHighlights,
                },
              }
            : {}),
        },
        idToken,
      );

      if (res.error) {
        throw new Error(res.error);
      }

      let suggestedFees: string[] = [];
      if (mode !== "en_only") {
        if (res.seoTitle) {
          form.setValue("seoTitle", res.seoTitle, { shouldValidate: true });
        }
        if (res.seoDescription) {
          form.setValue("seoDescription", res.seoDescription, {
            shouldValidate: true,
          });
        }
        if (res.description) {
          form.setValue("listingSummary", res.description, {
            shouldValidate: true,
          });
        }
        if (res.highlights) {
          const highlightsStr = Array.isArray(res.highlights)
            ? res.highlights.join("\n")
            : res.highlights;
          form.setValue("highlights", highlightsStr, { shouldValidate: true });
        }
        suggestedFees = fillFeesFromDescription(res.description);
      }

      if ((mode === "en_only" || mode === "both") && res.en) {
        if (res.en.seoTitle) {
          form.setValue("seoTitleEn", res.en.seoTitle, { shouldValidate: true });
        }
        if (res.en.seoDescription) {
          form.setValue("seoDescriptionEn", res.en.seoDescription, {
            shouldValidate: true,
          });
        }
        if (res.en.description) {
          form.setValue("listingSummaryEn", res.en.description, {
            shouldValidate: true,
          });
        }
        if (res.en.highlights) {
          const highlightsEnStr = Array.isArray(res.en.highlights)
            ? res.en.highlights.join("\n")
            : res.en.highlights;
          form.setValue("highlightsEn", highlightsEnStr, { shouldValidate: true });
        }
        if (mode === "en_only") setSeoTab("en");
      }

      lastAiGeneratedRef.current = {
        seoTitle: (form.getValues("seoTitle") || "").trim(),
        seoDescription: (form.getValues("seoDescription") || "").trim(),
        listingSummary: (form.getValues("listingSummary") || "").trim(),
        highlights: normalizeHighlights(form.getValues("highlights")).join("\n"),
        seoTitleEn: (form.getValues("seoTitleEn") || "").trim(),
        seoDescriptionEn: (form.getValues("seoDescriptionEn") || "").trim(),
        listingSummaryEn: (form.getValues("listingSummaryEn") || "").trim(),
        highlightsEn: normalizeHighlights(form.getValues("highlightsEn")).join("\n"),
      };

      const modeLabel =
        mode === "en_only"
          ? "AI đã tạo xong nội dung SEO Tiếng Anh (giữ nguyên bản Tiếng Việt)."
          : mode === "both"
            ? "AI đã tạo song ngữ SEO Tiếng Việt + Tiếng Anh trong 1 lần gọi."
            : "AI đã tạo tiêu đề, mô tả và điểm nổi bật chuẩn SEO Tiếng Việt.";

      toast({
        title: "Thành công! ✨",
        description: suggestedFees.length
          ? `${modeLabel} Gợi ý thêm ${suggestedFees.length} khoản phí còn trống.`
          : modeLabel,
        className: "bg-purple-50 text-purple-900 border-purple-200",
      });
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Lỗi AI",
        description:
          error instanceof Error && error.message
            ? error.message
            : "Không thể tạo nội dung từ AI.",
      });
    } finally {
      setIsGeneratingAi(false);
      setGeneratingAiMode(null);
    }
  };

  const onInvalid = (errors: FieldErrors<FormSchema>) => {
    toast({
      variant: "destructive",
      title: "Chưa đủ thông tin để đăng tin",
      description: getFirstFormErrorMessage(errors),
    });
  };

  async function executeSave(values: z.infer<typeof formSchema>) {
    if (!user?.uid) {
      toast({
        variant: "destructive",
        title: "Chưa đăng nhập",
        description: "Vui lòng đăng nhập lại rồi thử gửi tin.",
      });
      return;
    }

    setIsSubmitting(true);

    try {
      const uploadResults = await Promise.allSettled(
        previewItems.map(async (item) => {
          if (item.blob) {
            const fileName = `apartments/${user.uid}/${Date.now()}-${item.id}.jpg`;
            return await uploadBlobWithRetry(item.blob, fileName);
          }
          if (item.src.startsWith("blob:") || item.src.startsWith("data:")) {
            throw new Error(
              "Có ảnh chưa tải lên được. Vui lòng xóa và chọn lại.",
            );
          }
          return item.src;
        }),
      );

      const uploadedUrls: string[] = [];
      let failedCount = 0;
      for (const result of uploadResults) {
        if (result.status === "fulfilled") {
          uploadedUrls.push(result.value);
        } else {
          failedCount += 1;
        }
      }

      if (uploadedUrls.length === 0) {
        throw new Error("Không tải được ảnh lên. Vui lòng thử lại.");
      }

      if (failedCount > 0) {
        throw new Error(
          `Không tải được ${failedCount}/${previewItems.length} ảnh. Vui lòng thử lại.`,
        );
      }

      const parsedHighlights = normalizeHighlights(values.highlights);
      const parsedHighlightsEn = normalizeHighlights(values.highlightsEn);

      const currentAiContent = apartment?.aiContent || {};
      const currentAiEn = currentAiContent.en || null;

      const enContentData = isSeoEnabled
        ? {
            seoTitle: (values.seoTitleEn || "").trim(),
            seoDescription: (values.seoDescriptionEn || "").trim(),
            description: (values.listingSummaryEn || "").trim(),
            highlights: parsedHighlightsEn,
          }
        : currentAiEn;

      const hasAnyEnContent = Boolean(
        enContentData &&
          (enContentData.seoTitle ||
            enContentData.seoDescription ||
            enContentData.description ||
            (Array.isArray(enContentData.highlights) &&
              enContentData.highlights.length > 0)),
      );

      const hasAnySeoContent = Boolean(
        (isSeoEnabled &&
          ((values.seoTitle || "").trim() ||
            (values.seoDescription || "").trim() ||
            (values.listingSummary || "").trim() ||
            parsedHighlights.length > 0)) ||
          hasAnyEnContent,
      );

      const currentSeoSnapshot = {
        seoTitle: (values.seoTitle || "").trim(),
        seoDescription: (values.seoDescription || "").trim(),
        listingSummary: (values.listingSummary || "").trim(),
        highlights: parsedHighlights.join("\n"),
        seoTitleEn: (values.seoTitleEn || "").trim(),
        seoDescriptionEn: (values.seoDescriptionEn || "").trim(),
        listingSummaryEn: (values.listingSummaryEn || "").trim(),
        highlightsEn: parsedHighlightsEn.join("\n"),
      };

      const initialSeoSnapshot = {
        seoTitle: (currentAiContent.seoTitle || "").trim(),
        seoDescription: (currentAiContent.seoDescription || "").trim(),
        listingSummary: (currentAiContent.description || "").trim(),
        highlights: normalizeHighlights(currentAiContent.highlights).join("\n"),
        seoTitleEn: (currentAiEn?.seoTitle || "").trim(),
        seoDescriptionEn: (currentAiEn?.seoDescription || "").trim(),
        listingSummaryEn: (currentAiEn?.description || "").trim(),
        highlightsEn: normalizeHighlights(currentAiEn?.highlights).join("\n"),
      };

      const matchesSnapshot = (
        a: typeof currentSeoSnapshot,
        b: typeof currentSeoSnapshot,
      ) =>
        a.seoTitle === b.seoTitle &&
        a.seoDescription === b.seoDescription &&
        a.listingSummary === b.listingSummary &&
        a.highlights === b.highlights &&
        a.seoTitleEn === b.seoTitleEn &&
        a.seoDescriptionEn === b.seoDescriptionEn &&
        a.listingSummaryEn === b.listingSummaryEn &&
        a.highlightsEn === b.highlightsEn;

      const aiSnap = lastAiGeneratedRef.current;
      let nextSeoSource = currentAiContent.seoSource;
      let nextManuallyEdited = currentAiContent.manuallyEdited;
      let nextManuallyEditedAt = currentAiContent.manuallyEditedAt;

      if (isSeoEnabled && hasAnySeoContent) {
        if (aiSnap && matchesSnapshot(currentSeoSnapshot, aiSnap)) {
          nextSeoSource = "ai";
          nextManuallyEdited = false;
        } else if (aiSnap && !matchesSnapshot(currentSeoSnapshot, aiSnap)) {
          nextSeoSource = "mixed";
          nextManuallyEdited = true;
          nextManuallyEditedAt = new Date().toISOString();
        } else if (!apartment || !matchesSnapshot(currentSeoSnapshot, initialSeoSnapshot)) {
          nextSeoSource = currentAiContent.seoSource === "ai" ? "mixed" : "manual";
          nextManuallyEdited = true;
          nextManuallyEditedAt = new Date().toISOString();
        }
      }

      const aiContentData = {
        seoTitle: isSeoEnabled
          ? values.seoTitle
          : currentAiContent.seoTitle || "",
        seoDescription: isSeoEnabled
          ? values.seoDescription
          : currentAiContent.seoDescription || "",
        description: isSeoEnabled
          ? values.listingSummary
          : currentAiContent.description || "",
        highlights:
          isSeoEnabled && parsedHighlights.length > 0
            ? parsedHighlights
            : normalizeHighlights(currentAiContent.highlights),
        ...(nextSeoSource ? { seoSource: nextSeoSource } : {}),
        ...(typeof nextManuallyEdited === "boolean"
          ? { manuallyEdited: nextManuallyEdited }
          : {}),
        ...(nextManuallyEditedAt ? { manuallyEditedAt: nextManuallyEditedAt } : {}),
        ...(hasAnyEnContent && enContentData
          ? {
              en: {
                seoTitle: enContentData.seoTitle || "",
                seoDescription: enContentData.seoDescription || "",
                description: enContentData.description || "",
                highlights: Array.isArray(enContentData.highlights)
                  ? enContentData.highlights
                  : [],
              },
            }
          : {}),
      };

      const normalizedFees = normalizeApartmentFeesForSave({
        serviceFees: values.serviceFees,
        electricityFee: values.electricityFee,
        waterFee: values.waterFee,
        internetFee: values.internetFee,
        pricingSource,
        needsReview,
        pricingBreakdown,
      });

      const adminPayload = {
        title: values.title,
        sourceCode: values.sourceCode || "",
        category: values.category || DEFAULT_APARTMENT_CATEGORY,
        roomType: values.roomType,
        district: values.district,
        area: values.area,
        price: values.price,
        commission: values.commission,
        details: values.details,
        serviceFees: normalizedFees.serviceFees,
        electricityFee: normalizedFees.electricityFee,
        waterFee: normalizedFees.waterFee,
        internetFee: normalizedFees.internetFee,
        ...(normalizedFees.pricingSource
          ? { pricingSource: normalizedFees.pricingSource }
          : {}),
        needsReview: normalizedFees.needsReview,
        ...(normalizedFees.pricingBreakdown !== null
          ? { pricingBreakdown: normalizedFees.pricingBreakdown }
          : {}),
        deposit: values.deposit,
        minimumLease: values.minimumLease,
        availabilityCheckedAt: values.availabilityCheckedAt,
        expectedAvailableDate: values.expectedAvailableDate || "",
        aiContent: aiContentData,
        address: values.address || "",
        landlordPhoneNumber:
          normalizePhoneListString(values.landlordPhoneNumber) ||
          values.landlordPhoneNumber ||
          "",
        ...(apartment?.landlordId
          ? {}
          : {
              inventorySheetUrl:
                getSafeInventorySheetUrl(values.inventorySheetUrl) ?? "",
            }),
        status: values.status || "available",
        tags: (values.tags || []).filter(
          (tag): tag is FeatureTag =>
            tag === "pet_friendly" || tag === "lake_view",
        ),
        imageUrlsJson: JSON.stringify(uploadedUrls),
      };

      const landlordPayload = {
        title: values.title,
        category: values.category || DEFAULT_APARTMENT_CATEGORY,
        roomType: values.roomType,
        district: values.district,
        area: values.area,
        price: values.price,
        details: values.details,
        commission: values.commission,
        contactPhone:
          normalizePhoneListString(values.contactPhone) ||
          values.contactPhone ||
          "",
        status: values.status || "available",
        imageUrls: uploadedUrls,
        aiContent: {
          seoTitle: currentAiContent.seoTitle || "",
          seoDescription: currentAiContent.seoDescription || "",
          description: currentAiContent.description || "",
          highlights: normalizeHighlights(currentAiContent.highlights),
        },
      };

      let createdAdminResult: {
        id: string;
        publicNumber?: number;
        partnerSync?: PartnerSyncCreateResult | null;
      } | null = null;

      if (mode === "landlord") {
        if (!apartment?.id) createRequestIdRef.current ||= crypto.randomUUID();
        await saveLandlordApartmentClient(
          user.uid,
          landlordPayload,
          apartment?.id,
          createRequestIdRef.current || undefined,
        );
        if (!apartment?.id) {
          await notifyAdmins({
            title: "Tin đăng mới cần duyệt",
            message: `Chủ nhà vừa gửi tin đăng "${values.title}" - ${values.district} chờ duyệt.`,
            type: "new_submission",
            link: `/${ADMIN_PATH}/submissions`,
          });
        }
      } else {
        const trimmedActualPhone = actualLandlordPhone.trim();
        let normalizedActualPhone = "";
        if (!apartment?.id && isDirector && trimmedActualPhone) {
          const checkedActual = validatePhoneListString(trimmedActualPhone, {
            allowEmpty: true,
          });
          if (!checkedActual.valid) {
            throw new Error(
              checkedActual.error ||
                "Số chủ nhà thật không hợp lệ (8-15 chữ số mỗi số).",
            );
          }
          normalizedActualPhone = checkedActual.normalized;
        }
        const { imageUrlsJson: _imageUrlsJson, ...adminFields } = adminPayload;
        let manualGeo: ApartmentGeo | undefined;
        if ((geoDirty || !apartment?.id) && geoInput.trim()) {
          if (parsedGeo && !parsedGeo.ok) {
            throw new Error(parsedGeo.error);
          }
          if (parsedGeo?.ok) {
            manualGeo = {
              lat: parsedGeo.lat,
              lng: parsedGeo.lng,
              precision: "exact",
              source: "manual",
              updatedAt: new Date().toISOString(),
            };
          }
        }
        if (!apartment?.id) createRequestIdRef.current ||= crypto.randomUUID();
        createdAdminResult = await saveAdminApartmentClient(
          {
            ...adminFields,
            imageUrls: uploadedUrls,
            ...(manualGeo ? { geo: manualGeo } : {}),
            ...(!apartment?.id && isDirector && normalizedActualPhone
              ? { actualLandlordPhone: normalizedActualPhone }
              : {}),
          },
          apartment?.id,
          createRequestIdRef.current || undefined,
        );
        if (apartment?.id) {
          const prevAptStatus = apartment.status === "rented" ? "rented" : "available";
          const nextAptStatus = adminFields.status === "rented" ? "rented" : "available";
          if (prevAptStatus !== nextAptStatus) {
            void notifyPartnerStatusChangeClient({
              apartmentIds: [apartment.id],
              action: "status_change",
              nextState: nextAptStatus,
            });
          }
        }
      }
      createRequestIdRef.current = null;

      // Khi tạo mới căn quản trị, POST /api/apartments/create đã vá trực tiếp căn mới vào RAM
      // và revalidate đúng căn/quận đó. Chỉ cần gọi revalidate action khi CẬP NHẬT căn đã tồn tại.
      if (apartment?.id) {
        const cacheToken = await auth.currentUser?.getIdToken();
        if (cacheToken) {
          const affectedDistricts = Array.from(
            new Set([values.district, apartment.district].filter(Boolean)),
          );
          await revalidateApartmentCacheAction(cacheToken, apartment.id, {
            districts: affectedDistricts,
          }).catch((err) => {
            console.warn("revalidateApartmentCacheAction:", err);
          });
        } else {
          console.warn("revalidateApartmentCacheAction skipped: missing auth token");
        }
      }

      const shouldOpenNext = publishAndNextRef.current;
      publishAndNextRef.current = false;
      let customRedirect: string | undefined;

      if (!apartment?.id && mode !== "landlord" && createdAdminResult && onAdminCreated) {
        try {
          const nextPath = await onAdminCreated({
            ...createdAdminResult,
            imageUrls: uploadedUrls,
            openNext: shouldOpenNext,
          });
          if (typeof nextPath === "string" && nextPath.trim()) {
            customRedirect = nextPath.trim();
          }
        } catch (callbackErr) {
          console.error("onAdminCreated error:", callbackErr);
        }
      }

      if (mode === "landlord") {
        toast({
          title: "Thành công",
          description: apartment
            ? "Đã cập nhật thông tin phòng thành công."
            : "Đã gửi tin đăng, vui lòng chờ admin xét duyệt.",
          duration: 2000,
        });
        router.refresh();
        setTimeout(() => {
          router.push(apartment ? "/profile/apartments" : "/");
        }, 100);
        return;
      }

      const syncStatus = createdAdminResult?.partnerSync?.status;
      const createDescription =
        syncStatus === "sent"
          ? "Đã đăng căn hộ và tự động gửi sang website đối tác."
          : syncStatus === "queued"
            ? "Đã đăng căn hộ (đang đồng bộ ngầm sang website đối tác)."
            : syncStatus === "failed"
              ? "Đã đăng căn hộ (gửi đối tác thất bại — có thể thử lại ở mục Đồng bộ đối tác)."
              : "Đã thêm căn hộ mới.";

      toast({
        title: "Thành công",
        description: apartment ? "Đã cập nhật căn hộ." : createDescription,
        duration: syncStatus ? 2600 : 1200,
      });

      const targetPath =
        customRedirect ||
        (!apartment && redirectAfterCreate
          ? redirectAfterCreate
          : `/${ADMIN_PATH}/apartments`);

      // Nếu chuyển thẳng sang bản nháp kế tiếp -> bỏ router.refresh() dư thừa để mượt & tiết kiệm reads
      if (!targetPath.includes("draftId=")) {
        router.refresh();
      }

      setTimeout(() => {
        router.push(targetPath);
      }, 120);
    } catch (error: unknown) {
      publishAndNextRef.current = false;
      console.error("Lỗi khi cập nhật căn hộ:", error);
      setDuplicateDialogOpen(false);
      toast({
        variant: "destructive",
        title: "Lỗi Hệ thống",
        description:
          error instanceof Error && error.message
            ? error.message
            : "Không thể lưu thông tin. Vui lòng kiểm tra lại.",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function onSubmit(values: z.infer<typeof formSchema>) {
    if (isProcessingImages) {
      toast({
        variant: "destructive",
        title: "Ảnh đang được xử lý",
        description: "Vui lòng đợi ảnh nén xong rồi bấm lưu lại.",
      });
      return;
    }

    if (previewItems.length === 0) {
      form.setError("imageUrls", {
        type: "manual",
        message: "Vui lòng tải lên ít nhất 1 ảnh.",
      });
      toast({
        variant: "destructive",
        title: "Thiếu hình ảnh",
        description: "Vui lòng tải lên ít nhất 1 ảnh.",
      });
      return;
    }

    if (!user?.uid) {
      toast({
        variant: "destructive",
        title: "Chưa đăng nhập",
        description: "Vui lòng đăng nhập lại rồi thử gửi tin.",
      });
      return;
    }

    // Chỉ quét trùng đúng 1 lần khi bấm Lưu (không quét lúc đang nhập liệu)
    setIsCheckingDuplicates(true);
    let foundMatches: DuplicateMatchItem[] = [];
    try {
      const token = await user.getIdToken();
      foundMatches = await checkApartmentDuplicates(token, {
        title: values.title,
        address: mode === "landlord" ? "" : values.address || "",
        district: values.district,
        sourceCode: mode === "landlord" ? "" : values.sourceCode || "",
        roomType: values.roomType,
        category: values.category || DEFAULT_APARTMENT_CATEGORY,
        price: values.price,
        area: values.area,
        excludeId: apartment?.id || "",
      });
    } catch (error) {
      console.error("Kiểm tra trùng căn hộ thất bại, tiếp tục lưu:", error);
    } finally {
      setIsCheckingDuplicates(false);
    }

    if (foundMatches.length > 0) {
      setDuplicateMatches(foundMatches);
      setPendingSubmitValues(values);
      setDuplicateDialogOpen(true);
      return;
    }

    await executeSave(values);
  }

  const handleConfirmSaveDespiteDuplicates = async () => {
    if (!pendingSubmitValues || isSubmitting) return;
    await executeSave(pendingSubmitValues);
  };

  const watchedSeoTitle = form.watch("seoTitle") || "";
  const watchedSeoDesc = form.watch("seoDescription") || "";
  const watchedListingSummary = form.watch("listingSummary") || "";
  const watchedSeoTitleEn = form.watch("seoTitleEn") || "";
  const watchedSeoDescEn = form.watch("seoDescriptionEn") || "";
  const watchedListingSummaryEn = form.watch("listingSummaryEn") || "";
  const watchedHighlightsEn = form.watch("highlightsEn") || "";
  const hasViDraft = Boolean(
    watchedListingSummary.trim() || watchedSeoTitle.trim(),
  );
  const hasEnDraft = Boolean(
    watchedListingSummaryEn.trim() ||
      watchedSeoTitleEn.trim() ||
      watchedSeoDescEn.trim() ||
      watchedHighlightsEn.trim(),
  );

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit, onInvalid)} className="space-y-6 pb-16">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <div className="space-y-6 lg:col-span-8">
            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base font-bold text-gray-900">
                    <Building2 className="h-4 w-4 text-[#cda533]" />
                    Thông tin cơ bản &amp; Tin gốc
                  </CardTitle>
                  <Badge variant="outline" className="text-[11px] font-medium text-gray-500">
                    Bước 1 · Nhập tin &amp; thông số
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="title"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Địa chỉ hiển thị *</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="VD: 123 Nguyễn Trãi, Thanh Xuân"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="details"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <FormLabel>Thông tin căn hộ (tin gốc / mô tả thô) *</FormLabel>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleAutoExtractDetails}
                          className="h-8 text-xs font-semibold text-blue-700 border-blue-200 bg-blue-50/60 hover:bg-blue-100"
                        >
                          <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                          Điền nhanh thông số &amp; điều kiện thuê
                        </Button>
                      </div>
                      <FormControl>
                        <Textarea
                          placeholder="Dán tin gốc từ chủ nhà/CTV (giá, diện tích, điện nước, dịch vụ, nội thất, giờ giấc...) rồi bấm 'Điền nhanh' hoặc dùng AI bên dưới..."
                          className="min-h-[150px] text-base md:text-sm"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Hạng mục bất động sản *</FormLabel>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {APARTMENT_CATEGORIES.map((item) => {
                          const active =
                            (field.value || DEFAULT_APARTMENT_CATEGORY) ===
                            item.value;
                          return (
                            <button
                              key={item.value}
                              type="button"
                              onClick={() => field.onChange(item.value)}
                              className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-all ${
                                active
                                  ? "border-[#cda533] bg-[#faf7f0] text-stone-900 ring-1 ring-[#cda533]"
                                  : "border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50"
                              }`}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 gap-4 pt-2 border-t border-gray-100 sm:grid-cols-2 xl:grid-cols-4">
                  <FormField
                    control={form.control}
                    name="price"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Giá (triệu/tháng) *</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.1" placeholder="VD: 8.5" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="area"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Diện tích (m²) *</FormLabel>
                        <FormControl>
                          <Input type="number" placeholder="VD: 45" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="roomType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Dạng phòng *</FormLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value || undefined}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Chọn dạng phòng" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {ROOM_TYPES.map((rt) => (
                              <SelectItem key={rt.value} value={rt.value}>
                                {rt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="district"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Quận *</FormLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value || undefined}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Chọn Quận" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {HANOI_DISTRICTS.map((d) => (
                              <SelectItem key={d} value={d}>
                                {d}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="commission"
                  render={({ field }) => (
                    <FormItem className="max-w-sm">
                      <FormLabel>Hoa hồng CTV</FormLabel>
                      <FormControl>
                        <Input
                          type="text"
                          placeholder="VD: 50%/12th hoặc 100% tháng đầu"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {mode === "admin" && (
              <Card className="border-gray-200 shadow-sm">
                <CardHeader className="pb-4">
                  <CardTitle className="flex items-center gap-2 text-base font-bold text-gray-900">
                    <ReceiptText className="h-4 w-4 text-[#cda533]" />
                    Điều kiện thuê &amp; Xác minh
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    {([
                      ["deposit", "Tiền cọc", "VD: 1 tháng tiền nhà"],
                      ["minimumLease", "Thời hạn tối thiểu", "VD: 1 năm"],
                    ] as const).map(([name, label, placeholder]) => (
                      <FormField
                        key={name}
                        control={form.control}
                        name={name}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{label}</FormLabel>
                            <FormControl>
                              <Input placeholder={placeholder} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    ))}
                    <FormField
                      control={form.control}
                      name="availabilityCheckedAt"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Ngày xác minh còn trống</FormLabel>
                          <FormControl>
                            <Input
                              type="date"
                              max={todayVietnamIso()}
                              {...field}
                            />
                          </FormControl>
                          <FormDescription className="text-[11px]">
                            Tự chuyển nhãn &ldquo;Cần xác nhận&rdquo; sau 20 ngày kể từ ngày này.
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="expectedAvailableDate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Dự kiến ngày trống</FormLabel>
                          <FormControl>
                            <Input
                              type="date"
                              {...field}
                              value={field.value || ""}
                            />
                          </FormControl>
                          <FormDescription className="text-[11px]">
                            Nếu nhập ngày tương lai, căn giữ Tạm hết kèm nhãn Dự kiến trống; đúng ngày sẽ tự thành Đang trống trong 20 ngày.
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Dùng bảng 4 khoản chi phí ngay bên dưới để trích xuất và chuẩn hoá điện, nước, dịch vụ, wifi từ nội dung SEO AI hoặc tin gốc.
                  </p>
                </CardContent>
              </Card>
            )}

            {mode === "admin" && (
              <ApartmentFeePanel
                values={{
                  electricityFee: form.watch("electricityFee") || "",
                  waterFee: form.watch("waterFee") || "",
                  serviceFees: form.watch("serviceFees") || "",
                  internetFee: form.watch("internetFee") || "",
                }}
                pricingBreakdown={pricingBreakdown}
                pricingSource={pricingSource}
                needsReview={needsReview}
                manualFields={manualFeeFields}
                sourceExcerpts={feeSourceExcerpts}
                canUndo={Boolean(undoFeeSnapshot)}
                pendingNormalizeDiffs={pendingNormalizeDiffs}
                onFieldChange={handleFeeFieldChange}
                onAutoFillEmpty={handleAutoFillFeesFromSeo}
                onPreviewNormalizeAll={handlePreviewNormalizeAllFees}
                onConfirmNormalizeAll={handleConfirmNormalizeAllFees}
                onCancelNormalizeAll={() => setPendingNormalizeDiffs(null)}
                onUndo={handleUndoFeeAutoFill}
              />
            )}

            {mode === "admin" && (
              <Card className="border-purple-200/80 shadow-sm overflow-hidden">
                <CardHeader className="bg-gradient-to-r from-purple-50/90 via-white to-amber-50/50 border-b border-purple-100 pb-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <CardTitle className="flex items-center gap-2 text-base font-bold text-purple-950">
                        <Wand2 className="h-4 w-4 text-purple-600" />
                        Trợ lý Prompt AI &amp; Nội dung SEO
                      </CardTitle>
                      <p className="text-xs text-purple-800/75">
                        Định hướng giọng văn bằng Prompt tùy chỉnh rồi để AI viết bài chuẩn SEO, không bịa thông tin.
                      </p>
                    </div>
                    <label
                      htmlFor="toggleSeo"
                      className="inline-flex items-center gap-2 rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs font-semibold text-purple-900 cursor-pointer select-none shadow-sm"
                    >
                      <input
                        type="checkbox"
                        id="toggleSeo"
                        checked={isSeoEnabled}
                        onChange={(e) => setIsSeoEnabled(e.target.checked)}
                        className="h-4 w-4 rounded accent-purple-600 cursor-pointer"
                      />
                      Lưu nội dung SEO AI
                    </label>
                  </div>
                </CardHeader>

                {isSeoEnabled && (
                  <CardContent className="space-y-5 pt-5">
                    <div className="rounded-xl border border-purple-200/80 bg-purple-50/40 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wide text-purple-900">
                          Prompt định hướng cho AI (tùy chọn)
                        </span>
                        <span className="text-[11px] text-purple-700/80">
                          AI tự nhận Tiêu đề, Giá, Diện tích, Quận, Địa chỉ &amp; Tin gốc
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {AI_PROMPT_PRESETS.map((preset) => {
                          const active = customAiPrompt === preset.text;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() =>
                                setCustomAiPrompt(active ? "" : preset.text)
                              }
                              className={cn(
                                "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                                active
                                  ? "border-purple-600 bg-purple-600 text-white"
                                  : "border-purple-200 bg-white text-purple-800 hover:bg-purple-100/70",
                              )}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>

                      <Textarea
                        value={customAiPrompt}
                        onChange={(e) => setCustomAiPrompt(e.target.value)}
                        maxLength={1000}
                        placeholder="VD: Nhấn mạnh ban công thoáng, gần hồ Tây, phù hợp khách nước ngoài ở dài hạn, văn phong chuyên nghiệp..."
                        className="min-h-[76px] bg-white text-sm border-purple-200 focus-visible:ring-purple-400"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-muted-foreground">
                          {customAiPrompt.length}/1000 ký tự
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {customAiPrompt && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => setCustomAiPrompt("")}
                              className="h-9 text-xs text-gray-500"
                            >
                              Xóa prompt
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleGenerateAi("vi_only")}
                            disabled={isGeneratingAi}
                            className="h-9 border-purple-300 bg-white text-purple-800 hover:bg-purple-50 font-semibold gap-1.5 px-3"
                          >
                            {generatingAiMode === "vi_only" ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5" />
                            )}
                            Tạo SEO VI
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleGenerateAi("en_only")}
                            disabled={isGeneratingAi}
                            className="h-9 border-[#2D4A3E]/35 bg-white text-[#2D4A3E] hover:bg-[#2D4A3E]/5 font-semibold gap-1.5 px-3"
                          >
                            {generatingAiMode === "en_only" ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5" />
                            )}
                            Tạo SEO EN
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => handleGenerateAi("both")}
                            disabled={isGeneratingAi}
                            className="h-9 bg-purple-600 hover:bg-purple-700 text-white font-semibold gap-1.5 px-4 shadow-sm"
                          >
                            {generatingAiMode === "both" ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Đang tạo VI + EN...
                              </>
                            ) : (
                              <>
                                <Sparkles className="h-3.5 w-3.5" />
                                Tạo VI + EN
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    </div>

                    <Tabs
                      value={seoTab}
                      onValueChange={(v) => setSeoTab(v === "en" ? "en" : "vi")}
                      className="space-y-4"
                    >
                      <TabsList className="grid w-full max-w-sm grid-cols-2 bg-stone-100 p-1">
                        <TabsTrigger
                          value="vi"
                          className="gap-1.5 text-xs font-semibold data-[state=active]:bg-white data-[state=active]:text-purple-900"
                        >
                          Tiếng Việt
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-0.5 text-[10px] font-bold",
                              hasViDraft
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-stone-200 text-stone-500",
                            )}
                          >
                            {hasViDraft ? "Đã có" : "Trống"}
                          </span>
                        </TabsTrigger>
                        <TabsTrigger
                          value="en"
                          className="gap-1.5 text-xs font-semibold data-[state=active]:bg-white data-[state=active]:text-[#2D4A3E]"
                        >
                          English
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-0.5 text-[10px] font-bold",
                              hasEnDraft
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-amber-100 text-amber-800",
                            )}
                          >
                            {hasEnDraft ? "Đã có" : "Chưa có"}
                          </span>
                        </TabsTrigger>
                      </TabsList>

                      <TabsContent value="vi" className="mt-0 space-y-4">
                        <div className="grid grid-cols-1 gap-4">
                          <FormField
                            control={form.control}
                            name="seoTitle"
                            render={({ field }) => (
                              <FormItem>
                                <div className="flex items-center justify-between gap-2">
                                  <FormLabel className="text-purple-900 font-semibold">
                                    Tiêu đề bài đăng (B2C / SEO Title)
                                  </FormLabel>
                                  <span
                                    className={cn(
                                      "text-[11px] font-medium",
                                      watchedSeoTitle.length > 65
                                        ? "text-amber-600"
                                        : "text-muted-foreground",
                                    )}
                                  >
                                    {watchedSeoTitle.length} / 65 ký tự
                                  </span>
                                </div>
                                <FormControl>
                                  <Input
                                    placeholder="VD: Cho thuê căn hộ Studio 40m² full đồ tại Tây Hồ..."
                                    className="bg-white font-medium"
                                    {...field}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="seoDescription"
                            render={({ field }) => (
                              <FormItem>
                                <div className="flex items-center justify-between gap-2">
                                  <FormLabel className="text-purple-900 font-semibold">
                                    Mô tả ngắn SEO (Meta Description)
                                  </FormLabel>
                                  <span
                                    className={cn(
                                      "text-[11px] font-medium",
                                      watchedSeoDesc.length > 160
                                        ? "text-amber-600"
                                        : "text-muted-foreground",
                                    )}
                                  >
                                    {watchedSeoDesc.length} / 160 ký tự
                                  </span>
                                </div>
                                <FormControl>
                                  <Textarea
                                    placeholder="Đoạn mô tả ngắn 2-3 câu hiển thị trên kết quả tìm kiếm..."
                                    className="bg-white min-h-[68px] text-sm"
                                    {...field}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="listingSummary"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-purple-900 font-semibold">
                                  Nội dung chi tiết bài đăng (Markdown)
                                </FormLabel>
                                <FormControl>
                                  <Textarea
                                    placeholder="Nội dung bài viết do AI tạo sẽ hiển thị tại đây. Bạn có thể tự do chỉnh sửa..."
                                    className="min-h-[240px] md:min-h-[280px] text-sm bg-white"
                                    {...field}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="highlights"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-purple-900 font-semibold">
                                  Điểm nổi bật (mỗi dòng 1 ý)
                                </FormLabel>
                                <FormControl>
                                  <Textarea
                                    placeholder="Ban công thoáng sáng tự nhiên&#10;Full nội thất cao cấp vào ở ngay&#10;..."
                                    className="bg-white min-h-[100px] text-sm"
                                    {...field}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                      </TabsContent>

                      <TabsContent value="en" className="mt-0 space-y-4">
                        <div className="grid grid-cols-1 gap-4">
                          <FormField
                            control={form.control}
                            name="seoTitleEn"
                            render={({ field }) => (
                              <FormItem>
                                <div className="flex items-center justify-between gap-2">
                                  <FormLabel className="text-[#2D4A3E] font-semibold">
                                    Listing Title (English SEO Title)
                                  </FormLabel>
                                  <span
                                    className={cn(
                                      "text-[11px] font-medium",
                                      watchedSeoTitleEn.length > 68
                                        ? "text-amber-600"
                                        : "text-muted-foreground",
                                    )}
                                  >
                                    {watchedSeoTitleEn.length} / 68 chars
                                  </span>
                                </div>
                                <FormControl>
                                  <Input
                                    placeholder="e.g. Modern Studio for Rent in Tay Ho — 40m²..."
                                    className="bg-white font-medium"
                                    {...field}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="seoDescriptionEn"
                            render={({ field }) => (
                              <FormItem>
                                <div className="flex items-center justify-between gap-2">
                                  <FormLabel className="text-[#2D4A3E] font-semibold">
                                    Meta Description (English)
                                  </FormLabel>
                                  <span
                                    className={cn(
                                      "text-[11px] font-medium",
                                      watchedSeoDescEn.length > 160
                                        ? "text-amber-600"
                                        : "text-muted-foreground",
                                    )}
                                  >
                                    {watchedSeoDescEn.length} / 160 chars
                                  </span>
                                </div>
                                <FormControl>
                                  <Textarea
                                    placeholder="Short 2-sentence English SEO description for search results..."
                                    className="bg-white min-h-[68px] text-sm"
                                    {...field}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="listingSummaryEn"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-[#2D4A3E] font-semibold">
                                  Full Listing Description (English Markdown)
                                </FormLabel>
                                <FormControl>
                                  <Textarea
                                    placeholder="English listing description generated by AI will appear here. You can edit freely..."
                                    className="min-h-[240px] md:min-h-[280px] text-sm bg-white"
                                    {...field}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="highlightsEn"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-[#2D4A3E] font-semibold">
                                  Key Highlights (one per line)
                                </FormLabel>
                                <FormControl>
                                  <Textarea
                                    placeholder="Bright balcony with natural light&#10;Fully furnished, move-in ready&#10;..."
                                    className="bg-white min-h-[100px] text-sm"
                                    {...field}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                      </TabsContent>
                    </Tabs>
                  </CardContent>
                )}
              </Card>
            )}

            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base font-bold text-gray-900">
                    <ImageIcon className="h-4 w-4 text-[#cda533]" />
                    Hình ảnh căn hộ *
                  </CardTitle>
                  <Badge variant="secondary" className="text-xs font-semibold">
                    {previewItems.length} / {MAX_APARTMENT_IMAGES} ảnh
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <FormField
                  control={form.control}
                  name="imageUrls"
                  render={() => (
                    <FormItem>
                      <FormControl>
                        <div
                          className={cn(
                            "relative flex min-h-[170px] w-full cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 bg-gray-50/50 p-5 text-center transition-colors hover:border-[#cda533] hover:bg-amber-50/30",
                            isDragging && "border-[#cda533] bg-amber-50/60",
                          )}
                          onClick={() => fileInputRef.current?.click()}
                          onDragOver={handleDragOver}
                          onDragLeave={handleDragLeave}
                          onDrop={handleDrop}
                        >
                          <Upload className="mb-3 h-8 w-8 text-[#cda533]" />
                          <p className="text-sm font-semibold text-gray-800">
                            Kéo thả ảnh vào đây hoặc bấm để chọn từ thiết bị
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Tự động nén ảnh nhẹ · Hỗ trợ JPG, PNG, WebP, HEIC · Kéo ảnh để đổi vị trí (ảnh #1 là ảnh bìa)
                          </p>
                          <Input
                            type="file"
                            ref={fileInputRef}
                            multiple
                            onChange={handleFileChange}
                            onClick={(e) => e.stopPropagation()}
                            accept={ACCEPTED_IMAGE_TYPES.join(",")}
                            className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
                          />
                        </div>
                      </FormControl>
                      <DndContext
                        sensors={sensors}
                        collisionDetection={closestCenter}
                        onDragEnd={handleDragEnd}
                      >
                        <SortableContext
                          items={sortableIds}
                          strategy={rectSortingStrategy}
                        >
                          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 touch-none select-none">
                            {previewItems.map((item, index) => (
                              <SortableImage
                                key={item.id}
                                id={item.id}
                                src={item.src}
                                index={index}
                                removeImage={removeImage}
                              />
                            ))}
                          </div>
                        </SortableContext>
                      </DndContext>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>
          </div>

          <div className="space-y-6 lg:col-span-4 lg:sticky lg:top-20">
            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-4">
                <CardTitle className="text-base font-bold text-gray-900">
                  {mode === "admin"
                    ? "Trạng thái & Đặc trưng"
                    : "Trạng thái phòng"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Trạng thái phòng *</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value || undefined}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Chọn trạng thái" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="available">Còn trống</SelectItem>
                          <SelectItem value="rented">Tạm hết</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {mode === "admin" && (
                  <FormField
                    control={form.control}
                    name="tags"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Tag nổi bật</FormLabel>
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          {[
                            {
                              id: "pet_friendly",
                              label: "Pet Friendly",
                              icon: Dog,
                            },
                            {
                              id: "lake_view",
                              label: "Lake View",
                              icon: Waves,
                            },
                          ].map((item) => {
                            const isChecked = field.value?.includes(
                              item.id as FeatureTag,
                            );
                            const IconComp = item.icon;
                            return (
                              <label
                                key={item.id}
                                className={cn(
                                  "flex items-center justify-between p-2.5 rounded-lg border cursor-pointer transition-all select-none",
                                  isChecked
                                    ? "border-[#cda533] bg-amber-50/70 text-amber-950 font-semibold"
                                    : "bg-white border-gray-200 text-muted-foreground hover:bg-gray-50",
                                )}
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <IconComp className="h-4 w-4 shrink-0" />
                                  <span className="text-xs truncate">{item.label}</span>
                                </div>
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 rounded accent-[#cda533]"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    const currentTags = field.value || [];
                                    if (e.target.checked) {
                                      field.onChange([...currentTags, item.id]);
                                    } else {
                                      field.onChange(
                                        currentTags.filter(
                                          (t) => t !== item.id,
                                        ),
                                      );
                                    }
                                  }}
                                />
                              </label>
                            );
                          })}
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
              </CardContent>
            </Card>

            {mode === "admin" && (
              <Card className="border-gray-200 shadow-sm">
                <CardHeader className="pb-4">
                  <CardTitle className="flex items-center gap-2 text-base font-bold text-gray-900">
                    <ShieldCheck className="h-4 w-4 text-[#cda533]" />
                    Thông tin nội bộ &amp; Liên hệ
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="sourceCode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Mã nguồn nội bộ (ID) *</FormLabel>
                        <FormControl>
                          <Input placeholder="VD: TH0012" {...field} />
                        </FormControl>
                        {hasHyphenSourceCode(field.value) && (
                          <FormDescription className="text-xs">
                            Khách sẽ thấy mã tin HR theo số thứ tự; mã nguồn này chỉ hiện cho CTV &amp; Admin.
                          </FormDescription>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="address"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Địa chỉ chính xác *</FormLabel>
                        <FormControl>
                          <Textarea
                            rows={2}
                            placeholder="Số nhà, ngõ, phố, quận (chỉ hiện cho CTV/Admin/CTV dẫn khách)..."
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="space-y-2">
                    <label
                      htmlFor="apartment-manual-geo"
                      className="flex items-center gap-1.5 text-sm font-medium leading-none text-gray-900"
                    >
                      <MapPin className="h-3.5 w-3.5 text-[#2D4A3E]" />
                      Tọa độ bản đồ (Google Maps)
                    </label>
                    <Input
                      id="apartment-manual-geo"
                      value={geoInput}
                      onChange={(e) => {
                        setGeoInput(e.target.value);
                        setGeoDirty(true);
                      }}
                      placeholder="Dán tọa độ hoặc link Google Maps (tùy chọn, không tốn API)"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Chuột phải lên vị trí trên Google Maps → bấm vào số tọa độ để copy rồi dán vào đây.
                    </p>
                    {parsedGeo?.ok && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
                        <span className="font-medium tabular-nums">
                          Lat: {parsedGeo.lat} · Lng: {parsedGeo.lng}
                        </span>
                        <a
                          href={`https://www.google.com/maps?q=${parsedGeo.lat},${parsedGeo.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-emerald-900 underline-offset-2 hover:underline"
                        >
                          Kiểm tra trên Google Maps
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    )}
                    {parsedGeo && !parsedGeo.ok && geoInput.trim() && (
                      <p className="text-xs font-medium text-red-600">{parsedGeo.error}</p>
                    )}
                  </div>
                  <FormField
                    control={form.control}
                    name="landlordPhoneNumber"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Số liên hệ hiển thị *</FormLabel>
                        <FormControl>
                          <MultiPhoneInput
                            value={field.value || ""}
                            onChange={field.onChange}
                            placeholder="VD: 0812442111"
                            addButtonLabel="Thêm số liên lạc"
                            ariaLabelPrefix="Số liên hệ hiển thị"
                          />
                        </FormControl>
                        <FormDescription className="text-[11px]">
                          Có thể thêm nhiều số (tối đa 5 số) hoặc dán nhiều số ngăn cách bởi dấu phẩy.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {apartment?.landlordId ? (
                    <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs text-stone-600">
                      <p className="flex items-center gap-1.5 font-semibold text-stone-800">
                        <FileSpreadsheet className="h-3.5 w-3.5 text-stone-500" />
                        Bảng hàng nội bộ (đã khóa)
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed">
                        Tin do chủ nhà tự nộp không hỗ trợ gắn đường dẫn Bảng hàng nội bộ để tránh rò rỉ dữ liệu nguồn.
                      </p>
                    </div>
                  ) : (
                    <FormField
                      control={form.control}
                      name="inventorySheetUrl"
                      render={({ field }) => {
                        const safeSheetUrl = getSafeInventorySheetUrl(field.value);
                        return (
                          <FormItem>
                            <div className="flex items-center justify-between gap-2">
                              <FormLabel className="flex items-center gap-1.5">
                                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                                Bảng hàng (Google Sheets / Drive)
                              </FormLabel>
                              {safeSheetUrl && (
                                <a
                                  href={safeSheetUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
                                >
                                  Mở {getInventorySheetDisplayLabel(safeSheetUrl)}
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                            <FormControl>
                              <Input
                                type="url"
                                placeholder="https://docs.google.com/spreadsheets/d/..."
                                {...field}
                                value={field.value || ""}
                              />
                            </FormControl>
                            <FormDescription className="text-[11px]">
                              Tùy chọn. Chỉ Admin, Giám đốc và CTV dẫn khách thấy; ẩn tuyệt đối khỏi CTV thường, chủ nhà và khách.
                            </FormDescription>
                            <FormMessage />
                          </FormItem>
                        );
                      }}
                    />
                  )}
                  <LandlordContact
                    id={apartment?.id}
                    editable
                    draftValue={actualLandlordPhone}
                    onDraftChange={setActualLandlordPhone}
                  />
                </CardContent>
              </Card>
            )}

            {mode === "landlord" && (
              <Card className="border-gray-200 shadow-sm">
                <CardHeader className="pb-4">
                  <CardTitle className="text-base font-bold text-gray-900">
                    Thông tin liên hệ
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="contactPhone"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Số điện thoại liên hệ *</FormLabel>
                        <FormControl>
                          <MultiPhoneInput
                            value={field.value || ""}
                            onChange={field.onChange}
                            placeholder="VD: 09xxxxxxxx"
                            addButtonLabel="Thêm số liên lạc"
                            ariaLabelPrefix="Số điện thoại liên hệ"
                          />
                        </FormControl>
                        <FormDescription className="text-[11px]">
                          Có thể thêm nhiều số liên lạc (tối đa 5 số) để admin dễ liên hệ hơn.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>
            )}

            <Card className="border-gray-200 bg-white shadow-sm">
              <CardContent className="p-4 space-y-2.5">
                <Button
                  type="submit"
                  onClick={() => {
                    publishAndNextRef.current = false;
                  }}
                  disabled={isSubmitting || isProcessingImages || isCheckingDuplicates}
                  className="w-full h-11 bg-[#cda533] hover:bg-[#b88e22] text-white font-bold text-sm shadow-sm"
                >
                  {(isSubmitting || isProcessingImages || isCheckingDuplicates) ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                  )}
                  {isProcessingImages
                    ? "Đang nén ảnh..."
                    : isCheckingDuplicates
                      ? "Đang kiểm tra trùng lặp..."
                      : isSubmitting
                        ? "Đang lưu dữ liệu..."
                        : mode === "landlord"
                          ? apartment
                            ? "Lưu thay đổi"
                            : "Gửi tin đăng"
                          : apartment
                            ? "Lưu thay đổi căn hộ"
                            : showPublishAndNext
                              ? "Lưu & Đăng (về Hộp thư)"
                              : "Đăng căn hộ mới"}
                </Button>
                {!apartment && mode === "admin" && showPublishAndNext && (
                  <Button
                    type="button"
                    disabled={isSubmitting || isProcessingImages || isCheckingDuplicates}
                    onClick={() => {
                      publishAndNextRef.current = true;
                      void form.handleSubmit(onSubmit, (errors) => {
                        publishAndNextRef.current = false;
                        onInvalid(errors);
                      })();
                    }}
                    className="w-full h-10 bg-stone-900 hover:bg-stone-800 text-white font-semibold text-xs shadow-sm"
                  >
                    {isSubmitting && publishAndNextRef.current ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowRight className="mr-1.5 h-4 w-4 text-[#cda533]" />
                    )}
                    Đăng &amp; Mở nháp tiếp theo
                  </Button>
                )}
                {onCancel ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSubmitting || cancelBusy}
                    onClick={() => void onCancel()}
                    className="w-full h-10"
                  >
                    {cancelBusy ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    ) : null}
                    {cancelLabel || "Hủy bỏ"}
                  </Button>
                ) : (
                  <Button variant="outline" asChild className="w-full h-10">
                    <Link
                      href={
                        mode === "landlord"
                          ? "/profile/apartments"
                          : `/${ADMIN_PATH}/apartments`
                      }
                    >
                      Hủy bỏ
                    </Link>
                  </Button>
                )}
                {onDismissAndNext && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={isSubmitting || cancelBusy}
                    onClick={() => void onDismissAndNext()}
                    className="w-full h-8 text-xs text-stone-500 hover:bg-rose-50 hover:text-rose-700"
                  >
                    Đánh dấu bỏ qua &amp; Mở nháp tiếp →
                  </Button>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </form>

      <DuplicateConfirmDialog
        open={duplicateDialogOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isSubmitting) {
            publishAndNextRef.current = false;
          }
          setDuplicateDialogOpen(nextOpen);
        }}
        matches={duplicateMatches}
        candidateSummary={
          pendingSubmitValues
            ? {
                title: pendingSubmitValues.title,
                address: pendingSubmitValues.address,
                district: pendingSubmitValues.district,
                roomType: pendingSubmitValues.roomType,
                price: pendingSubmitValues.price,
                area: pendingSubmitValues.area,
                sourceCode:
                  mode === "landlord" ? undefined : pendingSubmitValues.sourceCode,
                landlordPhoneNumber:
                  mode === "landlord"
                    ? undefined
                    : normalizePhoneListString(
                        pendingSubmitValues.landlordPhoneNumber,
                      ) || pendingSubmitValues.landlordPhoneNumber,
                imageUrls: previewItems.map((it) => it.src).filter(Boolean),
                details: pendingSubmitValues.details,
                commission:
                  mode === "landlord" ? undefined : pendingSubmitValues.commission,
                electricityFee: pendingSubmitValues.electricityFee,
                waterFee: pendingSubmitValues.waterFee,
                internetFee: pendingSubmitValues.internetFee,
                serviceFees: pendingSubmitValues.serviceFees,
                deposit: pendingSubmitValues.deposit,
                minimumLease: pendingSubmitValues.minimumLease,
              }
            : undefined
        }
        isAdmin={isAdminRole}
        isSaving={isSubmitting}
        confirmLabel={
          mode === "landlord"
            ? apartment
              ? "Vẫn lưu thay đổi"
              : "Vẫn gửi tin đăng"
            : apartment
              ? "Vẫn lưu thay đổi"
              : "Vẫn đăng căn hộ mới"
        }
        onConfirmSave={handleConfirmSaveDespiteDuplicates}
      />
    </Form>
  );
}
