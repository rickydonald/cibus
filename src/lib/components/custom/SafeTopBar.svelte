<script lang="ts">
    // iPhone tints the status bar from a fixed element at the very top. "red" pages keep it
    // red while their red top is in view; every page gets a frosted strip once content scrolls
    // under the notch, so nothing shows sharp up there.
    let { tone = "red" }: { tone?: "red" | "canvas" } = $props();
    let scrollY = $state(0);
</script>

<svelte:window bind:scrollY />

<div
    class="safe-top-bar pointer-events-none fixed inset-x-0 top-0 z-30 lg:hidden"
    class:red={tone === "red"}
    class:scrolled={scrollY > 40}
    aria-hidden="true"
></div>

<style>
    .safe-top-bar {
        height: var(--safe-area-inset-top);
        background-color: color-mix(in srgb, var(--color-canvas) 85%, transparent);
        -webkit-backdrop-filter: blur(16px) saturate(1.4);
        backdrop-filter: blur(16px) saturate(1.4);
        transition: background-color 200ms ease;
    }
    .safe-top-bar.red:not(.scrolled) {
        background-color: var(--color-primary);
    }
</style>
