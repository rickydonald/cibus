import { json } from "@sveltejs/kit";
import {
  eatRightSessionExpiredResponse,
  foodcourtAuthErrorResponse,
  resolveEatRightSessionFromEvent,
} from "#lib/server/eatright.ts";
import { clearEatRightDataCache, getAccountSummary, getWalletTransactions } from "#lib/server/eatright-data.ts";
import { DEV_MODE } from "#lib/server/dev.ts";
import { officialApiUrl, foodcourtApiRequest, FoodcourtApiError } from "#lib/server/foodcourt-api.ts";
import { createPaymentCallbackPath } from "#lib/server/payment-callback.ts";
import { isCheckoutPaymentMode, isValidRechargeAmount } from "#lib/wallet/recharge.ts";
import { reservedRechargeCode } from "#lib/server/recharge-codes.ts";
import {
  paginateWalletTransactions,
  parseWalletTransactionPage,
} from "#lib/wallet/pagination.ts";

const PAYMENT_INIT_TIMEOUT_MS = 15_000;

const DEV_TRANSACTIONS = [
  { date: "23-06-2026 09:00 AM", amount: 100, balance: 350, sort_time: 1719113400, type: "TOPUP", remarks: "Cash Topup" },
  { date: "22-06-2026 10:30 AM", amount: 200, balance: 250, sort_time: 1719045000, type: "CREDIT", remarks: "Online Recharge" },
  { date: "21-06-2026 02:15 PM", amount: 120, balance: 50, sort_time: 1718958000, type: "DEBIT", remarks: "Chicken Momo - Steamed" },
  { date: "20-06-2026 12:00 PM", amount: 50, balance: 170, sort_time: 1718870400, type: "CREDIT", remarks: "Online Recharge" },
];

export async function GET(event) {
  const page = parseWalletTransactionPage(event.url.searchParams.get("page"));

  if (DEV_MODE) {
    const transactionPage = paginateWalletTransactions(DEV_TRANSACTIONS, page);
    return json({
      transactions: transactionPage.transactions,
      walletBalance: "250.00",
      pagination: {
        page: transactionPage.page,
        pageSize: transactionPage.pageSize,
        hasMore: transactionPage.hasMore,
        total: transactionPage.total,
      },
    });
  }

  const session = await resolveEatRightSessionFromEvent(event);
  if (!session.ok) {
    return session.response;
  }

  try {
    const [transactionPage, account] = await Promise.all([
      getWalletTransactions(session.accessToken, page),
      getAccountSummary(session),
    ]);
    return json({
      transactions: transactionPage.transactions,
      walletBalance: account.walletBalance,
      pagination: {
        page: transactionPage.page,
        pageSize: transactionPage.pageSize,
        hasMore: transactionPage.hasMore,
        total: transactionPage.total,
      },
    });
  } catch (error) {
    const authError = foodcourtAuthErrorResponse(event, error);
    if (authError) return authError;
    const status = error instanceof FoodcourtApiError ? error.status : 502;
    const message = error instanceof FoodcourtApiError ? error.message : "Failed to load wallet transactions";
    return json({ error: message }, { status });
  }
}

