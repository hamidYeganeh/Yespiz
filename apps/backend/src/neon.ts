// The existing Vercel integration belongs to a different application.
// Keep every connection in an explicit schema without public fallback.
export function rideDatabase(raw?: string) {
  if (!raw) throw Error('Neon direct connection is missing');
  const url = new URL(raw);
  if (!['postgres:', 'postgresql:'].includes(url.protocol))
    throw Error('Invalid database URL');
  url.searchParams.set('options', '-c search_path=yespiz_ride');
  return url.href;
}
if (process.env.YESRIDE_NEON === '1') {
  process.env.DATABASE_URL = rideDatabase(
    process.env.CUSTOMER_AUTH_DATABASE_DATABASE_URL_UNPOOLED,
  );
}
