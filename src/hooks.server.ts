import type { Handle } from "@sveltejs/kit/hooks";
import { authenticateEatRightRequest } from "#lib/server/eatright.ts";
import { DEV_MODE } from "#lib/server/dev.ts";

// DEV_MODE: always signed in as one fixed dev user.
const DEV_SESSION = {
    name: "Dev User",
    userid: "DEVUSER",
    tokenVersion: 0,
    accessToken: "dev-mode-token",
    expiresAt: Number.MAX_SAFE_INTEGER,
};

export const handle: Handle = async ({ event, resolve }) => {
    const auth = DEV_MODE
        ? { session: DEV_SESSION, errorCode: null }
        : await authenticateEatRightRequest(event);
    event.locals.eatRightAuth = auth.session;
    event.locals.eatRightAuthError = auth.errorCode;

    const response = await resolve(event);
    if (event.url.pathname.startsWith("/api/")) {
        response.headers.set("Cache-Control", "no-store");
    }

    return response;
};
