const MADRID = 'Europe/Madrid';

/** The hour of Madrid at which a business day ends. A night out that runs past midnight still belongs to its day. */
const DAY_ENDS_AT_HOUR = 6;

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: MADRID,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

/** The business date, YYYY-MM-DD, that the moment belongs to: before 06:00 in Madrid it is still the day before. */
export function businessDateOf(moment: Date): string {
  const parts = Object.fromEntries(clock.formatToParts(moment).map((part) => [part.type, part.value]));
  const day = new Date(Date.UTC(Number(parts['year']), Number(parts['month']) - 1, Number(parts['day'])));
  if (Number(parts['hour']) < DAY_ENDS_AT_HOUR) day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

/** True for a real calendar date written YYYY-MM-DD. */
export function isBusinessDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
}
