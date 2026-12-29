// Shared by the browser and sync service. Only library fields cross the boundary.
export const emptyLibrary = () => ({
  version: 2,
  movies: [],
  collections: [],
  settings: { theme: "dark", accent: "violet", compact: false },
});
const keys = (value) => Object.keys(value).sort();
const same = (a, b) =>
  a === b ||
  (!!a &&
    !!b &&
    typeof a === "object" &&
    typeof b === "object" &&
    Array.isArray(a) === Array.isArray(b) &&
    keys(a).length === keys(b).length &&
    keys(a).every((k) => Object.hasOwn(b, k) && same(a[k], b[k])));
export const equal = same;
const shortID = /^[a-zA-Z0-9_-]{1,90}$/;
const movieID = /^(?:[1-9]\d{0,11}|tt\d{6,12}|manual-[a-f0-9-]{36})$/;
function check(ok) {
  if (!ok) throw new Error("Invalid library or backup data.");
}
function ids(list, pattern = shortID) {
  check(Array.isArray(list));
  const result = new Set();
  for (const item of list) {
    check(typeof item?.id === "string" && pattern.test(item.id) && !result.has(item.id));
    result.add(item.id);
  }
  return result;
}
function review(item) {
  for (const [field, max] of [
    ["journal", 200002],
    ["tags", 4096],
    ["feeling", 80],
  ]) {
    check(typeof item[field] === "string" && item[field].length <= max);
  }
  check(Number.isInteger(item.rating) && item.rating >= 0 && item.rating <= 5);
}
export function validate(lib) {
  check(lib?.version === 2);
  const s = lib.settings;
  check(
    ["light", "dark", "system"].includes(s?.theme) &&
      ["violet", "mint", "rose", "peach"].includes(s.accent) &&
      typeof s.compact === "boolean",
  );
  const groups = ids(lib.collections);
  for (const c of lib.collections) check(typeof c.name === "string" && c.name.trim() && c.name.length <= 60);
  ids(lib.movies, movieID);
  const events = new Set();
  for (const m of lib.movies) {
    review(m);
    check(typeof m.title === "string" && m.title.trim() && m.title.length <= 500);
    for (const [name, max] of [
      ["language", 256],
      ["runtime", 256],
      ["director", 1000],
      ["overview", 20000],
    ]) {
      check(m[name] === undefined || (typeof m[name] === "string" && m[name].length <= max));
    }
    check(typeof m.date === "string" && (!m.date || /^\d{4}(-\d\d-\d\d)?$/.test(m.date)));
    check(Array.isArray(m.collectionIds) && m.collectionIds.every((id) => groups.has(id)));
    check(["favorite", "watched", "watchLater"].every((k) => typeof m[k] === "boolean"));
    check(Number.isFinite(m.score) && m.score >= 0 && m.score <= 10);
    check([m.genres, m.moods].every((a) => Array.isArray(a) && a.every((x) => typeof x === "string")));
    check([m.createdAt, m.updatedAt].every((t) => Number.isSafeInteger(t) && t >= 0 && t < 8640000000000000));
    check(
      !m.posterUrl ||
        (typeof m.posterUrl === "string" &&
          /^https:\/\/(?:image\.tmdb\.org\/t\/p\/(?:w\d+|original)\/+[\w-]+\.(?:jpg|png|webp)|images\.metahub\.space\/poster\/small\/tt\d+\/img)$/.test(
            m.posterUrl,
          )),
    );
    ids(m.viewings);
    for (const v of m.viewings) {
      check(!events.has(v.id));
      events.add(v.id);
      review(v);
      check(
        v.watchedOn === "" ||
          (typeof v.watchedOn === "string" &&
            /^\d{4}-\d\d-\d\d$/.test(v.watchedOn) &&
            Number.isFinite(Date.parse(v.watchedOn)) &&
            new Date(v.watchedOn).toISOString().startsWith(v.watchedOn)),
      );
    }
  }
  return lib;
}
export function libraryOnly({ movies, collections, settings }) {
  return validate({ version: 2, movies, collections, settings });
}

// The last acknowledged snapshot is the common ancestor. Absence relative to
// that ancestor is a deletion, even after several missed server revisions.
export function reconcile(base, local, remote, answers = {}) {
  const conflicts = [];
  function merge(b, l, r, path, label) {
    if (same(l, r) || same(b, r)) return l;
    if (same(b, l)) return r;
    const field = path.at(-1);
    if (field === "updatedAt" || field === "createdAt") return l ?? r; // never choose content by clock
    if (["movies", "collections", "viewings", "collectionIds"].includes(field)) {
      const membership = field === "collectionIds";
      const maps = [b, l, r].map((list) => new Map((list || []).map((x) => [membership ? x : x.id, x])));
      const out = [];
      for (const id of new Set(maps.flatMap((m) => [...m.keys()]))) {
        const values = maps.map((m) => m.get(id));
        const item = merge(
          ...values,
          [...path, id],
          values[1]?.title || values[2]?.title || values[0]?.title || label,
        );
        if (item !== undefined) out.push(item);
      }
      return out;
    }
    if (l && r && typeof l === "object" && typeof r === "object" && !Array.isArray(l)) {
      const output = {};
      for (const k of new Set([...keys(l), ...keys(r)])) {
        if (["__proto__", "constructor", "prototype"].includes(k)) continue;
        const value = merge(b?.[k], l[k], r[k], [...path, k], label);
        if (value !== undefined) output[k] = value;
      }
      // Invalidate stale edit forms on both devices after combining two edits.
      // This is a new version token, not a decision about which edit wins.
      if (path.length === 2 && path[0] === "movies" && !same(output, l) && !same(output, r)) {
        output.updatedAt = Math.max(l.updatedAt, r.updatedAt) + 1;
      }
      return output;
    }
    const key = JSON.stringify(path);
    const choice = answers[key];
    if (choice === "remote") return r;
    if (choice === "local") return l;
    if (choice === "both" && field === "journal") return [l, r].filter(Boolean).join("\n\n—\n\n");
    conflicts.push({ key, label, field, local: l, remote: r });
    return l;
  }
  const result = structuredClone(merge(base, local, remote, [], "Library"));
  const groups = new Set(result.collections.map((c) => c.id));
  for (const movie of result.movies) {
    movie.collectionIds = movie.collectionIds.filter((id) => groups.has(id));
    movie.watched = !!movie.viewings.length;
  }
  return { result, conflicts };
}
