import { z } from 'zod';

const point = z.object({
  lng: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
});
type Branch = Record<string, unknown>;
function coordinates(input: unknown) {
  const parsed = point.safeParse(input);
  if (parsed.success) return parsed.data.lng + ',' + parsed.data.lat;
}

// Missing entries deliberately use the branch's configured travel time.
export async function estimateRoutes(
  branches: Branch[],
  destination: unknown,
  token: string,
) {
  const end = coordinates(destination);
  const sources = branches.filter((b) => coordinates(b.point)).slice(0, 24);
  const times: Record<string, number> = {};
  if (!end || !sources.length || !token) return times;
  const path = [...sources.map((b) => coordinates(b.point)), end].join(';');
  const url = new URL(
    'https://api.mapbox.com/directions-matrix/v1/mapbox/driving/' + path,
  );
  url.searchParams.set('destinations', String(sources.length));
  url.searchParams.set('access_token', token);
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(1800),
      redirect: 'error',
    });
    if (!response.ok) return times;
    const data = await response.json();
    if (data?.code !== 'Ok' || !Array.isArray(data.durations)) return times;
    sources.forEach((source, i) => {
      const seconds = data.durations[i]?.[0];
      if (Number.isFinite(seconds) && seconds >= 0)
        times[String(source.id)] = Math.max(1, Math.ceil(seconds / 60));
    });
  } catch {
    // Do not log request URLs containing credentials or location data.
  }
  return times;
}
