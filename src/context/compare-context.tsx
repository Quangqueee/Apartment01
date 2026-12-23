"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Apartment } from "@/lib/types";
import { sanitizePublicPricingBreakdown } from "@/lib/public-fee-display";
import { useToast } from "@/hooks/use-toast";
import { trackEvent } from "@/lib/analytics";

export const MAX_COMPARE_APARTMENTS = 4;
export const MAX_PROPOSAL_CART_APARTMENTS = 8;
export const MAX_VIEWING_CART_APARTMENTS = 99;
export const MAX_VIEWING_BOOKING_SELECT = 4;

const STORAGE_KEY = "hr_compare_apartments_v1";
const PROPOSAL_CART_STORAGE_KEY = "hr_proposal_cart_v1";
const VIEWING_CART_STORAGE_KEY = "hr_viewing_cart_v1";

export type CompareApartmentSnapshot = Pick<
  Apartment,
  | "id"
  | "title"
  | "sourceCode"
  | "publicNumber"
  | "category"
  | "roomType"
  | "area"
  | "district"
  | "price"
  | "commission"
  | "imageUrls"
  | "status"
  | "tags"
  | "electricityFee"
  | "waterFee"
  | "internetFee"
  | "serviceFees"
  | "pricingBreakdown"
  | "deposit"
  | "minimumLease"
  | "availabilityCheckedAt"
  | "aiContent"
  | "createdAt"
  | "updatedAt"
>;

function toSnapshot(
  apartment: Apartment | CompareApartmentSnapshot,
): CompareApartmentSnapshot {
  return {
    id: apartment.id,
    title: apartment.title,
    sourceCode: apartment.sourceCode,
    publicNumber: apartment.publicNumber,
    category: apartment.category,
    roomType: apartment.roomType,
    area: apartment.area,
    district: apartment.district,
    price: apartment.price,
    commission: apartment.commission,
    imageUrls: Array.isArray(apartment.imageUrls)
      ? apartment.imageUrls.slice(0, 3)
      : [],
    status: apartment.status,
    tags: apartment.tags || [],
    electricityFee: apartment.electricityFee,
    waterFee: apartment.waterFee,
    internetFee: apartment.internetFee,
    serviceFees: apartment.serviceFees,
    pricingBreakdown: sanitizePublicPricingBreakdown(apartment.pricingBreakdown) as
      | Apartment["pricingBreakdown"]
      | null,
    deposit: apartment.deposit,
    minimumLease: apartment.minimumLease,
    availabilityCheckedAt: apartment.availabilityCheckedAt,
    aiContent: apartment.aiContent
      ? {
          seoTitle: apartment.aiContent.seoTitle,
          highlights: apartment.aiContent.highlights?.slice(0, 6),
          ...(apartment.aiContent.en
            ? {
                en: {
                  seoTitle: apartment.aiContent.en.seoTitle,
                  highlights: apartment.aiContent.en.highlights?.slice(0, 6),
                },
              }
            : {}),
        }
      : null,
    createdAt: apartment.createdAt,
    updatedAt: apartment.updatedAt,
  };
}

/**
 * Snapshot siêu nhẹ dành riêng cho Giỏ xem nhà (lưu tới 99 căn hoàn toàn trên localStorage,
 * 0 lượt Firestore read/write khi khách lướt & thêm căn).
 */
function toLiteViewingSnapshot(
  apartment: Apartment | CompareApartmentSnapshot,
): CompareApartmentSnapshot {
  return {
    id: apartment.id,
    title: apartment.title,
    sourceCode: "",
    publicNumber: apartment.publicNumber,
    category: apartment.category,
    roomType: apartment.roomType,
    area: apartment.area,
    district: apartment.district,
    price: apartment.price,
    imageUrls: Array.isArray(apartment.imageUrls)
      ? apartment.imageUrls.slice(0, 1)
      : [],
    status: apartment.status,
    aiContent: apartment.aiContent?.seoTitle
      ? { seoTitle: apartment.aiContent.seoTitle }
      : null,
    createdAt: apartment.createdAt,
    updatedAt: apartment.updatedAt,
  };
}

