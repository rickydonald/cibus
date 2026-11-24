import type { RequestHandler } from "./$types";
import { handleRevokePasskey } from "#lib/server/passkey-handlers.ts";

export const POST: RequestHandler = handleRevokePasskey;
