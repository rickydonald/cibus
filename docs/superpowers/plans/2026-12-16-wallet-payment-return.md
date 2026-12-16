# Wallet Payment Return and Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every return from a wallet top-up goes to `/view/wallet/callback`, the only verifier, and a confirmed payment shows on the wallet with no manual refresh.

**Architecture:** The server clears its 20 s data cache when a payment reaches a final status. The callback page verifies with a small `pollPayment` built on `createVisibilityPoller`. The wallet page stops verifying: on a full load or a back/forward restore with a saved pending payment, it `location.replace`s to the callback page. The pending-payment store shrinks to `{ orderId, returnPath, startedAt }`.

**Tech Stack:** SvelteKit (Svelte 5 runes), TypeScript, `node --test` unit tests, Playwright e2e against the fake backend in `e2e/fixtures.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-16-wallet-payment-return-design.md`

## Global Constraints

- Build target stays `es2018` / `safari12` / `ios12` / `chrome64`, with no newer syntax or APIs (`tests/browser-compatibility.test.ts` guards this).
- Only the backend status decides the outcome: `SUCCESS` → success, `FAILURE` → failed, anything else → pending (`walletPaymentOutcome`, unchanged).
- Retry schedule: one immediate check, then `[3000, 5000, 8000, 12000, 15000, 18000, 20000, 20000, 20000]` ms. After the 10th check, automatic checks stop and only manual checks remain.
- A pending record expires after 30 minutes. The storage key stays `eatright:pending-payment`.
- After success, the callback page goes to `/view/wallet` (with `replaceState`) after 1200 ms, or straight away on Continue.
- `startWalletRecharge` / `withPaymentLock` stay unchanged, to block a second recharge across tabs.
- Imports use `#lib/...` with explicit `.ts` extensions.

## Review Focus

1. "Go to Wallet" on the callback page while still pending must land on the wallet (with the pending banner), not bounce back to the callback. Pinned by the e2e test in Task 4.
2. A check that fails on the network shows pending with "Unable to verify payment right now.", never failure. Pinned in Task 2.
3. A session that expires mid-check (`request` resolves `null`, because `fetchEatRight` is already redirecting to login) stops polling with no further updates. Pinned in Task 2.
4. Leaving the callback page while a check is in flight must not toast or navigate later. Pinned in Task 2 (stop, then a late SUCCESS produces no update).
5. A callback for order B must not clear a saved pending order A. Pinned in Task 1.

---

### Task 1: Shrink the pending-payment store

**Files:**
- Modify: `src/lib/client/pending-payment.ts`
- Test: `tests/pending-payment.test.ts` (rewrite)

**Interfaces:**
- Produces:
  - `type PendingPayment = { orderId: string; returnPath: string; startedAt: number }`
  - `getPendingPayment(): PendingPayment | null`
  - `setPendingPayment(orderId: string, returnPath: string): PendingPayment`
  - `clearPendingPayment(orderId?: string): void`: with an `orderId`, clears only if it matches the saved one
- Removed: `recordPaymentAttempt`, `rememberCallbackOrder`, `pendingPaymentChanged`, and the `attempts` / `unverified` fields. Do not touch the settings page's `clearPendingPayment()` calls; they still compile.

- [ ] **Step 1: Rewrite `tests/pending-payment.test.ts`.** Keep `memoryStorage()` and the `window` stub with `localStorage` only. Tests:
  - `saves, reads and clears a pending payment`: set `ORD123` → `get()?.orderId === "ORD123"`, `returnPath === "/view/wallet"`; `clearPendingPayment("ORD999")` leaves `ORD123`; `clearPendingPayment("ORD123")` → `null`.
  - `expires after 30 minutes`: write `{"orderId":"OLD","returnPath":"/view/wallet","startedAt": Date.now() - 30*60*1000 - 1}` under `eatright:pending-payment` → `get() === null`, and the key is removed.
  - `reads records saved by the previous version`: a stored value with extra `attempts: 4` → `get()` deep-equals `{ orderId, returnPath, startedAt }`.
  - `falls back to memory when storage throws`: `localStorage.setItem` throws → `set("ORD125", …)` then `get()?.orderId === "ORD125"`; `clear("ORD125")` → `null`.
  - `ignores a malformed record`: `"{"` stored → `null`.
