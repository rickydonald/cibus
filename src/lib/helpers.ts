import coffee from "#lib/assets/outlet-icons/coffee.svg"
import fish from "#lib/assets/outlet-icons/fish.svg";
import hotpot from "#lib/assets/outlet-icons/hotbowl.svg";
import kebab from "#lib/assets/outlet-icons/kebab.svg";
import traditional from "#lib/assets/outlet-icons/wheat.svg";
import bun from "#lib/assets/outlet-icons/bakery.svg";
import ricebowl from "#lib/assets/outlet-icons/ricebowl.svg";
import juice from "#lib/assets/outlet-icons/juice.svg";
import chocolate_bar from "#lib/assets/outlet-icons/chocolate-bar.svg"

const OUTLET_ICON_BASE_URL =
    "https://rickydonald.github.io/shusseki-assets/cibus/outlet-icons";

// Bundled icons, shown when the hosted icon cannot load.
const fallbackIcons: Record<string, string> = {
    "1": coffee,
    "2": fish,
    "3": hotpot,
    "4": kebab,
    "5": traditional,
    "6": bun,
    "7": juice,
    "8": ricebowl,
    "9": chocolate_bar,
};

/** Hosted icon for a counter, e.g. counter_3.svg, so icons change without a release. */
function mapStoreIcon(shopNo: string): string {
    return `${OUTLET_ICON_BASE_URL}/counter-${encodeURIComponent(shopNo)}.svg`;
}

/** `onerror` handler for counter icons: swaps a failed hosted icon for the bundled one. */
function useFallbackStoreIcon(event: Event) {
    const img = event.currentTarget as HTMLImageElement;
    const shopNo = img.src.match(/\/counter-([^/]+)\.svg$/)?.[1];
    // Only hosted icons fall back, so a failing bundled icon cannot loop.
    if (shopNo === undefined) return;
    img.src = fallbackIcons[decodeURIComponent(shopNo)] ?? bun;
}

export default { mapStoreIcon, useFallbackStoreIcon };
