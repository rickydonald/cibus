<script lang="ts">
    import { goto } from "$app/navigation";
    import { page } from "$app/state";
    import {
        SearchIcon,
        ReceiptTextIcon,
        WalletIcon,
        HouseIcon,
    } from "@lucide/svelte";

    const tabs = [
        { href: "/view/home", label: "Home", icon: HouseIcon },
        { href: "/view/history", label: "Orders", icon: ReceiptTextIcon },
        { href: "/view/wallet", label: "Wallet", icon: WalletIcon },
    ];

    const activePath = $derived(page.url.pathname);
    const searchActive = $derived(activePath === "/view/search");
    const activeIndex = $derived(tabs.findIndex((tab) => tab.href === activePath));

    // iOS only raises the keyboard for focus() inside the tap, so focus a hidden
    // input now; the Search page moves focus to its real field and removes this.
    function openSearch(event: MouseEvent) {
        event.preventDefault();
        if (searchActive) {
            document.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
            return;
        }
        const proxy = document.createElement("input");
        proxy.id = "search-focus-proxy";
        proxy.setAttribute("aria-hidden", "true");
        proxy.tabIndex = -1;
        proxy.style.cssText =
            "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;";
        document.body.appendChild(proxy);
        proxy.focus();
        goto("/view/search?focus=1");
    }
</script>

<!-- Frosted fade so content softens as it scrolls under the floating bar. -->
<div class="nav-scrim pointer-events-none fixed inset-x-0 bottom-0 z-30 lg:hidden" aria-hidden="true"></div>

<nav
    class="nav-float fixed inset-x-0 z-40 lg:hidden"
    style="padding-right: var(--safe-area-inset-right); padding-left: var(--safe-area-inset-left);"
    aria-label="Main navigation"
>
    <div class="mx-auto flex max-w-md items-center gap-3 px-5">
        <div
            class="relative flex h-16 flex-1 items-stretch gap-1 rounded-circle border border-line bg-surface/85 p-1.5 shadow-[0_10px_30px_-12px_rgba(28,25,23,0.28),0_2px_6px_rgba(28,25,23,0.06)] backdrop-blur-xl backdrop-saturate-150"
            style:--active-index={Math.max(activeIndex, 0)}
        >
            <!-- One highlight that slides to the open tab; hidden while on Search. -->
            <span
                class="tab-highlight pointer-events-none absolute inset-y-1.5 left-1.5 rounded-circle bg-primary-soft"
                class:is-hidden={activeIndex < 0}
                aria-hidden="true"
            ></span>
            {#each tabs as tab}
                {@const isActive = activePath === tab.href}
                <a
                    href={tab.href}
                    class="relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-circle transition-[color,scale] duration-300 active:scale-95 {isActive
                        ? 'text-primary-ink'
                        : 'text-ink-muted hover:text-ink'}"
                    aria-current={isActive ? "page" : undefined}
                >
                    <tab.icon size={20} strokeWidth={isActive ? 2.3 : 1.9} />
                    <span class="text-[11px] {isActive ? 'font-bold' : 'font-semibold'}">
                        {tab.label}
                    </span>
                </a>
            {/each}
        </div>

        <!--
            Search gets its own button, where a compose "+" would sit. Same white
            material as the bar so the two read as the same height (a solid red disc
            looks bigger than it is); it turns red while Search is open.
        -->
        <a
            href="/view/search?focus=1"
            onclick={openSearch}
            class="grid h-16 w-16 shrink-0 place-items-center rounded-circle border shadow-[0_10px_30px_-12px_rgba(28,25,23,0.28),0_2px_6px_rgba(28,25,23,0.06)] backdrop-blur-xl backdrop-saturate-150 transition-[background-color,border-color,color,scale] duration-300 active:scale-95 {searchActive
                ? 'border-primary bg-primary text-white'
                : 'border-line bg-surface/85 text-primary-ink'}"
            aria-label="Search"
            aria-current={searchActive ? "page" : undefined}
        >
            <SearchIcon size={22} strokeWidth={2.2} />
        </a>
    </div>
</nav>

<style>
    .nav-float {
        bottom: var(--bottom-nav-gap);
    }

    /* Three equal tabs with a 4px gap: one slot is a third of the row minus its share of the gaps. */
    .tab-highlight {
        width: calc((100% - 0.75rem - 0.5rem) / 3);
        transform: translateX(calc(var(--active-index) * (100% + 0.25rem)));
        transition:
            transform 420ms cubic-bezier(0.32, 0.72, 0, 1),
            opacity 220ms ease,
            scale 220ms ease;
    }

    .tab-highlight.is-hidden {
        opacity: 0;
        scale: 0.85;
    }

    @media (prefers-reduced-motion: reduce) {
        .tab-highlight {
            transition: opacity 150ms ease;
        }
    }
</style>