- [ ] **Step 2: Run** `node --test tests/pending-payment.test.ts`. Expect FAIL: the deep-equal finds the extra `attempts` field.
- [ ] **Step 3: Rewrite `pending-payment.ts`** to the interfaces above: `localStorage` first, a module `unsaved` variable as the fallback, the same `try/catch` around every storage call, and no `sessionStorage`.
- [ ] **Step 4: Run** `node --test tests/pending-payment.test.ts`. Expect PASS. (`tests/payment-poller.test.ts` breaks until Task 2.)
- [ ] **Step 5: Commit** `refactor: shrink pending payment record to order and start time`.

### Task 2: Small `pollPayment` for the callback page

**Files:**
- Modify: `src/lib/client/payment-poller.ts` (rewrite)
- Test: `tests/payment-poller.test.ts` (rewrite. Keep the `browser(t)` and `installWebLocks` helpers, the `watchUpiReturn` test and the `only one tab starts checkout …` loop. Delete the rest.)

**Interfaces:**
- Consumes: `createVisibilityPoller` (`src/lib/utils/visibility-poller.ts`), `walletPaymentOutcome` / `PaymentStatus` (`src/lib/wallet/payment-status.ts`), `ApiResult` (`src/lib/client/api-response.ts`).
- Produces:
  ```ts
  export const PAYMENT_RETRY_DELAYS_MS: readonly number[]; // the schedule in Global Constraints
  export function pollPayment(
      request: (signal?: AbortSignal) => Promise<ApiResult<PaymentStatus> | null>,
      update: (data: PaymentStatus, exhausted: boolean, error?: string) => void,
      checking?: (active: boolean) => void,
  ): { refresh(): Promise<void> | undefined; stop(): void };
  ```
  It checks immediately. After each non-final result it waits for the next delay. A final outcome or a `null` result stops it. `exhausted` is `true` once 10 checks have returned pending. `refresh()` checks now (only when visible and online) even when exhausted. A thrown request reports `update({}, exhausted, "Unable to verify payment right now.")`. A failed `ApiResult` reports its `error`. Nothing calls `update` after `stop()`, and `stop()` aborts the in-flight request. There is no storage and no locks.

- [ ] **Step 1: Write tests** (with `t.mock.timers` from `browser(t)`):
  - `settles on the second check`: responses `PENDING`, `SUCCESS` → after a tick and `tick(3000)`, two requests, last update `{status:"SUCCESS"}` with `exhausted=false`. A further `tick(60000)` makes no third request.
  - `stops automatic checks after ten, then allows a manual check`: always `PENDING`. Ticking through the schedule gives 10 requests, and the last update has `exhausted=true`. `tick(60000)` leaves it at 10. `await refresh()` makes 11.
  - `pauses while hidden and checks on return`: `PENDING` first, `hide(true)`, `tick(60000)` → 1 request. `hide(false)` → 2.
  - `a network error stays pending with a message`: the request throws → update `({}, false, "Unable to verify payment right now.")`, and the next check is still scheduled.
  - `a null result stops polling` (session redirect): 1 request, no update, `tick(60000)` → still 1.
  - `leaving ignores a late success`: the request resolves `SUCCESS` after `setImmediate`. `stop()` before it resolves → 0 updates, and the signal is aborted.
- [ ] **Step 2: Run** `node --test tests/payment-poller.test.ts`. Expect FAIL: the signature doesn't match (the old one takes `orderId` first).
- [ ] **Step 3: Implement** `pollPayment` in `payment-poller.ts`, with `intervalMs: () => checks === 0 ? 0 : PAYMENT_RETRY_DELAYS_MS[checks - 1] ?? null`.
- [ ] **Step 4: Run** `node --test tests/payment-poller.test.ts`. Expect PASS.
- [ ] **Step 5: Commit** `refactor: reduce payment poller to a single-page status check`.

### Task 3: Clear the server cache on a final payment status

**Files:**
- Modify: `src/routes/api/v1/wallet/payment-status/+server.ts`
- Modify: `e2e/fixtures.mjs` (add `pendingPolls`)
- Test: `e2e/reliability.spec.mjs`

**Interfaces:**
- Consumes: `clearEatRightDataCache(accessToken: string)` from `#lib/server/eatright-data.ts`.
- Fixture: `state.pendingPolls` (default `1`). `/ajax/paymentStatus.jsp` returns `PENDING` while `state.polls <= state.pendingPolls`, then credits 300 and returns `SUCCESS` as today.

