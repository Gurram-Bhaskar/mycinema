// Watch dates are calendar dates, not instants: never convert them to UTC.
function runtimeMinutes(text) {
  const match = /^(?:(\d+)h)?\s*(?:(\d+)m)?$/.exec(text || "");
  return match ? Number(match[1] || 0) * 60 + Number(match[2] || 0) : 0;
}

function groups(entries, labels) {
  const grouped = new Map();
  for (const entry of entries) {
    for (const label of new Set(labels(entry).filter(Boolean))) {
      if (!grouped.has(label)) grouped.set(label, []);
      grouped.get(label).push(entry);
    }
  }
  return [...grouped].sort(([a, left], [b, right]) => right.length - left.length || a.localeCompare(b));
}

export function summarizeYear(entries, year) {
  const dated = entries.filter(e => e.entryId && e.watchedOn?.startsWith(year + "-"));
  const seen = new Set();
  const first = [], repeats = [];
  const ordered = [...dated].sort((a,b) => a.watchedOn.localeCompare(b.watchedOn)
    || a.entryId.localeCompare(b.entryId));
  for (const entry of ordered) {
    (seen.has(entry.id) ? repeats : first).push(entry);
    seen.add(entry.id);
  }
  const rated = dated.filter(e => e.rating > 0);
  const timed = dated.filter(e => runtimeMinutes(e.runtime));
  return {
    dated, first, repeats, rated, timed,
    average: rated.length ? rated.reduce((sum,e) => sum + e.rating, 0) / rated.length : null,
    minutes: timed.length ? timed.reduce((sum,e) => sum + runtimeMinutes(e.runtime), 0) : null,
    feelings: groups(dated, e => [e.feeling]),
    genres: groups(dated, e => e.genres || []),
    undated: entries.filter(e => e.entryId && !e.watchedOn),
    notes: entries.filter(e => !e.entryId),
  };
}
