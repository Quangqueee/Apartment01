import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/firebase/admin-init";

export type StaffOrMemberRole =
  | "director"
  | "admin"
  | "agent"
  | "collaborator"
  | "landlord"
  | "user";

const VALID_ROLES = new Set<StaffOrMemberRole>([
  "director",
  "admin",
  "agent",
  "collaborator",
  "landlord",
  "user",
]);

export interface AuthenticatedActor {
  uid: string;
  email: string;
  displayName: string;
  phoneNumber: string;
  role: StaffOrMemberRole;
  ownerAdminId?: string;
  assignedAdminId?: string;
  referralCtvId?: string;
  disabled: boolean;
}

export class ServerAuthError extends Error {
  constructor(
    public readonly status: 401 | 403,
    message: string,
  ) {
    super(message);
    this.name = "ServerAuthError";
  }
}

export function extractBearerToken(request: Request): string {
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) {
    throw new ServerAuthError(401, "Vui lòng đăng nhập.");
  }
  const token = bearer.slice(7).trim();
  if (!token) {
    throw new ServerAuthError(401, "Vui lòng đăng nhập.");
  }
  return token;
}

export async function verifyIdTokenActor(
  idToken: string,
): Promise<AuthenticatedActor> {
  const cleanToken = typeof idToken === "string" ? idToken.trim() : "";
  if (!cleanToken) {
    throw new ServerAuthError(401, "Vui lòng đăng nhập.");
  }

  let uid: string;
  let tokenEmail = "";
  try {
    const decoded = await adminAuth.verifyIdToken(cleanToken, true);
    uid = decoded.uid;
    tokenEmail = typeof decoded.email === "string" ? decoded.email : "";
  } catch {
    throw new ServerAuthError(401, "Phiên đăng nhập không hợp lệ.");
  }

  const userSnap = await adminDb.doc(`users/${uid}`).get();
  if (!userSnap.exists) {
    throw new ServerAuthError(403, "Tài khoản chưa có hồ sơ.");
  }

  const data = userSnap.data() || {};
  if (data.disabled === true) {
    throw new ServerAuthError(403, "Tài khoản đã bị khóa.");
  }

  const rawRole = String(data.role || "").trim().toLowerCase() as StaffOrMemberRole;
  if (!VALID_ROLES.has(rawRole)) {
    throw new ServerAuthError(403, "Tài khoản không có quyền truy cập.");
  }

  return {
    uid,
    email: String(data.email || tokenEmail || ""),
    displayName: String(data.displayName || data.email || tokenEmail || ""),
    phoneNumber: String(data.phoneNumber || ""),
    role: rawRole,
    ...(typeof data.ownerAdminId === "string" && data.ownerAdminId
      ? { ownerAdminId: data.ownerAdminId }
      : {}),
    ...(typeof data.assignedAdminId === "string" && data.assignedAdminId
      ? { assignedAdminId: data.assignedAdminId }
      : {}),
    ...(typeof data.referralCtvId === "string" && data.referralCtvId
      ? { referralCtvId: data.referralCtvId }
      : {}),
    disabled: false,
  };
}

export async function requireActor(
  request: Request,
): Promise<AuthenticatedActor> {
  return verifyIdTokenActor(extractBearerToken(request));
}

export async function requireRole(
  request: Request,
  allowedRoles: readonly StaffOrMemberRole[],
  forbiddenMessage = "Không có quyền truy cập.",
): Promise<AuthenticatedActor> {
  const actor = await requireActor(request);
  if (!allowedRoles.includes(actor.role)) {
    throw new ServerAuthError(403, forbiddenMessage);
  }
  return actor;
}

export async function requireStaff(
  request: Request,
  forbiddenMessage = "Chức năng này chỉ dành cho CTV, Sale hoặc Quản trị viên.",
): Promise<AuthenticatedActor> {
  return requireRole(
    request,
    ["director", "admin", "agent", "collaborator"],
    forbiddenMessage,
  );
}

export async function requireAdmin(
  request: Request,
  forbiddenMessage = "Chỉ Admin hoặc Giám đốc mới có quyền thực hiện thao tác này.",
): Promise<AuthenticatedActor> {
  return requireRole(request, ["director", "admin"], forbiddenMessage);
}

export async function requireDirector(
  request: Request,
  forbiddenMessage = "Chỉ Giám đốc mới có quyền thực hiện thao tác này.",
): Promise<AuthenticatedActor> {
  return requireRole(request, ["director"], forbiddenMessage);
}

export const AUTH_ERROR_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

function mergeVaryHeader(
  existing: string | undefined,
  requiredTokens: readonly string[],
): string {
  const tokens: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        tokens.push(trimmed);
      }
    }
  };
  if (existing) add(existing);
  for (const req of requiredTokens) add(req);
  return tokens.join(", ");
}

export function authErrorResponse(
  error: unknown,
  extraHeaders?: HeadersInit,
): NextResponse | null {
  if (error instanceof ServerAuthError) {
    const headers: Record<string, string> = {};
    if (extraHeaders) {
      const normalized = new Headers(extraHeaders);
      normalized.forEach((value, key) => {
        headers[key] = value;
      });
    }
    const existingVaryKey = Object.keys(headers).find(
      (k) => k.toLowerCase() === "vary",
    );
    const existingVaryVal = existingVaryKey
      ? headers[existingVaryKey]
      : undefined;
    if (existingVaryKey && existingVaryKey !== "Vary") {
      delete headers[existingVaryKey];
    }
    headers.Vary = mergeVaryHeader(existingVaryVal, ["Authorization"]);

    const existingCcKey = Object.keys(headers).find(
      (k) => k.toLowerCase() === "cache-control",
    );
    if (existingCcKey && existingCcKey !== "Cache-Control") {
      delete headers[existingCcKey];
    }
    headers["Cache-Control"] = "private, no-store";

    return NextResponse.json(
      { error: error.message },
      { status: error.status, headers },
    );
  }
  return null;
}