- [ ] **Step 1: Write the e2e test** `a reloaded wallet with a pending payment verifies on the callback page and shows the new balance`: `signIn`, `goto("/view/wallet")`, and expect heading `"250"` (this fills the 20 s server cache). Then `localStorage.setItem("eatright:pending-payment", JSON.stringify({ orderId: "TOPUP", returnPath: "/view/wallet", startedAt: Date.now() }))` and `page.reload()`. Expect the URL to match `/\/view\/wallet\/callback\?/`, then `"Payment successful"`, then the URL `/\/view\/wallet(\?|$)/`, then heading `"300"` within 8000 ms, and the storage key `null`.
- [ ] **Step 2: Run** `npm run test:e2e -- -g "reloaded wallet"`. Expect FAIL: the URL stays on `/view/wallet` because the wallet still verifies in place. (Task 4 fixes the redirect. Keep this test failing until then.)
- [ ] **Step 3: Implement** in the endpoint: type the response as `Record<string, unknown>`, and call `clearEatRightDataCache(session.accessToken)` when `status` is `"SUCCESS"` or `"FAILURE"` before returning `json(data)`. Leave the DEV_MODE branch unchanged. Add `pendingPolls` to the fixture.
- [ ] **Step 4: Commit** `fix: refresh wallet data once a payment settles`. The e2e test turns green in Task 4.

### Task 4: Callback page as the only verifier, wallet page redirects to it

**Files:**
- Modify: `src/routes/view/wallet/callback/+page.svelte`
- Modify: `src/routes/view/wallet/+page.svelte`
- Test: `e2e/reliability.spec.mjs`

**Interfaces:**
- Consumes: Task 1's store, Task 2's `pollPayment`, `getPaymentStatus(orderId, signal)`, and `checkoutReturnUrl(orderId)` (unchanged).

- [ ] **Step 1: Write the e2e test** `Go to Wallet while pending shows the wallet banner instead of looping`: set `shop.pendingPolls = 99`, save the pending record as in Task 3, then `goto("/view/wallet")`. Expect the callback URL and "Payment pending". Click "Go to Wallet" → expect URL `/\/view\/wallet(\?|$)/` and "Payment still pending" visible. Then click "Check status" → expect the callback URL.
- [ ] **Step 2: Run** `npm run test:e2e -- -g "pending|reloaded wallet|closed payment sheet"`. Expect both new tests to FAIL.
- [ ] **Step 3: Callback page.** Use the new `pollPayment(signal => getPaymentStatus(orderId, signal), update, active => checking = active)`. Drop `rememberCallbackOrder`. In `update`:
  - `SUCCESS` → `clearPendingPayment(orderId)`, set the balance and amount as today, toast, then a 1200 ms timer to `goto("/view/wallet", { replaceState: true })`. Continue runs it at once. Clear the timer and `poller.stop()` on destroy.
  - `FAILURE` → `clearPendingPayment(orderId)`.
  - `data.status === "PENDING"` and `!getPendingPayment()` → `setPendingPayment(orderId, "/view/wallet")`.

  Keep the markup and the no-order-ID message.
- [ ] **Step 4: Wallet page.** Remove `pollPayment`, `getPaymentStatus`, `pendingPaymentChanged`, `recovery`, `recoveryExhausted`, `otherTab`, `checking`, `online` and `<svelte:window bind:online />`, if nothing else uses them. Replace `syncPendingPayment` with `pendingPayment = getPendingPayment()`. Add `verifyPendingOnArrival(): boolean`: when a pending record exists, it calls `window.location.replace(checkoutReturnUrl(orderId))` and returns `true`. Call it from `afterNavigate(({ type }) => …)` only when `type === "enter"`, and from `pageshow` when `event.persisted`. When it redirects, skip `loadWallet()`. The `storage` listener re-reads `getPendingPayment()`. If the saved order changed from a non-null one, it calls `disposeCheckout?.()`, sets `isSubmitting = false` and calls `loadWallet()`. Banner: keep the title "Payment still pending". Body: "If you already paid, check its status before trying again. Cancelling here won't reverse a payment." Buttons: **Check status** (`goto(checkoutReturnUrl(orderId))`) and the existing **Cancel this attempt**. Keep the checkout `onClose` → `location.assign(checkoutReturnUrl(orderId))` and the legacy `?payment` redirect.
- [ ] **Step 5: Run** `npm run check && npm test && npm run test:e2e`. Expect 0 svelte-check errors, all unit tests to pass, and all e2e tests to pass (including Task 3's test and the existing "closed payment sheet" test).
- [ ] **Step 6: Commit** `fix: verify every wallet payment return on the callback page`.
