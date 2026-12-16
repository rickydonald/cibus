# Wallet payment return and verification — design

Date: 2026-12-16 · Scope: the return-and-verify half of wallet top-ups (the Worldline sheet and UPI app buttons are unchanged)

## Why

iPhone users who pay in a UPI app come back to the wallet page instead of the callback page. The wallet page then checks the payment itself, and after a success the balance only shows up when the user refreshes. The flow should match the earlier one: come back, see "Verifying…" on the callback page, then see the wallet with the new balance. It must never show a payment result the backend has not confirmed, and it must never let a second top-up start while one is still unresolved.

## Root causes

1. iOS often reloads the tab while the user is in the UPI app, so the app comes back at `/view/wallet`. Commit `688d657` made the wallet page verify in place there (`syncPendingPayment` → `pollPayment`) instead of sending the user to the callback page.
2. `GET /api/v1/wallet/payment-status` never clears the 20-second server cache of account and transactions (`src/lib/server/eatright-data.ts`). When a check returns SUCCESS and the wallet reloads, it gets the balance cached seconds earlier, from before the payment.

## Goals / non-goals / anti-goals

- Goal: one path. Any return to the app while a payment is unresolved goes to `/view/wallet/callback`, the only page that verifies.
- Goal: after a confirmed success, the wallet shows the new balance and the new transaction with no manual refresh.
- Non-goal: changing how the Worldline sheet, the UPI QR or the iPhone UPI app buttons open (`worldline-checkout.ts`, `UpiAppsSheet.svelte`).
- Anti-goal: success shown from anything but the backend's `SUCCESS` (not URL parameters, not the sheet's status code).
- Anti-goal: a second recharge starting while one is pending, in this tab or another.

## Approaches considered

- **Return and verify only (chosen).** The callback page is the only verifier, the wallet page sends users to it, and the cache is cleared on a final status. This fixes both causes and mostly deletes code.
- Rewrite the whole flow, including opening the sheet and the UPI buttons. Rejected: much bigger, and neither reported bug is in that part.
- Keep verifying in place on the wallet page and only fix the cache. Rejected: it keeps two verifiers, which is the opposite of the flow the user wants.

## Design

**Server, `api/v1/wallet/payment-status`:** when the backend reports `SUCCESS` or `FAILURE`, call `clearEatRightDataCache(accessToken)` before returning. The DEV_MODE branch stays as it is.

**Callback page (`/view/wallet/callback`), the only verifier:**
- It reads `orderid`, falling back to `order_id`. The URL is only a hint: the result always comes from the backend status.
- It checks immediately, then retries on the existing schedule (about 2 minutes: 3, 5, 8, 12, 15, 18, 20, 20, 20 s) using `createVisibilityPoller`, which pauses while the page is hidden or offline and checks again on return.
- `SUCCESS`: clear the pending record for this order, show "Payment successful" with the amount and new balance, then go to `/view/wallet` (replacing the history entry) after about 1.2 s or a tap on Continue.
- `FAILURE`: clear the pending record and show "Payment failed".
- Still pending once retries run out: show "Check again" and "Go to Wallet". The pending record stays, so the wallet keeps blocking new top-ups.

**Wallet page:**
- If a pending payment is saved and the wallet arrived by a full page load (SvelteKit navigation type `enter`) or came back from the back/forward cache (`pageshow` with `persisted`), go to `checkoutReturnUrl(orderId)` with `location.replace`. This is the fix for iOS reloads. In-app navigation (for example "Go to Wallet" on the callback page) does not redirect, so a still-pending payment cannot bounce the user between the two pages.
- While the sheet is open, the current return handling stays: Worldline's `returnUrl`, `responseHandler`, and iOS `watchUpiReturn` after a UPI-app handoff all lead to the callback page.
- The pending banner shows "Payment pending" with **Check status** (opens the callback page) and **Cancel** (clears only the local lock, with the existing "won't reverse a payment" note). The in-place poller, the "other tab" and "exhausted" states, and the storage-event mirroring are removed. A plain `storage` listener re-reads the pending record so other tabs lock and unlock.
- The legacy `?payment=…&order_id=…` redirect stays.

**Client modules:**
- `pending-payment.ts` shrinks to `{ orderId, returnPath, startedAt }` in `localStorage`, with an in-memory fallback, and keeps the 30-minute expiry. `get`, `set` and `clear(orderId?)` stay. Attempts, `unverified`, `recordPaymentAttempt`, `rememberCallbackOrder` and `pendingPaymentChanged` are removed.
- `payment-poller.ts` shrinks to one small `pollPayment` used only by the callback page (kept as a plain module so it stays unit-testable). Saved retry counts and the cross-tab "checking" lock go, since status checks are read-only and safe to run twice.
- When the backend confirms `PENDING` and nothing is saved (for example storage was lost on the gateway redirect), the callback page saves this order as pending, so the wallet still blocks a second top-up.
- `payment-lock.ts` keeps `withPaymentLock` and `startWalletRecharge`, which stop a second tab from starting a recharge.

## Tests

- Unit: rewrite `pending-payment.test.ts` for the smaller module, rewrite `payment-poller.test.ts` for the smaller poller (keep its `watchUpiReturn` and `startWalletRecharge` cases), and keep `wallet.test.ts` for `checkoutReturnUrl` and `walletPaymentOutcome`.
- e2e (`e2e/reliability.spec.mjs`): the existing "closed sheet settles" test goes through the callback page and ends on the wallet at ₹300 with no reload. New test: a saved pending payment plus loading `/view/wallet` lands on the callback page, then the wallet shows the new balance.

## Left to the builder

The exact banner copy and layout. How the callback page tells a check that failed on the network apart from a payment that is still pending: today both show as pending with a message, and that can stay.