interface CompareContextValue {
  items: CompareApartmentSnapshot[];
  ids: string[];
  maxItems: number;
  isCompared: (apartmentId: string) => boolean;
  toggleCompare: (apartment: Apartment | CompareApartmentSnapshot) => void;
  removeCompare: (apartmentId: string) => void;
  clearCompare: () => void;
  // Giỏ đề xuất riêng cho CTV/Admin/Giám đốc (tối đa 8 căn)
  proposalItems: CompareApartmentSnapshot[];
  proposalIds: string[];
  maxProposalItems: number;
  isInProposalCart: (apartmentId: string) => boolean;
  toggleProposalCart: (apartment: Apartment | CompareApartmentSnapshot) => void;
  removeFromProposalCart: (apartmentId: string) => void;
  clearProposalCart: () => void;
  // Giỏ xem nhà riêng cho khách thuê (lưu tối đa 99 căn trên client; chọn tối đa 4 căn/lượt xem)
  viewingCartItems: CompareApartmentSnapshot[];
  viewingCartIds: string[];
  maxViewingCartItems: number;
  maxViewingBookingSelect: number;
  isInViewingCart: (apartmentId: string) => boolean;
  toggleViewingCart: (apartment: Apartment | CompareApartmentSnapshot) => void;
  addManyToViewingCart: (
    apartments: (Apartment | CompareApartmentSnapshot)[],
  ) => void;
  removeFromViewingCart: (apartmentId: string) => void;
  removeManyFromViewingCart: (apartmentIds: string[]) => void;
  clearViewingCart: () => void;
}

const CompareContext = createContext<CompareContextValue>({
  items: [],
  ids: [],
  maxItems: MAX_COMPARE_APARTMENTS,
  isCompared: () => false,
  toggleCompare: () => {},
  removeCompare: () => {},
  clearCompare: () => {},
  proposalItems: [],
  proposalIds: [],
  maxProposalItems: MAX_PROPOSAL_CART_APARTMENTS,
  isInProposalCart: () => false,
  toggleProposalCart: () => {},
  removeFromProposalCart: () => {},
  clearProposalCart: () => {},
  viewingCartItems: [],
  viewingCartIds: [],
  maxViewingCartItems: MAX_VIEWING_CART_APARTMENTS,
  maxViewingBookingSelect: MAX_VIEWING_BOOKING_SELECT,
  isInViewingCart: () => false,
  toggleViewingCart: () => {},
  addManyToViewingCart: () => {},
  removeFromViewingCart: () => {},
  removeManyFromViewingCart: () => {},
  clearViewingCart: () => {},
});

