<script lang="ts">
    import LoyolaCollegeLogo from "#lib/assets/logos/loyola-logo.webp";
    import type { Snippet } from "svelte";

    let { children }: { children: Snippet } = $props();
</script>

<!--
    Shared by /login, /register and /forgot-password. The brand is mounted once
    here and never copied or animated between pages, so it cannot ghost or jump;
    only the form below changes (AuthShell fades it in). The column is pinned to
    the top so the logo sits at the same height on every page.
-->
<main class="flex min-h-screen supports-[min-height:100dvh]:min-h-dvh flex-col bg-surface">
    <div
        class="mx-auto flex w-full max-w-106 flex-1 flex-col px-6 pb-[max(1.75rem,var(--safe-area-inset-bottom))] pt-[calc(var(--safe-area-inset-top)+2.25rem)] sm:px-8 sm:pb-16 sm:pt-20"
    >
        <div class="auth-rise flex items-center justify-center gap-3">
            <img
                src={LoyolaCollegeLogo}
                alt="Loyola College"
                width="64"
                height="64"
                class="h-16 w-auto object-contain"
            />
            <div class="text-left leading-none">
                <p class="text-[22px] font-bold tracking-[-0.015em] text-ink">
                    Eat Right
                </p>
                <p
                    class="mt-1.5 text-[10px] font-bold uppercase tracking-[0.22em] text-ink-faint"
                >
                    Loyola College
                </p>
            </div>
        </div>

        {@render children()}
    </div>
</main>

<style>
    /* First load only: this layout stays mounted while moving between auth pages. */
    @media (prefers-reduced-motion: no-preference) {
        .auth-rise {
            animation: auth-rise 560ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        @keyframes auth-rise {
            from {
                opacity: 0;
                transform: translateY(14px);
            }
        }
    }
</style>
