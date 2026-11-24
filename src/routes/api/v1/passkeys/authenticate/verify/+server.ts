import type { RequestHandler } from "./$types";
import { handleAuthenticationVerify } from "#lib/server/passkey-handlers.ts";

export const POST: RequestHandler = handleAuthenticationVerify;
