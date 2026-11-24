import type { RequestHandler } from "./$types";
import { handleAuthenticationOptions } from "#lib/server/passkey-handlers.ts";

export const POST: RequestHandler = handleAuthenticationOptions;
