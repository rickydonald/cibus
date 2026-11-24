import { json, type RequestHandler } from "@sveltejs/kit";
import * as env from "$app/env/private";
import { createHash, timingSafeEqual } from "node:crypto";
import { validateFeedbackInput } from "#lib/feedback.ts";
import {
    foodcourtAuthErrorResponse,
    resolveEatRightSessionFromEvent,
} from "#lib/server/eatright.ts";
import {
    foodcourtApiRequest,
    FoodcourtApiError,
} from "#lib/server/foodcourt-api.ts";
import { DEV_MODE } from "#lib/server/dev.ts";
import { devFeedback } from "#lib/server/dev-feedback.ts";
import {
    DEFAULT_RATE_LIMIT_WINDOW_MS,
    enforceRateLimits,
} from "#lib/server/rate-limit.ts";

const MAX_REQUEST_BYTES = 4 * 1024;
const noStore = { "Cache-Control": "no-store" };

type FeedbackBackendResponse = {
    success?: boolean;
    status?: string;
    message?: string;
    errorCode?: string;
    id?: number;
    retryAfterSeconds?: number;
};


const sha256 = (value: string) => createHash("sha256").update(value).digest();

/** Read submitted feedback as JSON. Requires `X-Feedback-Key: <FEEDBACK_READ_KEY>`. */
export const GET: RequestHandler = async ({ request, url }) => {
    const key = env.FEEDBACK_READ_KEY?.trim() ?? "";
    const supplied = request.headers.get("x-feedback-key")?.trim() ?? "";
    // Disabled unless a long key is configured; digest compare is constant-time.
    if (key.length < 32 || !timingSafeEqual(sha256(key), sha256(supplied))) {
        return json({ error: "Unauthorized" }, { status: 401, headers: noStore });
    }

    const limit = url.searchParams.get("limit");
    if (DEV_MODE) {
        const n = Math.max(1, Math.min(Number(limit) || 500, 1000));
        const feedback = devFeedback.slice(0, n);
        return json({ success: true, count: feedback.length, feedback }, { headers: noStore });
    }
    const path = `/ajax/api/feedbackExport.jsp${limit ? `?limit=${encodeURIComponent(limit)}` : ""}`;
    try {
        const payload = await foodcourtApiRequest(path, { headers: { "X-Feedback-Key": key } });
        return json(payload, { headers: noStore });
    } catch (error) {
        if (error instanceof FoodcourtApiError) {
            return json({ error: error.message }, { status: error.status, headers: noStore });
        }
        console.error(error);
        return json({ error: "Unable to reach the feedback service" }, { status: 502, headers: noStore });
    }
};

/** Function to Create a Feedback Record */
export const POST: RequestHandler = async (event) => {
    const contentLength = Number(event.request.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
        return json(
            { error: "Feedback request is too large", errorCode: "request_too_large" },
            { status: 413, headers: noStore },
        );
    }

    let body: Record<string, unknown>;
    try {
        const value = await event.request.json();
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            throw new Error("invalid body");
        }
        body = value as Record<string, unknown>;
    } catch {
        return json(
            { error: "Invalid feedback request", errorCode: "invalid_json" },
            { status: 400, headers: noStore },
        );
    }

    const validated = validateFeedbackInput(body);
    if (!validated.ok) {
        return json(
            { error: validated.message, errorCode: "feedback_invalid" },
            { status: 400, headers: noStore },
        );
    }

    const session = await resolveEatRightSessionFromEvent(event);
    if (!session.ok) return session.response;

    const rateLimited = enforceRateLimits(event, [
        {
            namespace: "feedback:ip",
            limit: 10,
            windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
        },
        {
            namespace: "feedback:user",
            identifier: session.userid,
            limit: 5,
            windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
        },
    ]);
    if (rateLimited) return rateLimited;

    const feedback = validated.value;
    if (DEV_MODE) {
        const id = (devFeedback[0]?.id ?? 0) + 1;
        devFeedback.unshift({
            id,
            userid: session.userid,
            category: feedback.category,
            outletid: feedback.category === "shop" ? feedback.outletId : null,
            outlet_name: null,
            rating: feedback.category === "shop" ? feedback.rating : null,
            topic: feedback.category === "app" ? feedback.topic : null,
            comments: feedback.comment,
            createdat: new Date().toISOString(),
        });
        return json({ success: true, id }, { headers: noStore });
    }

    const form = new URLSearchParams({
        category: feedback.category,
        comments: feedback.comment,
    });
    if (feedback.category === "shop") {
        form.set("outletid", String(feedback.outletId));
        form.set("rating", String(feedback.rating));
    } else {
        form.set("topic", feedback.topic);
    }

    try {
        const payload = await foodcourtApiRequest<FeedbackBackendResponse>(
            "/ajax/FeedbackController.jsp",
            {
                method: "POST",
                accessToken: session.accessToken,
                body: form,
            },
        );
        if (!payload.success || !Number.isSafeInteger(Number(payload.id))) {
            return json(
                { error: payload.message ?? "Feedback could not be saved" },
                { status: 502, headers: noStore },
            );
        }
        return json({ success: true, id: Number(payload.id) }, { headers: noStore });
    } catch (error) {
        const authError = foodcourtAuthErrorResponse(event, error);
        if (authError) return authError;
        if (error instanceof FoodcourtApiError) {
            const payload =
                error.payload && typeof error.payload === "object"
                    ? (error.payload as FeedbackBackendResponse)
                    : null;
            const headers: Record<string, string> = { ...noStore };
            if (error.status === 429 && payload?.retryAfterSeconds) {
                headers["Retry-After"] = String(payload.retryAfterSeconds);
            }
            return json(
                {
                    error: error.message,
                    errorCode: payload?.errorCode ?? "feedback_failed",
                    retryAfterSeconds: payload?.retryAfterSeconds,
                },
                { status: error.status, headers },
            );
        }
        console.error(error);
        return json(
            { error: "Unable to reach the feedback service" },
            { status: 502, headers: noStore },
        );
    }
};
