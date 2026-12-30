export async function api<T>(
    path: string,
    token = '',
    data?: unknown,
    method = data === undefined ? 'GET' : 'POST',
    requestKey?: string,
): Promise<T> {
    const res = await fetch('/api/v1/' + path, {
        method,
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
        headers: {
            ...(token ? { Authorization: 'Bearer ' + token } : {}),
            ...(data === undefined
                ? {}
                : {
                      'Content-Type': 'application/json',
                      'Idempotency-Key': requestKey ?? crypto.randomUUID(),
                  }),
        },
        body: JSON.stringify(data),
    })
    if (!res.ok) {
        if (res.status === 503 && (await res.json().catch(() => null))?.message === 'CATALOG_ONLY')
            throw Error('CATALOG_ONLY')
        throw Error(String(res.status))
    }
    return res.json()
}
