<script lang="ts">
    import { onMount } from "svelte";
    import { page } from "$app/state";
    import { toast } from "svelte-sonner";
    import { pollPayment } from "#lib/client/payment-poller.ts";
    import { goto } from "$app/navigation";
    import {
        CheckCircleIcon,
        XCircleIcon,
        ClockIcon,
    } from "@untitled-theme/icons-svelte";
    import { getPaymentStatus } from "#lib/client/eatright-client.ts";
    import { clearPendingPayment, getPendingPayment, setPendingPayment } from "#lib/client/pending-payment.ts";
    import { walletPaymentOutcome } from "#lib/wallet/payment-status.ts";
    import Spinner from "#lib/components/custom/Spinner.svelte";

    type VerifyState = "verifying" | "success" | "failed" | "pending";

    const CONTINUE_DELAY_MS = 1200;

    let poller: ReturnType<typeof pollPayment> | undefined;
    let continueTimer: ReturnType<typeof setTimeout> | undefined;
    let online = $state(true);
    let checking = $state(false);
    let exhausted = $state(false);

    // Responsepayload.jsp uses `orderid`; keep accepting `order_id` for
    // callbacks and pending-payment links created by older app versions.
    // The URL is only a hint: the backend status decides the outcome.
    const orderId =
        page.url.searchParams.get("orderid") ??
        page.url.searchParams.get("order_id") ??
        "";
    let verifyState = $state<VerifyState>("verifying");
    let balance = $state<string | null>(null);
    let verifiedAmount = $state<string | null>(null);
    let message = $state<string | null>(null);

    function continueAfterSuccess() {
        clearTimeout(continueTimer);
        return goto("/view/wallet", { replaceState: true });
    }

    onMount(() => {
        if (!orderId) {
            message = "The payment returned without an order ID, so it could not be verified.";
            verifyState = "pending";
            return;
        }
        if (document.hidden || !navigator.onLine) verifyState = "pending";
        poller = pollPayment((signal) => getPaymentStatus(orderId, signal), (data, done, error) => {
            exhausted = done;
            message = error ?? null;
            verifyState = walletPaymentOutcome(data.status);
            if (verifyState === "pending") {
                // Storage can be lost on the way back from the gateway; keep blocking a second top-up.
                if (data.status === "PENDING" && !getPendingPayment()) setPendingPayment(orderId, "/view/wallet");
                return;
            }

            clearPendingPayment(orderId);
            if (verifyState === "success") {
                if (typeof data.balance === "number") balance = data.balance.toFixed(2);
                const amount = Number(data.transaction?.amount);
                verifiedAmount = Number.isFinite(amount) && amount > 0 ? amount.toFixed(2) : null;
                toast.success("Payment completed successfully!", { duration: 3000 });
                continueTimer = setTimeout(() => void continueAfterSuccess(), CONTINUE_DELAY_MS);
            }
        }, (active) => checking = active);
        return () => {
            clearTimeout(continueTimer);
            poller?.stop();
        };
    });
</script>

<svelte:window bind:online />

<div class="min-h-screen text-ink antialiased flex items-center justify-center px-5">
    <div class="card w-full max-w-md p-6 text-center">
        {#if verifyState === "verifying"}
            <div
                class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft border border-primary/10"
            >
                <Spinner size={24} class="text-primary-ink" />
            </div>
            <h1 class="mt-4 text-lg font-bold tracking-tight">
                Verifying payment…
            </h1>
            <p class="mt-1 text-xs text-ink-muted">
                Confirming your recharge with the Foodcourt.
            </p>
        {:else if verifyState === "success"}
            <div
                class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-success/10 border border-success/20 text-success"
            >
                <CheckCircleIcon class="h-7 w-7" />
            </div>
            <h1 class="mt-4 text-lg font-bold tracking-tight">
                Payment successful
            </h1>
            <p class="mt-1 text-xs text-ink-muted">
                {#if verifiedAmount}₹{verifiedAmount} has been added to your wallet.{:else}Your
                    wallet has been recharged.{/if}
            </p>
            <p class="mt-1 text-[11px] text-ink-faint">
                Continuing automatically…
            </p>
            {#if balance}
                <p class="mt-3 text-sm font-semibold font-mono tabular-nums">
                    New balance: ₹{balance}
                </p>
            {/if}
        {:else if verifyState === "failed"}
            <div
                class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-danger/10 border border-danger/20 text-danger"
            >
                <XCircleIcon class="h-7 w-7" />
            </div>
            <h1 class="mt-4 text-lg font-bold tracking-tight">
                Payment failed
            </h1>
            <p class="mt-1 text-xs text-ink-muted">
                Your money was not added. If it was deducted, please visit the Food Court Manager.
            </p>
        {:else}
            <div
                class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-warning/10 border border-warning/20 text-warning"
            >
                <ClockIcon class="h-7 w-7" />
            </div>
            <h1 class="mt-4 text-lg font-bold tracking-tight">
                Payment pending
            </h1>
            <p class="mt-1 text-xs text-ink-muted">
                {message ??
                    "We couldn't confirm the payment yet. It may take a moment to reflect."}
            </p>
            {#if orderId}
                <p class="mt-1 text-[11px] text-ink-faint">
                    {exhausted ? "Automatic checks have ended. Check again before paying again." : "We'll check automatically while you're online and this page is open."}
                </p>
                <button
                    class="mt-4 rounded-xl border border-primary/20 bg-primary-soft px-4 py-2 text-xs font-bold text-primary-ink transition-all hover:bg-primary hover:text-white active:scale-[0.96]"
                    disabled={!online || checking}
                    onclick={() => poller?.refresh()}
                >
                    {!online ? "Offline — reconnect to check" : checking ? "Checking…" : "Check again"}
                </button>
            {/if}
        {/if}

        {#if orderId}
            <p class="mt-4 text-[11px] text-ink-faint font-mono">
                Order ID: {orderId}
            </p>
        {/if}

        {#if verifyState !== "verifying"}
            <button
                class="mt-5 w-full rounded-xl bg-primary p-3 text-sm font-semibold text-white transition-all hover:bg-primary/90 active:scale-[0.99]"
                onclick={() =>
                    verifyState === "success"
                        ? continueAfterSuccess()
                        : goto("/view/wallet")}
            >
                {verifyState === "success" ? "Continue" : "Go to Wallet"}
            </button>
        {/if}
    </div>
</div>
