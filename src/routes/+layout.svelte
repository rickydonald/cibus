<script lang="ts">
	import "./layout.css";
	import "@ricky-donald/hades/styles.css"
	import favicon from "#lib/assets/logos/icon.png";
	import { Toaster } from "svelte-sonner";
	import { onMount } from "svelte";
	import { onNavigate } from "$app/navigation";
	import { page } from "$app/state";
	import { dev } from "$app/env";
	import { isHubRoute } from "#lib/nav.ts";
	import { install } from "#lib/client/install.svelte.ts";
	import { iosSplashScreens } from "#lib/pwa.ts";

	let { children } = $props();

	// Not in onMount: a child's onMount runs before its parent's, so pages
	// asking about install state on mount would beat the listener into place.
	// start() is browser-guarded and idempotent, so init is the safe spot.
	install.start();

	onMount(() => {

		// Remove authenticated API responses cached by older service workers.
		if ("caches" in window) {
			void caches.delete("api-cache");
		}

		if ("serviceWorker" in navigator) {
			if (dev) {
				void navigator.serviceWorker
					.getRegistrations()
					.then((registrations) =>
						Promise.all(
							registrations.map((registration) =>
								registration.unregister(),
							),
						),
					);
				return;
			}

			const hadController = navigator.serviceWorker.controller !== null;
			let reloadingForUpdate = false;
			navigator.serviceWorker.addEventListener("controllerchange", () => {
				// A first install should not refresh a page the user is already using.
				// Existing clients reload once so their HTML and hashed assets agree.
				if (!hadController || reloadingForUpdate) return;
				reloadingForUpdate = true;
				window.location.reload();
			});

			void navigator.serviceWorker
				.register("/service-worker.js", {
					// Kit 3 builds the worker as an ES module.
					type: "module",
					scope: "/",
					updateViaCache: "none",
				})
				.then((registration) => {
					const activate = (worker: ServiceWorker | null) => {
						if (
							worker?.state === "installed" &&
							navigator.serviceWorker.controller
						) {
							worker.postMessage({ type: "SKIP_WAITING" });
						}
					};

					if (registration.waiting) {
						registration.waiting.postMessage({
							type: "SKIP_WAITING",
						});
					}
					registration.addEventListener("updatefound", () => {
						const worker = registration.installing;
						worker?.addEventListener("statechange", () =>
							activate(worker),
						);
					});
					if (hadController) void registration.update();
				})
				.catch((error: unknown) => {
					console.warn("Service worker registration failed", error);
				});
		}
	});

	// Run a view transition across the hub <-> detail boundary (e.g. home
	// <-> order menu) so the floating cart bar, which is named on both
	// sides, morphs in place instead of hard-cutting with the page. The
	// rest of the page does a soft crossfade. CSS lives in layout.css.
	onNavigate((navigation) => {
		if (!document.startViewTransition) return;
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

		const from = navigation.from?.url.pathname;
		const to = navigation.to?.url.pathname;
		if (!from || !to) return;

		const isDetail = (p: string) =>
			p.startsWith("/view/") && !isHubRoute(p);
		const crosses =
			(isHubRoute(from) && isDetail(to)) ||
			(isDetail(from) && isHubRoute(to));
		if (!crosses) return;

		// Flag this transition so the page content swaps instantly and
		// only the shared floating cart bar morphs (see layout.css).
		document.documentElement.dataset.nav = "cart";

		return new Promise((resolve) => {
			const transition = document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
			void transition.finished
				.catch(() => {})
				.finally(() => {
					delete document.documentElement.dataset.nav;
				});
		});
	});
</script>

<svelte:head>
	<link rel="preconnect" href="https://fonts.googleapis.com" />
	<link
		rel="preconnect"
		href="https://fonts.gstatic.com"
		crossorigin="anonymous"
	/>
	<link
		href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,300..700;1,9..144,300..700&family=Geist+Mono:wght@400..700&family=Plus+Jakarta+Sans:wght@200..800&display=swap"
		rel="stylesheet"
	/>
	<link rel="icon" href={favicon} />
	<link rel="manifest" href="/manifest.json" />
	<!-- Home's awning runs under the status bar, so tint the browser chrome red there. -->
	<meta name="theme-color" content={page.url.pathname === "/view/home" ? "#e1320e" : "#f8f7f4"} />
	<meta
		name="viewport"
		content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover, user-scalable=no"
	/>
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-status-bar-style" content="default" />
	<meta name="apple-mobile-web-app-title" content="Eat Right" />
	<meta name="mobile-web-app-capable" content="yes" />
	<meta name="application-name" content="Eat Right" />
	<meta name="msapplication-TileColor" content="#f8f7f4" />
	<link
		rel="apple-touch-icon"
		sizes="180x180"
		href="/icons/apple-touch-icon-180.png"
	/>
	<link
		rel="apple-touch-icon"
		sizes="167x167"
		href="/icons/apple-touch-icon-167.png"
	/>
	<link
		rel="apple-touch-icon"
		sizes="152x152"
		href="/icons/apple-touch-icon-152.png"
	/>
	<link
		rel="apple-touch-icon-precomposed"
		sizes="114x114"
		href="/icons/apple-touch-icon-114.png"
	/>
	<link
		rel="apple-touch-icon-precomposed"
		sizes="57x57"
		href="/icons/apple-touch-icon-57.png"
	/>
	{#each iosSplashScreens as splash}
		<link
			rel="apple-touch-startup-image"
			href={splash.href}
			media={splash.media}
		/>
	{/each}
	<title>Eat Right - Loyola College</title>
</svelte:head>
<Toaster
	position="top-center"
	theme="light"
	closeButton
	duration={3500}
	gap={10}
	visibleToasts={3}
	offset={{ top: "calc(var(--safe-area-inset-top) + 1rem)" }}
	mobileOffset={{
		top: "calc(var(--safe-area-inset-top) + 0.75rem)",
		left: "0.75rem",
		right: "0.75rem",
	}}
	toastOptions={{
		classes: {
			toast: "eatright-toast",
			content: "eatright-toast-content",
			title: "eatright-toast-title",
			description: "eatright-toast-description",
			icon: "eatright-toast-icon",
			closeButton: "eatright-toast-close",
			actionButton: "eatright-toast-action",
			cancelButton: "eatright-toast-cancel",
		},
	}}
/>
{@render children()}
