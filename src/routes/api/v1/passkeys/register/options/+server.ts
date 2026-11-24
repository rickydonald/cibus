import type { RequestHandler } from "./$types";
import { handleRegistrationOptions } from "#lib/server/passkey-handlers.ts";

export const POST: RequestHandler = handleRegistrationOptions;
