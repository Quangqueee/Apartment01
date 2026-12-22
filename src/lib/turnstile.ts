export interface TurnstileCheckResult {
  ok: boolean;
  skipped: boolean;
  errorCodes?: string[];
}

export async function verifyTurnstileToken(params: {
  token?: string | null;
  remoteIp?: string | null;
}): Promise<TurnstileCheckResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim() || "";
  if (!secret) {
    if (process.env.NODE_ENV !== "production") {
      return { ok: true, skipped: true };
    }
    return {
      ok: false,
      skipped: false,
      errorCodes: ["missing-secret"],
    };
  }

  const token = typeof params.token === "string" ? params.token.trim() : "";
  if (!token) {
    return {
      ok: false,
      skipped: false,
      errorCodes: ["missing-input-response"],
    };
  }

  try {
    const body = new URLSearchParams();
    body.set("secret", secret);
    body.set("response", token);
    const remoteIp =
      typeof params.remoteIp === "string" ? params.remoteIp.trim() : "";
    if (remoteIp && remoteIp !== "unknown") {
      body.set("remoteip", remoteIp);
    }

    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
        signal: AbortSignal.timeout(5000),
      },
    );

    if (!res.ok) {
      return {
        ok: false,
        skipped: false,
        errorCodes: [`http-${res.status}`],
      };
    }

    const data = (await res.json()) as {
      success?: boolean;
      "error-codes"?: unknown;
    };
    const errorCodes = Array.isArray(data["error-codes"])
      ? data["error-codes"].filter((c): c is string => typeof c === "string")
      : undefined;

    return {
      ok: data.success === true,
      skipped: false,
      ...(errorCodes && errorCodes.length > 0 ? { errorCodes } : {}),
    };
  } catch (error) {
    console.warn("verifyTurnstileToken failed:", error);
    return {
      ok: false,
      skipped: false,
      errorCodes: ["network-error"],
    };
  }
}
