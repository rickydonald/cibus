import type { RequestHandler } from "./$types";
import { handleListPasskeys } from "#lib/server/passkey-handlers.ts";

export const GET: RequestHandler = handleListPasskeys;
