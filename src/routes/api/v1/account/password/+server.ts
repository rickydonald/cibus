import { json, type RequestHandler } from "@sveltejs/kit";
import {
    foodcourtApiRequest,
    FoodcourtApiError,
} from "#lib/server/foodcourt-api.ts";
import {
    clearEatRightSessionCookie,
    foodcourtAuthErrorResponse,
    resolveEatRightSessionFromEvent,
} from "#lib/server/eatright.ts";
import {
    DEFAULT_RATE_LIMIT_WINDOW_MS,
    enforceRateLimits,
} from "#lib/server/rate-limit.ts";

const noStore = { "Cache-Control": "no-store" };

type ChangePasswordResponse = {
    success?: boolean;
    status?: string;
    message?: string;
};

export const POST: RequestHandler = async (event) => {
    let body: { currentPassword?: unknown; newPassword?: unknown };
    try {
        body = await event.request.json();
    } catch {
        return json({ error: "Invalid JSON body" }, { status: 400, headers: noStore });
    }

    const currentPassword = typeof body.currentPassword === "string"
        ? body.currentPassword
        : "";
    const newPassword = typeof body.newPassword === "string"
        ? body.newPassword
        : "";

    if (!currentPassword) {
        return json(
            { error: "Current password is required" },
            { status: 400, headers: noStore },
        );
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
        return json(
            { error: "New password must be between 6 and 128 characters" },
            { status: 400, headers: noStore },
        );
    }
    if (newPassword === currentPassword) {
        return json(
            { error: "New password must be different from the current password" },
            { status: 400, headers: noStore },
        );
    }

    const session = await resolveEatRightSessionFromEvent(event);
    if (!session.ok) return session.response;
    if (session.userid.trim().toUpperCase().startsWith("GUEST")) {
        return json(
            { error: "Guest accounts cannot change their password" },
            { status: 403, headers: noStore },
        );
    }

    const rateLimited = enforceRateLimits(event, [{
        namespace: "account-password:user",
        identifier: session.userid,
        limit: 5,
        windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
    }]);
    if (rateLimited) return rateLimited;

    try {
        const payload = await foodcourtApiRequest<ChangePasswordResponse>(
            "/ajax/api/changeUserPassword.jsp",
            {
                method: "POST",
                accessToken: session.accessToken,
                body: new URLSearchParams({ currentPassword, newPassword }),
            },
        );

        if (!payload.success) {
            return json(
                { error: payload.message ?? "Password update failed" },
                { status: 502, headers: noStore },
            );
        }

        clearEatRightSessionCookie(event.cookies, event.url);
        return json(
            {
                success: true,
                reauthenticate: true,
                message: payload.message ?? "Password updated successfully",
            },
            { headers: noStore },
        );
    } catch (error) {
        const authError = foodcourtAuthErrorResponse(event, error);
        if (authError) return authError;
        if (error instanceof FoodcourtApiError) {
            return json(
                { error: error.message },
                { status: error.status, headers: noStore },
            );
        }

        console.error(error);
        return json(
            { error: "Unable to reach the Foodcourt API" },
            { status: 502, headers: noStore },
        );
    }
};
