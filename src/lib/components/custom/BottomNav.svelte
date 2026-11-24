<script lang="ts">
    import { page } from "$app/state";
    import {
        SearchIcon,
        ReceiptTextIcon,
        WalletIcon,
        HouseIcon,
        SettingsIcon,
    } from "@lucide/svelte";

    const tabs = [
        { href: "/view/home", label: "Home", icon: HouseIcon },
        { href: "/view/search", label: "Search", icon: SearchIcon },
        { href: "/view/history", label: "Orders", icon: ReceiptTextIcon },
        { href: "/view/wallet", label: "Wallet", icon: WalletIcon },
    ];

    const activePath = $derived(page.url.pathname);
</script>

<nav
    class="fixed bottom-0 left-0 right-0 z-40 border-t border-line bg-surface shadow-[0_-8px_24px_rgba(28,25,23,0.04)] lg:hidden"
    style="padding-right: var(--safe-area-inset-right); padding-bottom: var(--safe-area-inset-bottom); padding-left: var(--safe-area-inset-left);"
    aria-label="Main navigation"
>
    <div class="mx-auto flex h-16 max-w-md items-stretch justify-around px-2">
        {#each tabs as tab}
            {@const isActive = activePath === tab.href}
            <a
                href={tab.href}
                class="flex flex-1 flex-col items-center justify-center gap-1 transition-colors {isActive
                    ? 'text-primary-ink'
                    : 'text-ink-faint hover:text-ink-muted'}"
                aria-current={isActive ? "page" : undefined}
            >
                <!-- Bottom Nav Tab : ICON -->
                <span
                    class="flex h-8 w-14 items-center justify-center rounded-circle transition-colors {isActive
                        ? 'bg-primary-soft'
                        : ''}"
                >
                    <tab.icon size={19} strokeWidth={isActive ? 2.4 : 2} />
                </span>
                <!-- Bottom Nav Tab : TEXT -->
                <span
                    class="text-[11px] {isActive
                        ? 'font-bold'
                        : 'font-semibold'}"
                >
                    {tab.label}
                </span>
            </a>
        {/each}
    </div>
</nav>
