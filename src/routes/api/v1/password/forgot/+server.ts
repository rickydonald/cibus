import { json, type RequestHandler } from "@sveltejs/kit";
import {
  isGuestUserId,
  normalizePasswordResetUserId,
} from "#lib/password-reset.ts";
import {
  foodcourtApiRequest,
  FoodcourtApiError,
} from "#lib/server/foodcourt-api.ts";
import {
  DEFAULT_RATE_LIMIT_WINDOW_MS,
  enforceRateLimits,
} from "#lib/server/rate-limit.ts";

const noStore = { "Cache-Control": "no-store" };

type ResetResponse = { status?: string; message?: string };

export const POST: RequestHandler = async (event) => {
  let body: Record<string, unknown>;
  try {
    body = await event.request.json();
  } catch {
    return json({ error: "Invalid JSON body" }, { status: 400, headers: noStore });
  }

  const userId = normalizePasswordResetUserId(body.userId);
  if (!userId) {
    return json({ error: "Enter a valid user ID" }, { status: 400, headers: noStore });
  }
  if (isGuestUserId(userId)) {
    return json(
      { error: "Password reset is not available for guest accounts" },
      { status: 403, headers: noStore },
    );
  }

  const rateLimited = enforceRateLimits(event, [
    { namespace: "password-reset-request:ip", limit: 6, windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS },
    {
      namespace: "password-reset-request:userid",
      identifier: userId,
      limit: 3,
      windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
    },
  ]);
  if (rateLimited) return rateLimited;

  try {
    const payload = await foodcourtApiRequest<ResetResponse>(
      "/ajax/api/requestPasswordReset.jsp",
      { method: "POST", body: new URLSearchParams({ userid: userId }) },
    );
    if (payload.status !== "OTP_SENT") {
      return json(
        { error: payload.message ?? "Unable to request an OTP" },
        { status: 502, headers: noStore },
      );
    }
    return json(
      {
        status: "OTP_SENT",
        message: payload.message
          ?? "If the account is eligible, an OTP was sent to its registered mobile number",
      },
      { headers: noStore },
    );
  } catch (error) {
    if (error instanceof FoodcourtApiError) {
      return json({ error: error.message }, { status: error.status, headers: noStore });
    }
    return json(
      { error: "Unable to reach the password reset service" },
      { status: 502, headers: noStore },
    );
  }
};
