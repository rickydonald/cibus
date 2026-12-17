import { PAYMENT_BACKEND_TIMEOUT_MS } from "#lib/wallet/payment-status.ts";
import { json } from "@sveltejs/kit";
import {
  foodcourtAuthErrorResponse,
  resolveEatRightSessionFromEvent,
} from "#lib/server/eatright.ts";
import { foodcourtApiRequest, FoodcourtApiError } from "#lib/server/foodcourt-api.ts";
import { DEV_MODE } from "#lib/server/dev.ts";
import { clearEatRightDataCache } from "#lib/server/eatright-data.ts";

export async function GET(event) {
  const orderId = event.url.searchParams.get("order_id")?.trim();
  if (!orderId) {
    return json({ error: "order_id is required" }, { status: 400 });
  }

  if (DEV_MODE) {
    return json({ status: "SUCCESS", orderId });
  }

  const session = await resolveEatRightSessionFromEvent(event);
  if (!session.ok) return session.response;

  try {
    const data = await foodcourtApiRequest<Record<string, unknown>>(
      `/ajax/paymentStatus.jsp?orderid=${encodeURIComponent(orderId)}`,
      { accessToken: session.accessToken, timeoutMs: PAYMENT_BACKEND_TIMEOUT_MS },
    );
    // The balance and transactions changed: don't serve the cached copies.
    if (data?.status === "SUCCESS" || data?.status === "FAILURE") clearEatRightDataCache(session.accessToken);
    return json(data);
  } catch (error) {
    const authError = foodcourtAuthErrorResponse(event, error);
    if (authError) return authError;
    const status = error instanceof FoodcourtApiError ? error.status : 502;
    return json({ error: "Unable to verify payment status" }, { status });
  }
}
