import { json, type RequestHandler } from "@sveltejs/kit";
import {
    setEatRightSessionCookie,
    verifyEatRightAccessToken,
    type EatRightSession,
} from "#lib/server/eatright.ts";
import { EatRightAuthConfigurationError } from "#lib/server/eatright-jwt.ts";
import { foodcourtApiRequest, FoodcourtApiError } from "#lib/server/foodcourt-api.ts";
import {
    DEFAULT_RATE_LIMIT_WINDOW_MS,
    enforceRateLimits,
} from "#lib/server/rate-limit.ts";

export const POST: RequestHandler = async (event) => {
    const { request, cookies } = event;
    let body: { userId?: string; password?: string };
    try {
        body = await request.json();
    } catch {
        return json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const userId = body.userId?.trim();
    const password = body.password;
    if (!userId || !password) {
        return json({ error: "userId and password are required" }, { status: 400 });
    }

    const rateLimited = enforceRateLimits(event, [
        { namespace: "login:ip", limit: 30, windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS },
        {
            namespace: "login:userid",
            identifier: userId.toUpperCase(),
            limit: 10,
            windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
        },
    ]);
    if (rateLimited) return rateLimited;

    try {
        const session = await foodcourtApiRequest<EatRightSession>("/ajax/api/userLogin.jsp", {
            method: "POST",
            body: new URLSearchParams({ erpuserId: userId, erpuserPwd: password }),
        });

        if (!session.success || !session.access_token) {
            return json({ error: "Invalid user ID or password" }, { status: 401 });
        }

        const auth = await verifyEatRightAccessToken(session.access_token);
        if (!auth) {
            return json(
                { error: "Foodcourt returned an invalid access token" },
                { status: 502 },
            );
        }

        setEatRightSessionCookie(cookies, auth, event.url);
        return json({
            success: true,
            name: auth.name,
            userid: auth.userid,
            redirectUrl: "/view/home",
        });
    } catch (error) {
        if (error instanceof EatRightAuthConfigurationError) {
            console.error(error.message);
            return json(
                { error: "Authentication service is not configured" },
                { status: 503 },
            );
        }
        if (error instanceof FoodcourtApiError) {
            return json(
                { error: error.message, errorCode: "foodcourt_login_failed" },
                { status: error.status },
            );
        }
        console.error(error);
        return json({ error: "Unable to reach the Foodcourt API" }, { status: 502 });
    }
};
