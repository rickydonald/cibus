<script lang="ts">
    import type { Snippet } from "svelte";

    // The page frame and brand live in routes/(auth)/+layout.svelte; this is
    // just the form column and footer that change from page to page.
    let { children, footer, swapKey }: {
        children: Snippet;
        footer?: Snippet;
        /** Changing this (e.g. a step name) fades the form in again. */
        swapKey?: unknown;
    } = $props();
</script>

<div class="mt-9">
    {#key swapKey}
        <div class="auth-swap">
            {@render children()}
        </div>
    {/key}
</div>

<div class="auth-swap mt-auto pt-9 sm:mt-10 sm:pt-0">
    {#if footer}
        {@render footer()}
    {/if}
</div>

<style>
    /* Plays whenever the form mounts: a new auth page or a new step. */
    @media (prefers-reduced-motion: no-preference) {
        .auth-swap {
            animation: auth-swap 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        @keyframes auth-swap {
            from {
                opacity: 0;
                transform: translateY(8px);
            }
        }
    }
</style>
