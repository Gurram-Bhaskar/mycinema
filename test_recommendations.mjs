import test from "node:test";
import assert from "node:assert/strict";
import { recommend } from "./recommendations.mjs";

const film = (id, genres, moods = ["Inspiring"]) => ({id, title: id, genres, moods});
const candidates = [film("B", ["Drama"]), film("C", ["Drama", "Adventure"]), film("D", [])];
const inspired = {id: "1", watchedOn: "2023-02-01", feeling: "Inspired", rating: 5};
const favorite = { ...film("A", ["Drama", "Adventure"]), favorite: true, watched: true, viewings: [inspired] };

test("empty history uses deterministic mood picks, including missing metadata", () => {
  const options = [...candidates, film("Z", undefined), film("Y", [], ["Funny"])];
  const picks = recommend(options, [], "Inspiring");
  assert.deepEqual(picks, recommend([...options].reverse(), [], "Inspiring"));
  assert.deepEqual(picks.map(p=>p.movie.id), ["B","C","D","Z"]);
  assert.ok(picks.every(p=>!p.rank && p.reason.includes("Catalog pick")));
});

test("shared genres explain the result; repeated watches and private text do not change it", () => {
  const picks = recommend(candidates, [favorite], "Inspiring");
  assert.equal(picks[0].movie.id, "C");
  assert.equal(picks[0].reason, "You felt inspired after watching A.");
  const rewatch = {...favorite, viewings: [inspired, {...inspired, id: "2", journal: "Private!"}]};
  assert.deepEqual(picks, recommend(candidates, [rewatch], "Inspiring"));
  assert.deepEqual(recommend(candidates, [favorite], "Funny"), []);
});

test("newer conflicting rating wins and watched titles never return", () => {
  const newer = {...inspired, id: "2", rating: 1, watchedOn: "2024-01-01"};
  const changed = {...favorite, viewings: [inspired, newer]};
  const picks = recommend([...candidates, ...candidates, favorite], [changed], "All moods");
  assert.equal(picks.length, 3);
  assert.ok(picks.every(p=>p.rank === 0));
  assert.deepEqual(recommend(candidates, candidates.map(m=>({...m, watched:true})), "All moods"), []);
});

test("Happy maps to Feel-good and an unrated favorite counts", () => {
  const history = {...favorite, viewings: [{...inspired, feeling:"Happy", rating:0}]};
  const [pick] = recommend([film("Smile", ["Drama"], ["Feel-good"])], [history], "Feel-good");
  assert.equal(pick.rank, 1);
});
