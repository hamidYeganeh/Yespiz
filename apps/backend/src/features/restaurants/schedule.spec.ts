import { calendar, openAt } from './schedule.js';

const hours = (start: string, end: string) => [{ start, end }];
const weekly = Array.from({ length: 7 }, () => hours('22:00', '02:00'));
const zone = 'Europe/Vienna';
it('uses local midnight, holiday overrides and exclusive closing times', () => {
  const normal = calendar.parse({ weekly, exceptions: {} });
  expect(openAt(normal, zone, new Date('2026-01-01T00:59:00Z'))).toBe(true);
  expect(openAt(normal, zone, new Date('2026-01-01T01:00:00Z'))).toBe(false);
  const holiday = calendar.parse({
    weekly,
    exceptions: { '2026-01-01': [], '2026-01-02': hours('12:00', '16:00') },
  });
  expect(openAt(holiday, zone, new Date('2026-01-01T00:15:00Z'))).toBe(false);
  expect(openAt(holiday, zone, new Date('2026-01-02T11:00:00Z'))).toBe(true);
  expect(openAt(holiday, zone, new Date('2026-01-02T15:00:00Z'))).toBe(false);
});
it('handles the missing and repeated Vienna hour using the city clock', () => {
  const schedule = calendar.parse({
    weekly: Array.from({ length: 7 }, () => hours('02:00', '03:00')),
    exceptions: {},
  });
  for (const instant of ['2026-03-29T00:59Z', '2026-03-29T01:00Z'])
    expect(openAt(schedule, zone, new Date(instant))).toBe(false);
  for (const instant of ['2026-10-25T00:30Z', '2026-10-25T01:30Z'])
    expect(openAt(schedule, zone, new Date(instant))).toBe(true);
});
it('rejects invalid dates, impossible times and overlapping intervals', () => {
  for (const periods of [
    hours('24:00', '02:00'),
    hours('10:00', '10:00'),
    [...hours('09:00', '12:00'), ...hours('11:00', '13:00')],
  ]) {
    expect(
      calendar.safeParse({ weekly, exceptions: { '2026-01-01': periods } })
        .success,
    ).toBe(false);
  }
  expect(
    calendar.safeParse({ weekly, exceptions: { '2026-02-30': [] } }).success,
  ).toBe(false);
});
