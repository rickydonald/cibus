import type { RequestHandler } from "./$types";
import { handleRegistrationVerify } from "#lib/server/passkey-handlers.ts";

export const POST: RequestHandler = handleRegistrationVerify;
