import { estimateRoutes } from './route-times.js';

const branches = [
  { id: 'a', point: { lng: 16, lat: 48 } },
  { id: 'b', point: { lng: 17, lat: 48 } },
];
const end = { lng: 16.5, lat: 48.2 };
afterEach(() => vi.unstubAllGlobals());
it('rounds seconds up and falls back per missing route', async () => {
  const request = vi
    .fn()
    .mockResolvedValue(
      Response.json({ code: 'Ok', durations: [[421], [null], [0]] }),
    );
  vi.stubGlobal('fetch', request);
  expect(await estimateRoutes(branches, end, 'test')).toEqual({ a: 8 });
  const url = request.mock.calls[0][0] as URL;
  expect(url.pathname).toBe(
    '/directions-matrix/v1/mapbox/driving/16,48;17,48;16.5,48.2',
  );
  expect(url.searchParams.get('destinations')).toBe('2');
});
it('skips missing credentials and tolerates provider errors', async () => {
  const request = vi.fn().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', request);
  expect(await estimateRoutes(branches, end, '')).toEqual({});
  expect(request).not.toHaveBeenCalled();
  expect(await estimateRoutes(branches, end, 'test')).toEqual({});
});
