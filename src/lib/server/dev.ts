import { env as runtime } from "node:process";
import { dev } from "$app/env";
import * as env from "$app/env/private";

// Vite preview serves the production bundle, so dev alone would disable mock previews.
export const DEV_MODE = env.DEV_MODE === "true" && (dev || runtime.npm_lifecycle_event === "preview");

if (env.DEV_MODE === "true" && !DEV_MODE) {
    console.warn("DEV_MODE ignored outside Vite dev and npm run preview. Authentication is enabled.");
}
