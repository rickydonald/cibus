export type ApiResult<T> =
    | { ok: true; data: T }
    | { ok: false; error: string; errorCode?: string };

// For endpoints returning JSON objects. List endpoints handle arrays separately.
export async function readApiResponse<T extends object>(
    response: Response,
    fallback: string,
    invalidResponse = fallback,
): Promise<ApiResult<T>> {
    const body = await response.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return { ok: false, error: invalidResponse };
    }
    if (!response.ok || body.error) {
        const error = [body.error, body.message].find(
            (message) => typeof message === "string" && message.trim(),
        );
        return {
            ok: false,
            error: error ?? fallback,
            errorCode: typeof body.errorCode === "string" ? body.errorCode : undefined,
        };
    }
    return { ok: true, data: body };
}
