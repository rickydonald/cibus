import { defineEnvVars } from "@sveltejs/kit/env";

// All optional and read at runtime: the server modules that use them do their
// own validation and decide what a missing value means.
const optional = { schema: (value: string | undefined) => value };

export const variables = defineEnvVars({
	DEV_MODE: optional,
	FOODCOURT_API_BASE_URL: optional,
	PASSKEY_RP_ID: optional,
	PASSKEY_RP_NAME: optional,
	PASSKEY_ORIGINS: optional,
	PASSKEY_FOODCOURT_API_BASE_URL: optional,
	PASSKEY_INTERNAL_SECRET: optional,
	EATRIGHT_JWT_ALGORITHM: optional,
	EATRIGHT_JWT_ISSUER: optional,
	EATRIGHT_JWT_AUDIENCE: optional,
	EATRIGHT_JWT_PUBLIC_KEY: optional,
	FEEDBACK_READ_KEY: optional,
	PUBLIC_PASSKEY_AUTOFILL: { ...optional, public: true },
	PUBLIC_UPI_APP_BUTTONS: { ...optional, public: true },
});
