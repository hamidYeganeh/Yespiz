import { Capacitor, CapacitorHttp } from "@capacitor/core";
const base =
  process.env.NEXT_PUBLIC_YESPIZ_API_URL ||
  (process.env.NODE_ENV === "development"
    ? "http://localhost:7030/api/v1"
    : "/api/v1");
export async function api<T>(
  path: string,
  body?: unknown,
  token?: string,
  key?: string,
  method = body ? "POST" : "GET",
): Promise<T> {
  const url = base + "/courier/" + path;
  const headers = {
    ...(token ? { Authorization: "Bearer " + token } : {}),
    ...(body ? { "Content-Type": "application/json" } : {}),
    ...(key ? { "Idempotency-Key": key } : {}),
  };
  if (Capacitor.isNativePlatform()) {
    const result = await CapacitorHttp.request({
      url,
      method,
      headers,
      data: body,
      connectTimeout: 15000,
      readTimeout: 15000,
      disableRedirects: true,
    });
    if (result.status === 503 && result.data?.message === "CATALOG_ONLY")
      throw Error("CATALOG_ONLY");
    if (result.status < 200 || result.status >= 300)
      throw Error(String(result.status));
    return result.data;
  }
  const res = await fetch(url, {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
    headers,
    body: JSON.stringify(body),
  });
  if (res.status === 503 && (await res.json().catch(() => null))?.message === "CATALOG_ONLY")
    throw Error("CATALOG_ONLY");
  if (!res.ok) throw Error(String(res.status));
  return res.json();
}
