export const cadences = ["日度", "月度", "季度", "年度"];
export function localDate(at, timezone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(at));
  const part = type => parts.find(p => p.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function periodForDate(date, cadence) {
  if (cadence === "日度") return date;
  if (cadence === "年度") return date.slice(0, 4);
  if (cadence === "季度") return `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;
  return date.slice(0, 7);
}
export const periodAt = (at, cadence, timezone) => periodForDate(localDate(at, timezone), cadence);
export const maxWindowPeriods = 1200;
/** Calendar windows include the current business period; daily windows use calendar months. */
export function windowPeriodCount(at, cadence, timezone, window = "periods", count = 4) {
  if (window === "periods") return count;
  const months = window === "halfYear" ? 6 : 12;
  if (cadence === "年度") return 1;
  if (cadence === "季度") return months / 3;
  if (cadence !== "日度") return months;
  const day = localDate(at, timezone);
  const end = new Date(`${day}T12:00:00Z`);
  const start = new Date(end);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  start.setUTCDate(Math.min(end.getUTCDate(), lastDay));
  return Math.round((+end - +start) / 86400000);
}
export function recentPeriods(at, cadence, timezone, count = 4) {
  const day = localDate(at, timezone);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(`${day}T12:00:00Z`);
    if (cadence === "日度") d.setUTCDate(d.getUTCDate() - i);
    else {
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() - i * (cadence === "年度" ? 12 : cadence === "季度" ? 3 : 1));
    }
    return periodForDate(d.toISOString().slice(0, 10), cadence);
  });
}
