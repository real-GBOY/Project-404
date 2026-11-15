import { TODAY } from './data';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const toDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`);

/** "14 Nov" or "14 Nov 2027" when not this year. */
export function day(iso: string) {
  const d = toDate(iso);
  const s = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === new Date().getFullYear() ? s : `${s} ${d.getFullYear()}`;
}

/** Days from today to the date (negative = past). */
export function daysTo(iso: string) {
  return Math.round((toDate(iso).getTime() - toDate(TODAY).getTime()) / 86_400_000);
}

export function relDays(iso: string) {
  const n = daysTo(iso);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

/** "09:12" today, "Yesterday", or "13 Nov" for anything older. */
export function when(isoTime: string) {
  const n = daysTo(isoTime);
  if (n === 0) return isoTime.slice(11, 16);
  if (n === -1) return 'Yesterday';
  return day(isoTime);
}

/** Position of a date between two others, 0 to 1. */
export function between(iso: string, from: string, to: string) {
  const a = toDate(from).getTime();
  const b = toDate(to).getTime();
  return Math.min(1, Math.max(0, (toDate(iso).getTime() - a) / (b - a)));
}

export const MONTH_NAMES = MONTHS;
export { toDate };
