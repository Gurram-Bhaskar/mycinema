import assert from "node:assert/strict";
import test from "node:test";
import { summarizeYear } from "./year.mjs";

const entries = [
  { id: "a", entryId: "3", watchedOn: "2026-01-01", rating: 2 },
  { id: "a", entryId: "2", watchedOn: "2025-12-31", rating: 4, feeling: "Moved", genres: ["Drama","Comedy"], runtime: "2h 5m" },
  { id: "a", entryId: "1", watchedOn: "2025-12-01", rating: 0, feeling: "Moved", genres: ["Drama"], runtime: "2h 5m", updatedAt: Date.UTC(2026, 0, 6) },
  { id: "b", entryId: "4", watchedOn: "" },
  { id: "c", entryId: "", watchedOn: "" },
];

test("rewatches reset each year and ignore edit dates", () => {
  const dec = summarizeYear(entries, 2025), jan = summarizeYear(entries, 2026);
  assert.deepEqual([dec.dated.length, dec.first.length, dec.repeats.length], [2,1,1]);
  assert.equal(dec.repeats[0].entryId, "2");
  assert.deepEqual([jan.dated.length, jan.first.length, jan.repeats.length], [1,1,0]);
  assert.equal(dec.minutes, 250);
  assert.equal(dec.average, 4);
  assert.equal(dec.feelings[0][1].length, 2);
  assert.deepEqual(dec.genres.map(([label, rows]) => [label,rows.length]), [["Drama",2],["Comedy",1]]);
});

test("empty year keeps notes and unknown dates separate", () => {
  const result = summarizeYear(entries, "2024");
  assert.equal(result.dated.length, 0);
  assert.equal(result.undated[0].id, "b");
  assert.equal(result.notes[0].id, "c");
  assert.equal(result.minutes, null);
  assert.equal(result.average, null);
});

test("partial runtimes and tied dates produce stable drill-downs", () => {
  const rows = ["90m","2h",undefined,"unknown"].map((runtime,i) =>
    ({id:"a",entryId:String(i+1),watchedOn:"2026-03-03",runtime}));
  const result = summarizeYear(rows.reverse(), "2026");
  assert.equal(result.timed.length, 2);
  assert.equal(result.minutes, 210);
  assert.equal(result.first[0].entryId, "1");
  assert.equal(result.repeats.length, 3);
  assert.equal(result.average, null);
});