export async function POST(event) {
  let body: { amount?: unknown; confirmAmount?: unknown; paymentMode?: unknown };
  try {
    body = await event.request.json();
  } catch {
    return json({ error: "Invalid JSON body", errorCode: "invalid_json" }, { status: 400 });
  }
  const { amount, confirmAmount, paymentMode } = body ?? {};
  const depositAmount = Number(amount);
  const confirmedAmount = Number(confirmAmount);

  if (
    depositAmount !== confirmedAmount ||
    !isValidRechargeAmount(depositAmount)
  ) {
    return json(
      {
        error: "Enter matching positive whole-rupee amounts",
        errorCode: "invalid_amount",
      },
      { status: 400 },
    );
  }

  if (paymentMode !== undefined && !isCheckoutPaymentMode(paymentMode)) {
    return json({ error: "Choose a payment method", errorCode: "invalid_payment_mode" }, { status: 400 });
  }

  if (DEV_MODE) {
    return json({ status: "success", message: "Dev recharge successful" });
  }

  const session = await resolveEatRightSessionFromEvent(event);
  if (!session.ok) {
    return session.response;
  }

  const reservedCode = reservedRechargeCode(depositAmount);
  if (reservedCode) {
    return Response.json(
      {
        error: `Unable to process the request, ERROR CODE: ${reservedCode}`,
        errorCode: "invalid_amount",
      },
      { status: 400 },
    );
  }

  const { accessToken } = session;

  // In-app Worldline Checkout: the backend creates the order and signs the
  // Checkout.js request. 503/404 means it isn't set up there yet, so fall
  // through to the hosted-page redirect below.
  if (paymentMode !== undefined) {
    try {
      const data = await foodcourtApiRequest<Record<string, unknown>>("/ajax/payment/fccheckout.jsp", {
        accessToken,
        method: "POST",
        body: new URLSearchParams({
          amount: String(depositAmount),
          confirmAmount: String(confirmedAmount),
          paymentMode,
          app_callback_path: createPaymentCallbackPath(),
        }),
      });
      if (data?.status !== "checkout" || !data.checkout || typeof data.orderId !== "string") {
        return json({ error: "Foodcourt returned an invalid checkout response" }, { status: 502 });
      }
      clearEatRightDataCache(accessToken);
      return json({ status: "checkout", orderId: data.orderId, checkout: data.checkout });
    } catch (error) {
      const authError = foodcourtAuthErrorResponse(event, error);
      if (authError) return authError;
      const fallback = error instanceof FoodcourtApiError && (error.status === 503 || error.status === 404);
      if (!fallback) {
        const status = error instanceof FoodcourtApiError ? error.status : 502;
        const message = error instanceof FoodcourtApiError ? error.message : "Failed to start wallet recharge";
        return json({ error: message }, { status });
      }
    }
  }

  const form = new URLSearchParams({
    action: "insert",
    amount: String(depositAmount),
    confirmAmount: String(confirmedAmount),
    returnPath: "/view/wallet",
  });

  let data: unknown;
  try {
    data = await foodcourtApiRequest<unknown>("/ajax/payment/fcmkpayment.jsp", {
      accessToken,
      method: "POST",
      body: form,
    });
  } catch (error) {
    const authError = foodcourtAuthErrorResponse(event, error);
    if (authError) return authError;
    const status = error instanceof FoodcourtApiError ? error.status : 502;
    const message = error instanceof FoodcourtApiError
      ? error.message
      : "Failed to start wallet recharge";
    return json({ error: message }, { status });
  }

  if (!data || typeof data !== "object") {
    return json({ error: "Foodcourt returned an invalid recharge response" }, { status: 502 });
  }

  const result = data as Record<string, unknown>;

  if (result.status === "redirect" && typeof result.url === "string") {
    const apiBase = new URL(officialApiUrl("/"));
    const returnedUrl = result.url.trim();
    let paymentUrl: string;

    try {
      const parsedUrl = new URL(returnedUrl, apiBase);
      const basePath = apiBase.pathname.replace(/\/$/, "");

      // Legacy JSPs may include the servlet context path even though the
      // configured API base already contains it. Avoid /foodcourtapi twice.
      if (returnedUrl.startsWith(`${basePath}/`)) {
        paymentUrl = new URL(returnedUrl, apiBase.origin).toString();
      } else if (parsedUrl.origin === apiBase.origin) {
        paymentUrl = returnedUrl.startsWith("/")
          ? new URL(`${basePath}${returnedUrl}`, apiBase.origin).toString()
          : parsedUrl.toString();
      } else {
        return json({ error: "Foodcourt returned an invalid payment URL" }, { status: 502 });
      }
    } catch {
      return json({ error: "Foodcourt returned an invalid payment URL" }, { status: 502 });
    }

    // Register the app's payment callback with the backend: after the
    // gateway responds, Responsepayload.jsp redirects the user here
    // instead of the JSP page flow.
    const appCallbackPath = createPaymentCallbackPath();
    paymentUrl += `${paymentUrl.includes("?") ? "&" : "?"}app_callback_path=${encodeURIComponent(appCallbackPath)}`;

    // The client also needs the order id so it can verify the payment by
    // polling, even when the gateway's return redirect never reaches this
    // app (e.g. local dev, where the gateway returns to the production
    // domain).
    let orderId: string | null = null;
    try {
      orderId = new URL(paymentUrl).searchParams.get("orderid");
    } catch {
      orderId = null;
    }

    let gatewayResponse: Response;
    try {
      gatewayResponse = await fetch(paymentUrl, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        redirect: "manual",
        signal: AbortSignal.timeout(PAYMENT_INIT_TIMEOUT_MS),
      });
    } catch {
      return json(
        { error: "Unable to reach the Foodcourt payment service" },
        { status: 502 },
      );
    }
    const gatewayText = await gatewayResponse.text();
    if (gatewayResponse.status === 401) {
      return eatRightSessionExpiredResponse(event);
    }

    const gatewayLocation = gatewayResponse.headers.get("location");
    if (gatewayResponse.status >= 300 && gatewayResponse.status < 400 && gatewayLocation) {
      let redirectUrl: URL;
      try {
        redirectUrl = new URL(gatewayLocation, paymentUrl);
      } catch {
        return json({ error: "Payment gateway returned an invalid redirect" }, { status: 502 });
      }
      if (redirectUrl.protocol !== "https:") {
        return json({ error: "Payment gateway returned an insecure redirect" }, { status: 502 });
      }
      clearEatRightDataCache(accessToken);
      return json({ status: "redirect", url: redirectUrl.toString(), orderId });
    }

    const gatewayError = gatewayText
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300);
    return json(
      { error: gatewayError || `Payment gateway initiation failed with HTTP ${gatewayResponse.status}` },
      { status: 502 },
    );
  }

  clearEatRightDataCache(accessToken);
  return json(result);
}
