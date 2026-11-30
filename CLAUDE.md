# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Cibus is the mobile-first SvelteKit (Svelte 5 runes, adapter-node) web client for **Eat Right**, Loyola College's food court platform. It is a thin front end: the existing Foodcourt JSP backend is the system of record, and Cibus proxies to it.

## Commands

```bash
npm run dev            # vite dev on :5173 (needs a reachable FOODCOURT_API_BASE_URL)
DEV_MODE=true npm run dev   # no backend: fixed dev user + canned data from the API routes
npm run check          # svelte-kit sync + svelte-check (type checking; there is no linter)
npm test               # node --test tests/*.test.ts (Node's native TS stripping, no framework)
node --test tests/wallet.test.ts   # single test file
npm run build && npm start         # production build; start loads .env if present
```

`.claude/launch.json` has preview configs: `cibus-dev`, `cibus-dev-mock` (DEV_MODE on :5199), `cibus-preview-mock` (:4199).

## Architecture

- **Request flow:** browser → `src/routes/api/v1/**/+server.ts` (SvelteKit endpoints) → `foodcourtApiRequest()` in `src/lib/server/foodcourt-api.ts` → JSP backend at `FOODCOURT_API_BASE_URL` (must include its context path, e.g. `/foodcourtapi`). Pages never call the JSP backend directly; client code calls `/api/v1/*` via `fetchEatRight()` (`src/lib/client/eatright-client.ts`), which handles offline state and redirects to `/login` on `eatright_session_missing` / `eatright_session_expired`.
- **Auth:** `src/hooks.server.ts` verifies the `KairosX5EatRightSession` cookie (a JWT from the backend, checked with `jose` against `EATRIGHT_JWT_*` in `src/lib/server/eatright-jwt*.ts`) and sets `locals.eatRightAuth` / `locals.eatRightAuthError`. `src/routes/view/+layout.server.ts` gates every `/view/*` page on it. API routes use `resolveEatRightSessionFromEvent` / `foodcourtAuthErrorResponse` from `src/lib/server/eatright.ts`. All `/api/*` responses get `Cache-Control: no-store`.
- **DEV_MODE:** `DEV_MODE=true` (`src/lib/server/dev.ts`) bypasses auth with a fixed `DEVUSER` session, and API routes short-circuit to inline mock data (`if (DEV_MODE) return json(...)`). When adding an endpoint, add a DEV_MODE branch so the mock preview keeps working.
- **Passkeys:** WebAuthn via `@simplewebauthn`; server logic split across `src/lib/server/passkey-*.ts` (config, pure core, HTTP handlers, backend API). Credentials are stored by the JSP backend, called via `PASSKEY_FOODCOURT_API_BASE_URL` with `PASSKEY_INTERNAL_SECRET`.
- **Env:** declared in `src/env.ts` with `defineEnvVars`, all optional and validated by the module that reads them (`$app/env/private`). `PUBLIC_PASSKEY_AUTOFILL` is the only public one.
- **Routes:** `(auth)` group = login / register / forgot-password; `view/` = the signed-in app (home, search, cart, order, confirmation, history, wallet, feedback, settings). Wallet top-ups return through `/view/wallet/callback` (`src/lib/server/payment-callback.ts`).
- **Client state:** cart is a runes store (`src/lib/store/cart.svelte.ts`); connection/install/offline state lives in `src/lib/client/*.svelte.ts`. Service worker in `src/service-worker/` is registered manually in the root layout (`register: false` in `vite.config.ts`) so updates switch atomically.
- **Imports:** use `#lib/...` (package.json `imports`) with explicit `.ts` extensions in server/shared code; `$lib` also works in Svelte files.

## Conventions and constraints

- Build target is deliberately old (`es2018`, `safari12`, `ios12`, `chrome64`); avoid syntax/APIs those can't run. `tests/browser-compatibility.test.ts` guards this.
- Logic worth testing lives in plain `.ts` modules under `src/lib/` so tests can import them directly. Tests that import modules using `$app/env/private` stub it with `registerHooks` from `node:module` pointing at `tests/fixtures/app-env-private.ts` (see `tests/foodcourt-api.test.ts`).
- Backend payloads are inconsistent; endpoints normalise shapes (e.g. `orders` vs `data` arrays) before returning JSON. Display strings from the backend go through `src/lib/utils` normalisers (store names, person names, display text).
- UI: Tailwind v4, Lucide / Untitled icons, `svelte-sonner` toasts; shared pieces in `src/lib/components/custom`.
