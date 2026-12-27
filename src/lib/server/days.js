// Calendar days in the owner's time zone, for everything counted "per day" or "in the last N days". One place, so a
// chart and the table beside it cannot disagree about where the window starts.
const ZONE = 'Europe/Warsaw';
const format = new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Local calendar day, e.g. "2026-12-27". @param {number} t */
export const dayKey = (t) => format.format(t);

/**
 * The last `days` calendar days, oldest first. Counted on the calendar, not by taking 24 hours away: when the clock
 * changes, a day has 23 or 25 of them. `t` is noon UTC of the day, for labels.
 * @param {number} days @param {number} [now] @returns {{ day: string, t: number }[]}
 */
export function lastDays(days, now = Date.now()) {
	const today = Date.parse(dayKey(now) + 'T12:00:00Z');
	return Array.from({ length: days }, (_, i) => {
		const t = today - (days - 1 - i) * 864e5;
		return { day: new Date(t).toISOString().slice(0, 10), t };
	});
}
