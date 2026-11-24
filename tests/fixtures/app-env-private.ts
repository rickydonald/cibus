// Stand-in for SvelteKit's `$app/env/private` in isolated Node tests.
export let FOODCOURT_API_BASE_URL: string | undefined;

export function setFoodcourtApiBaseUrl(value: string | undefined) {
    FOODCOURT_API_BASE_URL = value;
}
