// A response can disappear after acceptance, pickup or delivery was committed.
// Retry a transport failure once with the same operation key, never an HTTP rejection.
export async function sendTripCommand<T>(send: (key: string) => Promise<T>) {
  const key = crypto.randomUUID();
  try {
    return await send(key);
  } catch (error) {
    if (error instanceof Error && /^[1-5]\d\d$/.test(error.message))
      throw error;
    return send(key);
  }
}
