// Offline working copy for hosted clients. All writes and their daily snapshot
// commit in one IndexedDB transaction. Sync compares this with the last ack.
import { emptyLibrary, validate, equal } from "./sync-core.mjs";
let opening;
function open() {
  if (!opening)
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open("MyCinemaOnline", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("library");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error("Browser storage is unavailable."));
    });
  return opening;
}
const error = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const stale = () => error("This library changed. Reopen the latest version.", 409);
const blank = () => ({ data: emptyLibrary(), revision: crypto.randomUUID(), copies: [] });
function snapshot(state, kind) {
  const createdAt = Date.now(),
    day = new Date().toDateString();
  if (kind === "daily" && state.copies.some((c) => c.kind === kind && c.day === day)) return;
  state.copies.unshift({
    id: crypto.randomUUID(),
    createdAt,
    kind,
    day,
    count: state.data.movies.length,
    data: structuredClone(state.data),
  });
  let days = 0;
  state.copies = state.copies.filter((c) => c.kind !== "daily" || ++days <= 7);
}
function movieFrom(raw) {
  const old = raw.listType;
  const film = {
    id: String(raw.id ?? raw.tmdbId),
    title: raw.title,
    date: String(raw.date || (raw.year === "-" ? "" : raw.year) || ""),
    posterUrl: raw.posterUrl || "",
    genres: raw.genres || [],
    moods: raw.moods || [],
    score: raw.score ?? 0,
    language: raw.language || "",
    director: raw.director || "",
    runtime: raw.runtime || "",
    overview: raw.overview || "",
    rating: raw.rating ?? 0,
    feeling: raw.feeling || "",
    tags: raw.tags || "",
    journal: [...new Set([raw.journalEntry, raw.journal].filter(Boolean))].join("\n\n"),
    favorite: raw.favorite ?? old === "favorites",
    watchLater: raw.watchLater ?? old === "watch-later",
    watched: raw.watched ?? ["watched", "favorites"].includes(old),
    viewings: raw.viewings || [],
    collectionIds: raw.collectionIds || [],
    createdAt: raw.createdAt ?? Date.now(),
    updatedAt: raw.updatedAt ?? Date.now(),
  };
  if (film.collectionIds.length || raw.kept) film.kept = true;
  if (film.watched && !film.viewings.length) {
    const { rating, feeling, tags, journal } = film;
    film.viewings = [{ id: "legacy-" + film.id, watchedOn: "", rating, feeling, tags, journal }];
    Object.assign(film, { rating: 0, feeling: "", tags: "", journal: "" });
  }
  film.watched = !!film.viewings.length;
  return film;
}
function merge(data, body) {
  const source = body.stores || body;
  if (![1, 2].includes(body.version ?? 1) || !Array.isArray(source.movies))
    error("Choose a valid My Cinema backup.");
  const incoming = validate({
    ...emptyLibrary(),
    movies: source.movies.map(movieFrom),
    collections: source.collections || [],
  });
  let imported = 0,
    related = 0;
  for (const group of incoming.collections)
    if (!data.collections.some((c) => c.id === group.id)) {
      data.collections.push(group);
      related++;
    }
  for (const movie of incoming.movies) {
    const old = data.movies.find((m) => m.id === movie.id);
    if (!old) {
      data.movies.push(movie);
      imported++;
      continue;
    }
    if (body.version !== 2) continue;
    const before = related;
    for (const v of movie.viewings)
      if (!old.viewings.some((e) => e.id === v.id)) {
        old.viewings.push(v);
        related++;
      }
    for (const id of movie.collectionIds)
      if (!old.collectionIds.includes(id)) {
        old.collectionIds.push(id);
        related++;
      }
    if (related !== before) {
      old.watched = !!old.viewings.length;
      old.updatedAt = Math.max(Date.now(), old.updatedAt + 1);
    }
  }
  return { imported, related, skipped: incoming.movies.length - imported };
}
function write(state, path, method, body) {
  const data = state.data;
  if (path === "backups") {
    snapshot(state, "manual");
    return { created: true };
  }
  if (path === "backups/restore") {
    const copy = state.copies.find((c) => c.id === body.id);
    if (!copy || !body.confirm || body.revision !== state.revision) stale();
    snapshot(state, "safety");
    state.data = structuredClone(copy.data);
    return { restored: true };
  }
  if (path === "sync-apply") {
    if (!equal(data, body.base)) stale();
    state.data = body.library;
    return { ok: true };
  }
  if (path === "settings") return (data.settings = body);
  if (path === "import") return merge(data, body);
  if (path === "collections") {
    const id = body.id || crypto.randomUUID();
    if (body.id && !data.collections.some((c) => c.id === id)) stale();
    data.collections = data.collections.filter((c) => c.id !== id);
    if (method === "DELETE") {
      for (const movie of data.movies) movie.collectionIds = movie.collectionIds.filter((i) => i !== id);
      return { id };
    }
    const name = body.name.trim();
    if (!name || data.collections.some((c) => c.name.toLowerCase() === name.toLowerCase()))
      error("Choose a unique collection name.");
    data.collections.push({ id, name });
    return { id, name };
  }
  if (path === "movies/" + body.id) {
    const old = data.movies.find((m) => m.id === body.id);
    if (old?.updatedAt !== body.updatedAt) stale();
    data.movies = data.movies.filter((m) => m.id !== body.id);
    if (method === "DELETE") return { deleted: true };
    const movie = movieFrom(body);
    movie.updatedAt = Math.max(Date.now(), (old?.updatedAt || 0) + 1);
    data.movies.push(movie);
    return movie;
  }
  error("Unsupported library request.");
}
export async function browserApi(path, method, body) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("library", method === "GET" ? "readonly" : "readwrite");
    const store = tx.objectStore("library");
    const req = store.get("current");
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(new Error("Browser storage is full or unavailable. Export your library."));
    req.onsuccess = () => {
      try {
        const state = req.result || { ...blank(), revision: "empty" };
        if (method === "GET") {
          result =
            path === "backups"
              ? {
                  count: state.data.movies.length,
                  revision: state.revision,
                  items: state.copies.map(({ id, kind, count, createdAt }) => ({
                    id,
                    kind,
                    count,
                    createdAt,
                  })),
                }
              : { ...state.data, tmdb: true };
          return;
        }
        result = write(state, path, method, body);
        validate(state.data);
        state.revision = crypto.randomUUID();
        if (!path.startsWith("backups")) snapshot(state, "daily");
        store.put(state, "current");
      } catch (e) {
        reject(e);
        tx.abort();
      }
    };
  });
}

// Kept out of snapshots and JSON exports, including on the SQLite client.
export async function sessionStore(value) {
  const db = await open(),
    reading = value === undefined;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("library", reading ? "readonly" : "readwrite");
    const store = tx.objectStore("library");
    const req = reading ? store.get("sync") : value ? store.put(value, "sync") : store.delete("sync");
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(new Error("Cannot save sync state. Check available space."));
  });
}
