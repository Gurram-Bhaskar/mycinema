import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { emptyLibrary, reconcile, validate } from "./sync-core.mjs";
import { handle } from "./netlify/sync-service.mjs";
import search from "./netlify/functions/search.mjs";

const film = {
  id: "1",
  title: "Test",
  date: "2025",
  genres: [],
  moods: [],
  watchLater: false,
  watched: true,
  favorite: false,
  journal: "original",
  rating: 4,
  tags: "",
  feeling: "",
  createdAt: 1,
  updatedAt: 1,
  collectionIds: [],
  viewings: [],
  score: 8,
};
const library = (...movies) => ({ ...emptyLibrary(), movies });
const operation = () => randomBytes(32).toString("hex");
function store() {
  const data = new Map();
  return {
    async getWithMetadata(id) {
      return structuredClone(data.get(id));
    },
    async setJSON(id, account, options) {
      if (options.onlyIfNew ? data.has(id) : data.get(id)?.etag !== options.onlyIfMatch)
        return { modified: false };
      data.set(id, { data: structuredClone(account), etag: operation() });
      return { modified: true };
    },
  };
}
test("two devices, private accounts, retry, revocation and deletion", async () => {
  const db = store();
  const a = await handle(db, { action: "create" });
  const b = await handle(db, { action: "join", key: a.key });
  const c = await handle(db, { action: "create" });
  const pull = { id: a.id, action: "pull" };
  await assert.rejects(handle(db, pull, c.token), { status: 401 });
  const upload = { id: a.id, action: "push", operation: operation(), revision: 0, library: library(film) };
  await assert.rejects(handle(db, upload, c.token), { status: 401 });
  assert.equal((await handle(db, upload, a.token)).revision, 1);
  assert.equal((await handle(db, upload, a.token)).revision, 1);
  assert.deepEqual((await handle(db, pull, b.token)).library, upload.library);
  await assert.rejects(handle(db, { ...upload, operation: operation() }, b.token), { status: 409 });
  await handle(db, { ...upload, operation: operation(), revision: 1, library: library() }, b.token);
  assert.deepEqual((await handle(db, pull, a.token)).deleted, ["m:1"]);
  await handle(db, { id: a.id, action: "revoke", deviceId: b.deviceId }, a.token);
  await assert.rejects(handle(db, pull, b.token), { status: 401 });
  await assert.rejects(handle(db, { id: a.id, action: "delete", key: c.key }, a.token), { status: 403 });
  await handle(db, { id: a.id, action: "delete", key: a.key }, a.token);
  await assert.rejects(handle(db, pull, a.token), { status: 401 });
  await assert.rejects(handle(db, { action: "join", key: a.key }), { status: 401 });
  await handle(db, { id: c.id, action: "logout" }, c.token);
  await assert.rejects(handle(db, { id: c.id, action: "pull" }, c.token), { status: 401 });
});
test("concurrent edits never silently overwrite a note", () => {
  const b = library(film),
    l = library({ ...film, journal: "mine", favorite: true, updatedAt: 999 }),
    r = library({ ...film, journal: "other", rating: 5 });
  const { conflicts } = reconcile(b, l, r);
  assert.equal(conflicts.length, 1);
  for (const [choice, value] of [
    ["local", "mine"],
    ["remote", "other"],
    ["both", "mine\n\n—\n\nother"],
  ]) {
    const { result, conflicts: remaining } = reconcile(b, l, r, { [conflicts[0].key]: choice });
    assert.equal(remaining.length, 0);
    assert.equal(result.movies[0].journal, value);
    assert.equal(result.movies[0].rating, 5);
    assert.equal(result.movies[0].favorite, true);
  }
});
test("offline deletion, edit versus delete, and independent new viewings", () => {
  const b = library(film),
    v = { id: "a", watchedOn: "", rating: 4, feeling: "", journal: "", tags: "" };
  const l = library({ ...film, viewings: [v] }),
    r = library({ ...film, viewings: [{ ...v, id: "b" }] });
  assert.deepEqual(reconcile(b, b, library()).result.movies, []);
  assert.equal(reconcile(b, l, library()).conflicts.length, 1);
  assert.equal(validate(reconcile(b, l, r).result).movies[0].viewings.length, 2);
  assert.throws(() => validate(library({ ...film, id: "<invalid>" })));
});
test("hosted search uses server token, maps genres, excludes adult results", async () => {
  const original = global.fetch,
    key = process.env.TMDB_API_KEY;
  try {
    process.env.TMDB_API_KEY = "eyJ.test";
    global.fetch = async (url, { headers }) => {
      assert.ok(url.includes("with_original_language=te"));
      assert.equal(headers.Authorization, "Bearer eyJ.test");
      return Response.json({
        results: [
          { id: 1, title: "A", genre_ids: [18], original_language: "te" },
          { id: 2, adult: true },
        ],
      });
    };
    const data = await (await search(new Request("https://example.org/api/search?language=Telugu"))).json();
    assert.equal(data.results.length, 1);
    assert.deepEqual(data.results[0].genres, ["Drama"]);
  } finally {
    global.fetch = original;
    if (key) process.env.TMDB_API_KEY = key;
    else delete process.env.TMDB_API_KEY;
  }
});
