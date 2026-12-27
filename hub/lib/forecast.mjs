/** Wann ist das Kontingent leer? Gerechnet nur aus dem, was die Programme selbst melden. */
const MINUTE = 60_000, near = (a, b) => Math.abs((a ?? 0) - (b ?? 0)) < 5 * MINUTE;
/**
 * points: [{at, use, resetsAt, type}] einer KI, alt zuerst.
 * Zurück kommt null (nichts bekannt) oder {full, enough, curve}. full = Zeitpunkt, an dem es beim Tempo der letzten Zeit leer ist.
 */
export function forecast(points, now) {
  const last = points.at(-1); if (!last || (last.resetsAt && last.resetsAt <= now)) return null;
  const long = last.type !== 'five_hour', span = (long ? 24 * 60 : 90) * MINUTE, least = (long ? 60 : 10) * MINUTE, same = points.filter(p => p.type === last.type && near(p.resetsAt, last.resetsAt));
  const step = Math.ceil(same.length / 40), curve = same.filter((_, i) => i % step === 0 || i === same.length - 1).map(p => [p.at, p.use]);
  if (last.use >= 1) return {full: last.at, enough: false, curve};
  const recent = same.filter(p => p.at >= last.at - span), first = recent[0], time = last.at - first.at, more = last.use - first.use;
  if (time < least || more <= 0 || now - last.at > span) return {full: null, enough: null, curve};
  const full = Math.round(Math.max(now, last.at) + (1 - last.use) / (more / time)); return {full, enough: Boolean(last.resetsAt && full >= last.resetsAt), curve};
}
