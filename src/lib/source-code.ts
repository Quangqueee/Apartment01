import type { UserRole } from "@/lib/rbac";

export const MASKED_SOURCE_CODE = "888";

/** A persisted, monotonic number is the only public listing reference. */
export function getPublicListingCode(_apartmentId: string, publicNumber?: number | null): string {
  if (Number.isSafeInteger(publicNumber) && (publicNumber as number) > 0) {
    return `HR-${String(publicNumber).padStart(6, "0")}`;
  }
  return "Chưa cấp mã";
}

/** Compact label for screens and notifications. Keep the full code for lookup and storage. */
export function getReadableListingCode(code: string | null | undefined): string {
  const value = (code || "").trim();
  const match = /^HR-([A-Za-z0-9_-]{16,128})$/i.exec(value);
  if (!match) return value;
  const id = match[1];
  return `HR-${id.slice(0, 5).toUpperCase()}-${id.slice(-5).toUpperCase()}`;
}

export function hasHyphenSourceCode(code: string | null | undefined): boolean {
  return Boolean(code?.includes("-"));
}

/** Safe filename-friendly public code for image/ZIP downloads (never leaks internal sourceCode). */
export function getDownloadListingCode(
  apartmentId?: string | null,
  publicNumber?: number | null,
): string {
  const pub = getPublicListingCode(apartmentId || "", publicNumber);
  if (pub && pub !== "Chưa cấp mã") return pub;
  const cleanId = (apartmentId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 6).toUpperCase();
  return cleanId ? `HR-${cleanId}` : "can-ho";
}

export function canViewInternalSourceCode(
  role: UserRole | string | null | undefined,
): boolean {
  return role === "admin" || role === "director" || role === "agent";
}

export function getDisplaySourceCode(
  code: string | null | undefined,
  role?: UserRole | string | null,
  apartmentId?: string,
  publicNumber?: number | null,
): string {
  const sourceCode = (code || "").trim();
  if (canViewInternalSourceCode(role)) return sourceCode || apartmentId || "";
  if (apartmentId) return getPublicListingCode(apartmentId, publicNumber);
  if (!sourceCode) return "";
  if (hasHyphenSourceCode(sourceCode)) return MASKED_SOURCE_CODE;
  return sourceCode;
}
