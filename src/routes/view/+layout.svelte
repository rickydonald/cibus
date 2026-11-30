<script lang="ts">
    import { page } from "$app/state";
    import { isHubRoute } from "#lib/nav.ts";
    import BottomNav from "#lib/components/custom/BottomNav.svelte";
    import SideNav from "#lib/components/custom/SideNav.svelte";
    import { cart } from "#lib/store/cart.svelte.ts";
    import OfflineGame from "#lib/components/custom/OfflineGame.svelte";
    import { connection } from "#lib/client/connection.svelte.ts";
    import { game } from "#lib/client/offline-game.svelte.ts";
    import { untrack } from "svelte";
    import { toast } from "svelte-sonner";

    let { data, children }: {
        data: { userid: string };
        children: import("svelte").Snippet;
    } = $props();

    $effect(() => cart.scopeToUser(data.userid));

    // Pickup codes, checkout and payment results must stay visible offline.
    const NO_GAME_ROUTES = ["/view/cart", "/view/confirmation", "/view/wallet/callback"];
    let shownForDrop = 0;

    $effect(() => connection.start());

    $effect(() => {
        const allowed = !NO_GAME_ROUTES.some((route) => page.url.pathname.startsWith(route));
        if (connection.lost && allowed && connection.drops > shownForDrop) {
            shownForDrop = connection.drops;
            // Already playing (opened from search): leave that game alone.
            if (!untrack(() => game.open)) {
                game.fromDrop = true;
                game.open = true;
            }
        }
    });

    $effect(() => {
        if (!connection.lost && untrack(() => game.open && game.fromDrop)) {
            game.open = false;
            toast.success("You're back online");
        }
    });

    const showBottomNav = $derived(isHubRoute(page.url.pathname));
</script>

<SideNav />

<div class="lg:pl-68">
    {#if showBottomNav}
        <div class="hub-page-shell">
            {@render children()}
        </div>
    {:else}
        {@render children()}
    {/if}
</div>

{#if showBottomNav}
    <BottomNav />
{/if}

<OfflineGame bind:open={game.open} />
