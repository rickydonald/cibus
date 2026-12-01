<script lang="ts">
    import {
        ArrowDownLeftIcon,
        ArrowUpRightIcon,
        CalendarDaysIcon,
        ListIcon,
        MinusIcon,
        RotateCcwIcon,
    } from "@lucide/svelte";
    import { XCloseIcon } from "@untitled-theme/icons-svelte";
    import {
        cacheEatRightProfile,
        getCachedEatRightProfile,
        type CachedEatRightProfile,
    } from "#lib/client/eatright-profile.ts";
    import { onMount } from "svelte";
    import {
        fetchEatRight,
        redirectIfEatRightConnectRequired,
    } from "#lib/utils/eatright-client.ts";
    import { toast } from "svelte-sonner";
    import Spinner from "#lib/components/custom/Spinner.svelte";
    import SafeTopBar from "#lib/components/custom/SafeTopBar.svelte";
    import {
        clearPendingPayment,
        getPendingPayment,
        setPendingPayment,
        type PendingPayment,
    } from "#lib/client/pending-payment.ts";
    import {
        isValidRechargeAmount,
        isWalletCashTopup,
        isWalletRefund,
    } from "#lib/wallet.ts";

    type WalletTransaction = {
        date: string;
        amount: number;
        balance: number;
        sort_time: number;
        type: "CREDIT" | "DEBIT" | "Cash Topup" | "Aborted" | string;
        remarks: string;
    };

    type WalletPagination = {
        page: number;
        pageSize: number;
        hasMore: boolean;
        total: number;
    };

    let walletBalance = $state<string | null>(null);
    let profile = $state<CachedEatRightProfile | null>(null);
    let transactions = $state<WalletTransaction[]>([]);
    let amount = $state("");
    let isLoading = $state(true);
    let isLoadingMore = $state(false);
    let transactionPage = $state(1);
    let hasMoreTransactions = $state(false);
    let isSubmitting = $state(false);
    let pendingPayment = $state<PendingPayment | null>(null);
    let error = $state("");
    let message = $state("");
    let groupByDay = $state(true);
    const GROUP_BY_DAY_KEY = "kairos:eatright:wallet-group-by-day";

    function setGroupByDay(next: boolean) {
        groupByDay = next;
        try {
            localStorage.setItem(GROUP_BY_DAY_KEY, next ? "1" : "0");
        } catch {
            // Storage blocked: the choice lasts for this visit only.
        }
    }

    function splitPrice(value: number | string | null) {
        const num = Number(value);
        if (!Number.isFinite(num)) return { main: "--", decimal: "00" };
        const [main, decimal] = num.toFixed(2).split(".");
        return { main, decimal };
    }

    let displayBalance = $derived(splitPrice(walletBalance));

    function formatMain(main: string) {
        const num = Number(main);
        return Number.isFinite(num) ? String(num) : main;
    }

    function txVisual(transaction: WalletTransaction) {
        const normalized = transaction.type.toUpperCase();
        if (isWalletRefund(transaction.remarks)) {
            return {
                icon: RotateCcwIcon,
                chip: "bg-success-soft text-success",
                amount: "font-semibold text-success",
                sign: "+",
            };
        }
        if (
            normalized === "CREDIT" ||
            isWalletCashTopup(transaction.type, transaction.remarks)
        ) {
            return {
                icon: ArrowDownLeftIcon,
                chip: "bg-success-soft text-success",
                amount: "font-semibold text-success",
                sign: "+",
            };
        }
        if (normalized === "DEBIT") {
            return {
                icon: ArrowUpRightIcon,
                chip: "bg-danger-soft text-danger",
                amount: "font-semibold text-ink",
                sign: "−",
            };
        }
        return {
            icon: MinusIcon,
            chip: "bg-canvas text-ink-faint",
            amount: "font-medium text-ink-faint line-through",
            sign: "",
        };
    }

    function quickSelect(val: number) {
        amount = val.toString();
    }

    const MIN_RECHARGE = 1;

    // Whole rupees only: strip non-digits and unnecessary leading zeros.
    function sanitizeAmount(raw: string) {
        return raw.replace(/\D/g, "").replace(/^0+/, "");
    }

    function handleAmountInput(event: Event) {
        const input = event.currentTarget as HTMLInputElement;
        const clean = sanitizeAmount(input.value);
        amount = clean;
        // Keep the DOM in sync after removing non-digits or leading zeros.
        input.value = clean;
    }

    const amountValue = $derived(Number(amount));
    const isAmountValid = $derived(
        amount !== "" && isValidRechargeAmount(amountValue),
    );
    const isPaymentLocked = $derived(isSubmitting || pendingPayment !== null);

    function syncPendingPayment() {
        pendingPayment = getPendingPayment();
        // Browser back/forward cache restores isSubmitting=true from the page
        // that left for the gateway. The persisted record now owns the lock.
        isSubmitting = false;
    }

    function cancelPendingTransaction() {
        clearPendingPayment();
        pendingPayment = null;
        isSubmitting = false;
        error = "";
        message = "Pending payment attempt cancelled. You can add money again.";
        toast.success(message, { duration: 3000 });
    }

    async function loadWallet(options: { preserveError?: boolean } = {}) {
        isLoading = true;
        if (!options.preserveError) error = "";

        try {
            const [accountResponse, walletResponse] = await Promise.all([
                fetchEatRight("/api/v1/account/show"),
                fetchEatRight("/api/v1/wallet?page=1"),
            ]);

            const accountData = await accountResponse.json();
            const walletData = await walletResponse.json();

            if (!accountResponse.ok || accountData.error) {
                if (
                    await redirectIfEatRightConnectRequired(
                        accountData.errorCode,
                    )
                )
                    return;
                error = accountData.error ?? "Unable to load wallet balance.";
                return;
            }

            if (!walletResponse.ok || walletData.error) {
                if (
                    await redirectIfEatRightConnectRequired(
                        walletData.errorCode,
                    )
                )
                    return;
                error =
                    walletData.error ?? "Unable to load wallet transactions.";
                return;
            }

            walletBalance = accountData.walletBalance ?? "0.00";
            profile =
                cacheEatRightProfile(accountData.name, accountData.userid) ??
                profile;
            transactions = Array.isArray(walletData.transactions)
                ? walletData.transactions
                : [];
            const pagination = walletData.pagination as
                | Partial<WalletPagination>
                | undefined;
            transactionPage = Number(pagination?.page) || 1;
            hasMoreTransactions = pagination?.hasMore === true;
        } catch {
            error = "Unable to load wallet.";
        } finally {
            isLoading = false;
        }
    }

    // Backend sends "20-06-2026 12:00 PM" (DD-MM-YYYY, IST): group by the day part, show the time part.
    const DAY_PATTERN = /^(\d{2})-(\d{2})-(\d{4})\s*(.*)$/;

    function dayLabel(date: Date): string {
        const today = new Date();
        const yesterday = new Date();
        yesterday.setDate(today.getDate() - 1);
        if (date.toDateString() === today.toDateString()) return "Today";
        if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
        return new Intl.DateTimeFormat("en-IN", {
            day: "numeric",
            month: "short",
            ...(date.getFullYear() !== today.getFullYear() && { year: "numeric" }),
        }).format(date);
    }

    // Unparseable dates land in "Earlier" and keep their full text.
    function transactionTime(tx: WalletTransaction): string {
        return DAY_PATTERN.exec(tx.date ?? "")?.[4] || tx.date;
    }

    const transactionGroups = $derived.by(() => {
        if (!groupByDay) return [{ label: "", items: transactions }];
        const groups: { label: string; items: WalletTransaction[] }[] = [];
        for (const tx of transactions) {
            const match = DAY_PATTERN.exec(tx.date ?? "");
            const label = match
                ? dayLabel(new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1])))
                : "Earlier";
            const last = groups[groups.length - 1];
            if (last?.label === label) last.items.push(tx);
            else groups.push({ label, items: [tx] });
        }
        return groups;
    });

    function transactionKey(transaction: WalletTransaction): string {
        return [
            transaction.sort_time,
            transaction.date,
            transaction.amount,
            transaction.balance,
            transaction.type,
            transaction.remarks,
        ].join("|");
    }

    async function loadMoreTransactions() {
        if (isLoadingMore || !hasMoreTransactions) return;

        isLoadingMore = true;
        try {
            const response = await fetchEatRight(
                `/api/v1/wallet?page=${transactionPage + 1}`,
            );
            const data = await response.json();

            if (!response.ok || data.error) {
                if (await redirectIfEatRightConnectRequired(data.errorCode)) {
                    return;
                }
                throw new Error(data.error ?? "Unable to load more activity");
            }

            const nextTransactions: WalletTransaction[] = Array.isArray(
                data.transactions,
            )
                ? data.transactions
                : [];
            const existingKeys = new Set(transactions.map(transactionKey));
            transactions = [
                ...transactions,
                ...nextTransactions.filter(
                    (transaction) =>
                        !existingKeys.has(transactionKey(transaction)),
                ),
            ];

            const pagination = data.pagination as
                | Partial<WalletPagination>
                | undefined;
            transactionPage = Number(pagination?.page) || transactionPage + 1;
            hasMoreTransactions = pagination?.hasMore === true;
        } catch {
            toast.error("Unable to load more wallet activity.");
        } finally {
            isLoadingMore = false;
        }
    }

    async function rechargeWallet() {
        error = "";
        message = "";
        const depositAmount = Number(amount);

        if (pendingPayment) {
            error =
                "Cancel the pending transaction before starting another payment.";
            return;
        }

        if (!amount) {
            error = "Enter the recharge amount.";
            return;
        }

        if (!isValidRechargeAmount(depositAmount)) {
            error = `Recharge amount must be at least ₹${MIN_RECHARGE} and use whole rupees.`;
            return;
        }

        isSubmitting = true;
        try {
            const response = await fetchEatRight("/api/v1/wallet", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    amount: depositAmount,
                    confirmAmount: depositAmount,
                }),
            });
            const data = await response.json();

            if (!response.ok || data.error) {
                if (await redirectIfEatRightConnectRequired(data.errorCode))
                    return;
                error =
                    data.error ?? data.message ?? "Unable to start recharge.";
                isSubmitting = false;
                return;
            }

            if (data.status === "redirect" && data.url) {
                if (data.orderId) {
                    pendingPayment = setPendingPayment(
                        data.orderId,
                        "/view/wallet",
                    );
                }
                window.location.assign(data.url);
                return;
            }

            if (data.status === "success") {
                message = data.message ?? "Recharge updated.";
                amount = "";
                isSubmitting = false;
                toast.success(message, { duration: 3000 });
                await loadWallet();
                return;
            }

            error = data.message ?? "Unable to start recharge.";
            isSubmitting = false;
        } catch {
            error = "Unable to reach EatRight wallet.";
            isSubmitting = false;
        }
    }

    onMount(async () => {
        try {
            groupByDay = localStorage.getItem(GROUP_BY_DAY_KEY) !== "0";
        } catch {
            // Storage blocked: keep the default grouped view.
        }
        profile = getCachedEatRightProfile();
        const params = new URLSearchParams(window.location.search);
        const payment = params.get("payment");
        const paymentMessage = params.get("payment_message");
        const orderId = params.get("order_id");

        let verifiedStatus: string | null = null;
        if (orderId) {
            try {
                const response = await fetchEatRight(
                    `/api/v1/wallet/payment-status?order_id=${encodeURIComponent(orderId)}`,
                );
                const data = await response.json();
                if (response.ok) verifiedStatus = data.status;
            } catch {
                error = "Unable to verify the returned payment.";
            }
        }

        if (payment === "success" && verifiedStatus === "SUCCESS") {
            clearPendingPayment();
            pendingPayment = null;
            message = paymentMessage || "Payment completed successfully!";
            toast.success(message, { duration: 3000 });
            amount = "";
        } else if (payment) {
            clearPendingPayment();
            pendingPayment = null;
            error = paymentMessage || "Payment failed or was cancelled.";
            toast.error(error, { duration: 3000 });
        }

        if (payment) {
            history.replaceState({}, "", window.location.pathname);
        }
        await loadWallet({
            preserveError:
                !!payment &&
                !(payment === "success" && verifiedStatus === "SUCCESS"),
        });
    });

    onMount(() => {
        syncPendingPayment();
        window.addEventListener("pageshow", syncPendingPayment);
        window.addEventListener("storage", syncPendingPayment);
        return () => {
            window.removeEventListener("pageshow", syncPendingPayment);
            window.removeEventListener("storage", syncPendingPayment);
        };
    });

    let isRechargeInputFocused: HTMLInputElement;
    function shouldRechargeInputFocus() {
        const params = new URLSearchParams(window.location.search);
        const action = params.get("action");
        if (action === "add-money") {
            setTimeout(() => isRechargeInputFocused?.focus(), 500);
        }
    }
    function getShortAmount() {
        const params = new URLSearchParams(window.location.search);
        const shortAmount = params.get("shortAmount");
        if (shortAmount) {
            amount = atob(shortAmount);
        }
    }
    onMount(() => {
        shouldRechargeInputFocus();
        getShortAmount();
    });
