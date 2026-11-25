import { browser } from "$app/env";

/**
 * Whether the app has lost its connection. Set by the browser's offline event
 * and by requests that never got a response (Wi-Fi without internet still
 * reports online); cleared by the online event or the next request that works.
 */
class Connection {
    lost = $state(false);
    /** Goes up once per drop, so a dismissed offline sheet is not reopened for the same drop. */
    drops = $state(0);

    #set(lost: boolean) {
        if (lost && !this.lost) this.drops++;
        this.lost = lost;
    }

    reportNetworkError() {
        this.#set(true);
    }

    reportOk() {
        if (this.lost) this.#set(false);
    }

    /** Listens for offline/online; returns the cleanup for an $effect. */
    start() {
        if (!browser) return;
        if (!navigator.onLine) this.#set(true);
        const offline = () => this.#set(true);
        const online = () => this.#set(false);
        window.addEventListener("offline", offline);
        window.addEventListener("online", online);
        return () => {
            window.removeEventListener("offline", offline);
            window.removeEventListener("online", online);
        };
    }
}

export const connection = new Connection();