export function CompareProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CompareApartmentSnapshot[]>([]);
  const [proposalItems, setProposalItems] = useState<
    CompareApartmentSnapshot[]
  >([]);
  const [viewingCartItems, setViewingCartItems] = useState<
    CompareApartmentSnapshot[]
  >([]);
  const [hydrated, setHydrated] = useState(false);
  const { toast } = useToast();

  // Dùng ref để kiểm tra giới hạn & gọi toast BÊN NGOÀI state updater (tránh lỗi React render Toaster)
  const itemsRef = useRef<CompareApartmentSnapshot[]>(items);
  const proposalRef = useRef<CompareApartmentSnapshot[]>(proposalItems);
  const viewingRef = useRef<CompareApartmentSnapshot[]>(viewingCartItems);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => {
    proposalRef.current = proposalItems;
  }, [proposalItems]);
  useEffect(() => {
    viewingRef.current = viewingCartItems;
  }, [viewingCartItems]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const next = parsed
            .filter((item) => item && typeof item.id === "string")
            .slice(0, MAX_COMPARE_APARTMENTS);
          itemsRef.current = next;
          setItems(next);
        }
      }
      const rawProposal = window.localStorage.getItem(PROPOSAL_CART_STORAGE_KEY);
      if (rawProposal) {
        const parsedProposal = JSON.parse(rawProposal);
        if (Array.isArray(parsedProposal)) {
          const next = parsedProposal
            .filter((item) => item && typeof item.id === "string")
            .slice(0, MAX_PROPOSAL_CART_APARTMENTS);
          proposalRef.current = next;
          setProposalItems(next);
        }
      }
      const rawViewing = window.localStorage.getItem(VIEWING_CART_STORAGE_KEY);
      if (rawViewing) {
        const parsedViewing = JSON.parse(rawViewing);
        if (Array.isArray(parsedViewing)) {
          const next = parsedViewing
            .filter((item) => item && typeof item.id === "string")
            .slice(0, MAX_VIEWING_CART_APARTMENTS);
          viewingRef.current = next;
          setViewingCartItems(next);
        }
      }
    } catch {
      // ignore storage errors
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // ignore quota/private mode errors
    }
  }, [items, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(
        PROPOSAL_CART_STORAGE_KEY,
        JSON.stringify(proposalItems),
      );
    } catch {
      // ignore quota/private mode errors
    }
  }, [proposalItems, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(
        VIEWING_CART_STORAGE_KEY,
        JSON.stringify(viewingCartItems),
      );
    } catch {
      // ignore quota/private mode errors
    }
  }, [viewingCartItems, hydrated]);

  const ids = useMemo(() => items.map((item) => item.id), [items]);
  const proposalIds = useMemo(
    () => proposalItems.map((item) => item.id),
    [proposalItems],
  );
  const viewingCartIds = useMemo(
    () => viewingCartItems.map((item) => item.id),
    [viewingCartItems],
  );

  const isCompared = useCallback(
    (apartmentId: string) => items.some((item) => item.id === apartmentId),
    [items],
  );

  const isInProposalCart = useCallback(
    (apartmentId: string) =>
      proposalItems.some((item) => item.id === apartmentId),
    [proposalItems],
  );

  const isInViewingCart = useCallback(
    (apartmentId: string) =>
      viewingCartItems.some((item) => item.id === apartmentId),
    [viewingCartItems],
  );

  const toggleCompare = useCallback(
    (apartment: Apartment | CompareApartmentSnapshot) => {
      const current = itemsRef.current;
      const exists = current.some((item) => item.id === apartment.id);
      if (exists) {
        const next = current.filter((item) => item.id !== apartment.id);
        itemsRef.current = next;
        setItems(next);
        return;
      }
      if (current.length >= MAX_COMPARE_APARTMENTS) {
        toast({
          title: `Tối đa ${MAX_COMPARE_APARTMENTS} bất động sản`,
          description:
            "Hãy bỏ chọn bớt 1 căn trong danh sách so sánh trước khi thêm căn mới.",
        });
        return;
      }
      const next = [...current, toSnapshot(apartment)];
      itemsRef.current = next;
      setItems(next);
    },
    [toast],
  );

  const removeCompare = useCallback((apartmentId: string) => {
    setItems((prev) => {
      const next = prev.filter((item) => item.id !== apartmentId);
      itemsRef.current = next;
      return next;
    });
  }, []);

  const clearCompare = useCallback(() => {
    itemsRef.current = [];
    setItems([]);
  }, []);

  const toggleProposalCart = useCallback(
    (apartment: Apartment | CompareApartmentSnapshot) => {
      const current = proposalRef.current;
      const exists = current.some((item) => item.id === apartment.id);
      if (exists) {
        const next = current.filter((item) => item.id !== apartment.id);
        proposalRef.current = next;
        setProposalItems(next);
        return;
      }
      if (current.length >= MAX_PROPOSAL_CART_APARTMENTS) {
        toast({
          title: `Giỏ đề xuất tối đa ${MAX_PROPOSAL_CART_APARTMENTS} căn`,
          description:
            "Hãy bỏ bớt 1 căn trong giỏ đề xuất trước khi thêm căn mới.",
        });
        return;
      }
      const next = [...current, toSnapshot(apartment)];
      proposalRef.current = next;
      setProposalItems(next);
    },
    [toast],
  );

  const removeFromProposalCart = useCallback((apartmentId: string) => {
    setProposalItems((prev) => {
      const next = prev.filter((item) => item.id !== apartmentId);
      proposalRef.current = next;
      return next;
    });
  }, []);

  const clearProposalCart = useCallback(() => {
    proposalRef.current = [];
    setProposalItems([]);
  }, []);

  const toggleViewingCart = useCallback(
    (apartment: Apartment | CompareApartmentSnapshot) => {
      const current = viewingRef.current;
      const exists = current.some((item) => item.id === apartment.id);
      if (exists) {
        const next = current.filter((item) => item.id !== apartment.id);
        viewingRef.current = next;
        setViewingCartItems(next);
        toast({
          title: "Đã bỏ khỏi Giỏ xem nhà",
        });
        return;
      }
      if (current.length >= MAX_VIEWING_CART_APARTMENTS) {
        toast({
          title: `Giỏ xem nhà đã đầy (${MAX_VIEWING_CART_APARTMENTS} căn)`,
          description:
            "Hãy bỏ bớt căn cũ trong giỏ xem nhà trước khi thêm căn mới.",
        });
        return;
      }
      const next = [toLiteViewingSnapshot(apartment), ...current];
      viewingRef.current = next;
      setViewingCartItems(next);
      trackEvent("add_to_viewing_cart", {
        apartment_id: apartment.id,
        public_number: apartment.publicNumber,
        district: apartment.district,
        price: apartment.price,
        cart_size: next.length,
      });
      toast({
        title: "Đã thêm vào Giỏ xem nhà",
        description: `Hiện có ${next.length} căn trong giỏ. Chọn tối đa ${MAX_VIEWING_BOOKING_SELECT} căn/lượt để đặt lịch xem.`,
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
    },
    [toast],
  );

  const addManyToViewingCart = useCallback(
    (apartments: (Apartment | CompareApartmentSnapshot)[]) => {
      const current = viewingRef.current;
      const next = [...current];
      for (const apt of apartments) {
        if (next.length >= MAX_VIEWING_CART_APARTMENTS) break;
        if (!next.some((item) => item.id === apt.id)) {
          next.unshift(toLiteViewingSnapshot(apt));
        }
      }
      viewingRef.current = next;
      setViewingCartItems(next);
    },
    [],
  );

  const removeFromViewingCart = useCallback((apartmentId: string) => {
    setViewingCartItems((prev) => {
      const next = prev.filter((item) => item.id !== apartmentId);
      viewingRef.current = next;
      return next;
    });
  }, []);

  const removeManyFromViewingCart = useCallback((apartmentIds: string[]) => {
    const idSet = new Set(apartmentIds);
    setViewingCartItems((prev) => {
      const next = prev.filter((item) => !idSet.has(item.id));
      viewingRef.current = next;
      return next;
    });
  }, []);

  const clearViewingCart = useCallback(() => {
    viewingRef.current = [];
    setViewingCartItems([]);
  }, []);

  const value = useMemo(
    () => ({
      items,
      ids,
      maxItems: MAX_COMPARE_APARTMENTS,
      isCompared,
      toggleCompare,
      removeCompare,
      clearCompare,
      proposalItems,
      proposalIds,
      maxProposalItems: MAX_PROPOSAL_CART_APARTMENTS,
      isInProposalCart,
      toggleProposalCart,
      removeFromProposalCart,
      clearProposalCart,
      viewingCartItems,
      viewingCartIds,
      maxViewingCartItems: MAX_VIEWING_CART_APARTMENTS,
      maxViewingBookingSelect: MAX_VIEWING_BOOKING_SELECT,
      isInViewingCart,
      toggleViewingCart,
      addManyToViewingCart,
      removeFromViewingCart,
      removeManyFromViewingCart,
      clearViewingCart,
    }),
    [
      items,
      ids,
      isCompared,
      toggleCompare,
      removeCompare,
      clearCompare,
      proposalItems,
      proposalIds,
      isInProposalCart,
      toggleProposalCart,
      removeFromProposalCart,
      clearProposalCart,
      viewingCartItems,
      viewingCartIds,
      isInViewingCart,
      toggleViewingCart,
      addManyToViewingCart,
      removeFromViewingCart,
      removeManyFromViewingCart,
      clearViewingCart,
    ],
  );

  return (
    <CompareContext.Provider value={value}>{children}</CompareContext.Provider>
  );
}

export function useCompare() {
  return useContext(CompareContext);
}