</script>

<SafeTopBar tone="canvas" />

<div class="min-h-screen pt-(--safe-area-inset-top) text-ink antialiased">
    <div class="px-safe max-w-md mx-auto pt-5 lg:max-w-lg">
        <h1 class="flex h-10 items-center justify-center text-[17px] font-semibold tracking-tight text-ink">
            Eat Right <span class="ml-1 text-ink-faint/70">Wallet</span>
        </h1>

        <!-- Balance hero -->
        <section
            class="relative mt-5 overflow-hidden rounded-3xl bg-primary text-white shadow-float"
        >
            <div
                class="absolute inset-0 bg-[radial-gradient(circle_at_15%_0%,rgba(255,255,255,0.1),transparent_45%),radial-gradient(circle_at_100%_100%,rgba(255,255,255,0.06),transparent_40%)]"
            ></div>
            <div
                class="pointer-events-none absolute inset-0 rounded-3xl ring-1 ring-inset ring-white/10"
            ></div>

            <div
                class="relative z-10 flex flex-col items-center px-6 py-9 text-center"
            >
                <p
                    class="text-[10px] font-bold uppercase tracking-[0.24em] text-white/45"
                >
                    Wallet Balance
                </p>

                {#if isLoading}
                    <div
                        class="mt-3 h-13 w-44 animate-pulse rounded-2xl bg-white/10"
                    ></div>
                {:else}
                    <div
                        class="mt-3 flex items-baseline font-mono tabular-nums"
                    >
                        <span class="mr-1.5 text-2xl font-medium text-white/50"
                            >₹</span
                        >
                        <h1 class="text-[52px] font-medium leading-none">
                            {formatMain(displayBalance.main)}
                        </h1>
                        <span class="text-xl font-medium text-white/40"
                            >.{displayBalance.decimal}</span
                        >
                    </div>
                {/if}

                <div
                    class="mt-5 flex max-w-full min-w-0 items-center gap-2 rounded-circle bg-white/8 px-4 py-1.5 ring-1 ring-inset ring-white/10 font-mono!"
                >
                    <span
                        class="min-w-0 flex-1 truncate text-xs font-semibold text-white/85 tracking-widest uppercase"
                        title={profile?.name ?? "Eat Right user"}
                    >
                        {profile?.name ?? "Eat Right user"}
                    </span>
                    {#if profile?.userid}
                        <span
                            class="h-1 w-1 shrink-0 rounded-circle bg-white/30"
                        ></span>
                        <span
                            class="shrink-0 text-xs font-medium text-white/55 font-mono tabular-nums tracking-widest"
                        >
                            {profile.userid}
                        </span>
                    {/if}
                </div>
            </div>
        </section>

        <!-- Add money -->
        <section class="mt-6">
            <h2 class="section-label pl-4">Add Money</h2>

            <div class="card mt-2 p-5">
                <label
                    for="money_input"
                    class="flex cursor-text items-center gap-2 rounded-[20px] border border-line bg-canvas px-4 py-3.5 transition-all focus-within:border-primary focus-within:bg-surface focus-within:ring-2 focus-within:ring-primary/15"
                >
                    <span
                        class="text-2xl font-mono font-semibold text-ink-faint"
                        >₹</span
                    >
                    <input
                        id="money_input"
                        type="text"
                        inputmode="numeric"
                        autocomplete="off"
                        value={amount}
                        oninput={handleAmountInput}
                        disabled={isPaymentLocked}
                        class="w-full bg-transparent text-2xl font-semibold text-ink outline-none font-mono tabular-nums placeholder:text-ink-faint/50 disabled:opacity-50"
                        placeholder="0"
                        bind:this={isRechargeInputFocused}
                    />
                    {#if amount}
                        <button
                            type="button"
                            aria-label="Clear amount"
                            tabindex="-1"
                            onclick={() => (amount = "")}
                            disabled={isPaymentLocked}
                            class="grid h-6 w-6 shrink-0 place-items-center rounded-circle bg-line/70 text-ink-muted transition-colors hover:bg-line-strong"
                        >
                            <XCloseIcon class="h-3.5 w-3.5" />
                        </button>
                    {/if}
                </label>

                <div class="mt-3 grid grid-cols-4 gap-2">
                    {#each [20, 50, 100, 200] as value}
                        <button
                            type="button"
                            onclick={() => quickSelect(value)}
                            disabled={isPaymentLocked}
                            class={`h-9 rounded-circle text-[13px] font-semibold transition-all active:scale-95 disabled:opacity-50 ${
                                Number(amount) === value
                                    ? "bg-primary text-white"
                                    : "bg-primary-soft text-primary-ink hover:bg-primary/15"
                            }`}
                        >
                            ₹{value}
                        </button>
                    {/each}
                </div>

                {#if pendingPayment}
                    <div
                        class="mt-4 rounded-[20px] border border-warning/20 bg-warning/10 p-4"
                        role="status"
                    >
                        <p class="text-sm font-semibold text-ink">
                            Payment still pending
                        </p>
                        <p class="mt-1 text-xs leading-relaxed text-ink-muted">
                            If you closed the payment window or went back,
                            cancel this attempt to enable Add Money again. This
                            does not reverse a completed payment.
                        </p>
                        <button
                            type="button"
                            class="mt-3 h-10 w-full rounded-circle border border-danger/25 bg-surface text-sm font-semibold text-danger transition-colors hover:bg-danger-soft focus:outline-none focus:ring-2 focus:ring-danger/25"
                            onclick={cancelPendingTransaction}
                        >
                            Cancel transaction
                        </button>
                    </div>
                {/if}

                <div class="mt-5 flex flex-col gap-2">
                    <button
                        type="button"
                        class="btn-primary h-12 w-full rounded-circle text-sm"
                        onclick={rechargeWallet}
                        disabled={isPaymentLocked || !isAmountValid}
                    >
                        {#if isSubmitting}
                            <Spinner />
                        {/if}

                        <span>
                            {#if pendingPayment}
                                Payment pending
                            {:else if isSubmitting}
                                Starting Payment...
                            {:else if isAmountValid}
                                Add ₹{amountValue.toLocaleString("en-IN")}
                            {:else}
                                Add Money
                            {/if}
                        </span>
                    </button>
                </div>

                {#if error || message}
                    <p
                        class={`mt-4 text-center text-xs font-medium leading-relaxed ${error ? "text-danger" : "text-success"}`}
                    >
                        {error || message}
                    </p>
                {/if}
            </div>
        </section>

        <!-- Recent activity -->
        <section class="mt-6">
            <div class="flex items-center justify-between pr-2">
                <h2 class="section-label pl-4">Wallet Transactions</h2>
                <div
                    class="flex items-center gap-0.5 rounded-circle border border-line bg-canvas p-0.5"
                    role="radiogroup"
                    aria-label="Transaction layout"
                >
                    {#each [{ grouped: true, label: "Group by day", icon: CalendarDaysIcon }, { grouped: false, label: "Continuous list", icon: ListIcon }] as option}
                        <button
                            type="button"
                            role="radio"
                            aria-checked={groupByDay === option.grouped}
                            aria-label={option.label}
                            title={option.label}
                            class="grid h-7 w-7 place-items-center rounded-circle transition-all active:scale-90 {groupByDay ===
                            option.grouped
                                ? 'bg-surface text-ink shadow-sm'
                                : 'text-ink-faint hover:text-ink-muted'}"
                            onclick={() => setGroupByDay(option.grouped)}
                        >
                            <option.icon size={14} strokeWidth={2.25} />
                        </button>
                    {/each}
                </div>
            </div>

            {#if isLoading}
                <div class="card mt-2 overflow-hidden">
                    {#each Array(3) as _, i}
                        {#if i > 0}
                            <div
                                class="ml-17 border-t border-line/60"
                            ></div>
                        {/if}
                        <div class="flex items-center gap-3.5 p-4">
                            <div
                                class="h-9 w-9 shrink-0 animate-pulse rounded-circle bg-canvas"
                            ></div>
                            <div class="flex-1 space-y-2">
                                <div
                                    class="h-3.5 w-2/3 animate-pulse rounded bg-canvas"
                                ></div>
                                <div
                                    class="h-3 w-1/3 animate-pulse rounded bg-canvas"
                                ></div>
                            </div>
                        </div>
                    {/each}
                </div>
            {:else if transactions.length === 0}
                <div
                    class="card mt-2 p-8 text-center text-xs font-medium text-ink-faint"
                >
                    No transactions recorded yet.
                </div>
            {:else}
                {#each transactionGroups as group}
                    {#if group.label}
                        <h3 class="mt-3 pl-4 text-xs font-semibold text-ink-muted">
                            {group.label}
                        </h3>
                    {/if}
                    <div class="card mt-1.5 overflow-hidden">
                        {#each group.items as tx, i (transactionKey(tx))}
                            {@const parsedAmount = splitPrice(tx.amount)}
                            {@const parsedBalance = splitPrice(tx.balance)}
                            {@const visual = txVisual(tx)}
                            {#if i > 0}
                                <div class="ml-17 border-t border-line/60"></div>
                            {/if}
                            <article class="flex items-center gap-3.5 p-4">
                                <span
                                    class={`grid h-9 w-9 shrink-0 place-items-center rounded-circle ${visual.chip}`}
                                >
                                    <visual.icon size={16} strokeWidth={2.25} />
                                </span>

                                <div class="min-w-0 flex-1">
                                    <h4
                                        class="truncate text-sm font-semibold leading-snug text-ink"
                                    >
                                        {tx.remarks}
                                    </h4>
                                    <p
                                        class="mt-0.5 text-[11px] font-medium text-ink-faint"
                                    >
                                        {groupByDay ? transactionTime(tx) : tx.date}
                                    </p>
                                </div>

                                <div class="shrink-0 text-right">
                                    <p
                                        class={`text-sm font-mono tabular-nums ${visual.amount}`}
                                    >
                                        {visual.sign}₹{parsedAmount.main}.{parsedAmount.decimal}
                                    </p>
                                    <p
                                        class="mt-0.5 text-[10px] font-medium font-mono tabular-nums text-ink-faint"
                                    >
                                        Bal ₹{parsedBalance.main}.{parsedBalance.decimal}
                                    </p>
                                </div>
                            </article>
                        {/each}
                    </div>
                {/each}

                {#if hasMoreTransactions}
                    <div class="card mt-3 p-2">
                        <button
                            type="button"
                            class="flex h-10 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-primary-ink transition-colors hover:bg-primary-soft disabled:cursor-wait disabled:opacity-60"
                            onclick={loadMoreTransactions}
                            disabled={isLoadingMore}
                        >
                            {#if isLoadingMore}
                                <Spinner size={16} />
                            {/if}
                            Show more
                        </button>
                    </div>
                {/if}
            {/if}
        </section>
    </div>
</div>

