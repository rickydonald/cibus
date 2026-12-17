<script lang="ts">
    import { onMount } from "svelte";
    import { page } from "$app/state";
    import { toast } from "svelte-sonner";
    import { pollPayment, SLOW_PAYMENT_CHECK_MS } from "#lib/client/payment-poller.ts";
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
    let slow = $state(false);
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    function setChecking(active: boolean) {
        clearTimeout(slowTimer);
        checking = active;
        slow = false;
        if (active) slowTimer = setTimeout(() => slow = true, SLOW_PAYMENT_CHECK_MS);
    }
    let exhausted = $state(false);
    let canDismiss = $state(false);

    // Responsepayload.jsp uses `orderid`; keep accepting `order_id` for
    // callbacks and pending-payment links created by older app versions.
    // The URL is only a hint: the backend status decides the outcome.
    const gatewayStatus = page.url.searchParams.get("status")?.toUpperCase();
    const cancelled = page.url.searchParams.get("checkout") === "cancel" ||
        gatewayStatus === "CANCELLED" || gatewayStatus === "CANCELED";
    // Hosted Worldline returns FAILURE for both cancellation and other failures.
    const closed = cancelled || gatewayStatus === "FAILURE";
    let orderId = $state(
        page.url.searchParams.get("orderid")?.trim() ||
        page.url.searchParams.get("order_id")?.trim() ||
        "");
    let verifyState = $state<VerifyState>("verifying");
    let balance = $state<string | null>(null);
    let verifiedAmount = $state<string | null>(null);
    let message = $state<string | null>(null);
    // While automatic checks run, a pending answer is normal: keep the calm "confirming" view.
    const waiting = $derived(
        verifyState === "verifying" || (verifyState === "pending" && !!orderId && !exhausted),
    );

    function dismissUnpaidAttempt() {
        // Only dismiss this local attempt. A gateway debit cannot be reversed here.
        poller?.stop();
        clearPendingPayment(orderId);
        return goto("/view/wallet", { replaceState: true });
    }

    function continueAfterSuccess() {
        clearTimeout(continueTimer);
        return goto("/view/wallet", { replaceState: true });
    }

    onMount(() => {
        const pending = getPendingPayment();
        if (!orderId && closed && pending) orderId = pending.orderId;
        if (!orderId) {
            message = "The payment returned without an order ID, so it could not be verified.";
            verifyState = "pending";
            return;
        }
        // Reserve the attempt before the first request, even offline or if the
        // user leaves immediately. A URL never establishes payment success.
        if (!pending) setPendingPayment(orderId, "/view/wallet");
        const manual = page.url.searchParams.get("manual") === "1";
        if (document.hidden || !navigator.onLine) verifyState = "pending";
        poller = pollPayment((signal) => getPaymentStatus(orderId, signal), (data, done, error) => {
            exhausted = done;
            canDismiss = closed && done && data.status === "PENDING";
            message = error ?? null;
            verifyState = walletPaymentOutcome(data.status);
            if (verifyState === "pending") return;

            clearPendingPayment(orderId);
            if (verifyState === "success") {
                if (typeof data.balance === "number") balance = data.balance.toFixed(2);
                const amount = Number(data.transaction?.amount);
                verifiedAmount = Number.isFinite(amount) && amount > 0 ? amount.toFixed(2) : null;
                toast.success("Payment completed successfully!", { duration: 3000 });
                continueTimer = setTimeout(() => void continueAfterSuccess(), CONTINUE_DELAY_MS);
            }
        }, setChecking, manual ? [] : closed ? [3000, 5000] : undefined);
        return () => {
            clearTimeout(continueTimer);
            poller?.stop();
        };
    });
</script>

<svelte:window bind:online />

<div class="min-h-screen text-ink antialiased flex items-center justify-center px-5">
    <div class="card w-full max-w-md p-6 text-center">
        {#if waiting}
            <div
                class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft border border-primary/10"
            >
                <Spinner size={24} class="text-primary-ink" />
            </div>
            <h1 class="mt-4 text-lg font-bold tracking-tight">
                {closed ? "Checkout closed" : "Confirming your payment"}
            </h1>
            <p class="mt-1 text-xs text-ink-muted">
                {#if closed}
                    Checking whether a payment went through before checkout closed.
                {:else}
                    Waiting for your bank to confirm. This usually takes a few seconds.
                {/if}
            </p>
            <p class="mt-3 text-[11px] text-ink-faint" role="status">
                {#if !online}
                    You're offline. We'll keep checking once you're back online.
                {:else if slow}
                    This check is taking longer than usual. You can check again without paying again.
                {:else if message}
                    Having trouble reaching the server. Retrying automatically…
                {:else}
                    Keep this page open. There's no need to pay again.
                {/if}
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
                {cancelled ? "Payment cancelled" : "Payment failed"}
            </h1>
            <p class="mt-1 text-xs text-ink-muted">
                {#if cancelled}
                    Your wallet wasn’t credited. If you approved a payment, check your wallet before trying again.
                {:else}
                    Your money was not added. If it was deducted, please visit the Food Court Manager.
                {/if}
            </p>
        {:else}
            <div
                class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-warning/10 border border-warning/20 text-warning"
            >
                <ClockIcon class="h-7 w-7" />
            </div>
            <h1 class="mt-4 text-lg font-bold tracking-tight">
                {closed ? "Checkout closed" : orderId ? "Still waiting for your bank" : "Payment status unknown"}
            </h1>
            <p class="mt-1 text-xs text-ink-muted">
                {#if canDismiss}
                    If you approved a payment, check again before paying. Dismissing this attempt won’t reverse a debit.
                {:else if orderId}
                    We couldn’t confirm your payment yet. Check again before making another payment.
                {:else}
                    {message}
                {/if}
            </p>
        {/if}

        {#if orderId && (verifyState === "pending" || slow)}
            <button
                class="mt-4 rounded-xl border border-primary/20 bg-primary-soft px-4 py-2 text-xs font-bold text-primary-ink transition-all hover:bg-primary hover:text-white active:scale-[0.96]"
                disabled={!online || (checking && !slow)}
                onclick={() => poller?.refresh()}
            >
                {!online ? "Offline — reconnect to check" : checking && !slow ? "Checking…" : "Check again"}
            </button>
        {/if}

        {#if canDismiss && !checking}
            <button
                type="button"
                class="mx-auto mt-1 block min-h-11 rounded-lg px-4 text-sm font-semibold text-primary-ink underline decoration-primary/50 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:bg-primary-soft"
                onclick={dismissUnpaidAttempt}
            >
                I didn’t pay<span class="sr-only"> — dismiss this attempt</span>
            </button>
        {/if}

        {#if orderId}
            <p class="mt-4 text-[11px] text-ink-faint font-mono">
                Order ID: {orderId}
            </p>
        {/if}

        {#if waiting}
            <button
                class="mt-5 w-full rounded-xl border border-line p-3 text-sm font-semibold text-ink-muted transition-all hover:bg-canvas active:scale-[0.99]"
                onclick={() => goto("/view/wallet", { replaceState: closed })}
            >
                Go to Wallet
            </button>
        {:else}
            <button
                class="mt-5 w-full rounded-xl bg-primary p-3 text-sm font-semibold text-white transition-all hover:bg-primary/90 active:scale-[0.99]"
                onclick={() =>
                    verifyState === "success"
                        ? continueAfterSuccess()
                        : goto("/view/wallet", { replaceState: closed })}
            >
                {verifyState === "success" ? "Continue" : "Go to Wallet"}
            </button>
        {/if}
    </div>
</div>
