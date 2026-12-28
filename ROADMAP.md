# My Cinema implementation roadmap

[Project overview](./README.md) · [Setup and recovery](./SETUP.md)

**Start with a backup you can restore.** Then let people record how a movie felt each time they watched it. Those dated entries make a personal year in review possible without guessing when a movie was watched.

This is a development plan, not a list of shipped features. The current app stores one review and one watched flag per movie. It already supports manual JSON backups, mood filters and text sharing. Each milestone below builds on that baseline.

## Delivery order

Estimates are working days for one developer, including tests. They are planning ranges, not deadlines. The local features can ship without a cloud service.

| Milestone | Priority | Depends on | Estimate |
| --- | --- | --- | ---: |
| 1. Automatic backups and recovery | High | Current SQLite library | 3–5 days |
| 2. Custom collections and rewatch history | Medium | 1, before migrating existing libraries | 6–9 days |
| 3. Recommendations based on feelings | Medium | Existing ratings and feelings; use 2 when available | 3–5 days |
| 4. Year in Cinema | Medium | Dated viewings from 2 | 3–5 days |
| 5. Shareable review cards | Low | Existing share preview | 2–4 days |
| 6. Optional cross-device sync | High | 1, stable record IDs from 2 and a hosted service | 10–15 days |

**Why plan sync now but ship it later?** Decide how to identify movies, viewings and collections during milestone 2. Otherwise the first sync could duplicate history. Build the hosted service separately so accounts, network access and hosting costs never become prerequisites for using the local app.

## 1. Automatic backups and recovery

**User outcome:** Recover a journal after an accidental edit, deletion or failed upgrade.

- [ ] **1A — Snapshot.** In [library.py](./library.py), use SQLite’s backup API to copy the database to a temporary file under the ignored `data/backups/` directory. Check database integrity, then rename the file into place. Keep the last seven successful daily copies. Never prune a good backup after a failed write.
- [ ] **1B — Schedule and status.** In [server.py](./server.py), check on startup and after the first change of a new local day. Serialize backup jobs and skip unchanged libraries. In Settings, show the last successful backup, any error and **Back up now**. Backups run only while the app server is running.
- [ ] **1C — Restore.** List known snapshots by ID, date and movie count. Validate the chosen copy, show what will be replaced, and require confirmation. Pause writes, take a safety copy, restore and reopen the database. Keep **Import JSON** as a separate, non-overwriting merge.

**Release check:** Save a review and theme, take a snapshot, change both, then restore and restart. Both must match the snapshot. Simulate a full disk, corrupt backup and concurrent save; none may damage the active library. Document that same-disk backups cannot recover a lost disk.

## 2. Custom collections and rewatch history

**User outcome:** Keep a “Comfort films” collection and compare the first viewing of a film with a later rewatch.

- [ ] **2A — Migrate safely.** Add versioned SQLite migrations with a verified pre-upgrade snapshot. Keep existing movie IDs. Add `viewings` with a stable ID, movie ID, local watch date, optional rating, feeling, review and tags. Add `collections` and `collection_movies` with unique membership per movie and collection.
- [ ] **2B — Record viewings.** Add **Log a viewing** and **Watch again** to the movie editor. Show a timeline in Journal. Move existing watched reviews into one undated entry when the date is unknown. Preserve notes on unwatched titles without inventing a viewing. Never treat the release date, save date or last edit as the watch date.
- [ ] **2C — Manage collections.** Support create, rename, add and remove from movie details. Deleting a collection removes memberships only. Keep Favorites and Watch Later as independent shortcuts.
- [ ] **2D — Update data exchange.** Extend the library API and [JSON backup format](./db.js) with a format version and related records. Keep reading both older JSON formats. Merge related records by stable ID in a transaction, including new viewings for a movie already in the library.

**Release check:** Log two different dates and feelings for one title. Edit the second without changing the first. Put the film in two collections and delete one. Export and import twice into a fresh library: expect one movie, two viewings and one collection. Run the migration twice with no duplicates.

## 3. Recommendations based on feelings

**User outcome:** Choose “I want to feel inspired” and see a few suggestions with a reason for each.

- [ ] Add an optional **For you** row to Discover. Start with the [local catalog](./catalog.json), not a new external service. Keep ordinary search and mood filters unchanged.
- [ ] Map journal feelings to catalog moods explicitly, such as **Happy → Feel-good**. Rank unseen films by the requested mood and shared genres with highly rated or favorite films that prompted that feeling. Count a rewatched film once so it cannot dominate.
- [ ] Respect active filters, exclude watched titles, and explain each match, for example “You felt inspired after watching 3 Idiots.” With no useful history, show mood picks instead of claiming personalization. Keep journal text out of requests and ranking.

**Release check:** Test an empty library, conflicting ratings, repeated viewings, missing genre data and a fully watched catalog. Verify deterministic results, no duplicates and no network request for recommendations.

## 4. Year in Cinema

**User outcome:** Look back at a year of films and see how tastes and feelings changed.

- [ ] Add a year selector in Journal. Aggregate local watch dates, not edit timestamps. Show total viewings, unique films, repeat viewings within that year, most common feelings and favorite genres.
- [ ] Count missing ratings and runtimes as unknown, not zero. List undated entries separately with an option to add dates. Let each summary open its matching entries.
- [ ] Use lightweight, labeled bars and text totals. Include an empty year state and a readable mobile layout without introducing a chart dependency.

**Release check:** Watching a movie twice in December and once in January produces two viewings, one unique movie and one repeat in the first year; one viewing and no repeats in the next. Editing a December review in January must not change those counts.

## 5. Shareable review cards

**User outcome:** Share a selected review as an image without exposing private notes or the rest of the journal.

- [ ] Extend [the share preview](./app.js) with **Text** and **Image** options. Start with the title and optional rating. Let the user choose a feeling and review excerpt; exclude tags, dates and other entries by default.
- [ ] Render a PNG locally using Canvas and the bundled font. Show the exact preview before sharing. Fall back to a text-only design when artwork is unavailable, and keep **Download PNG** and **Copy text** available without native file sharing.

**Release check:** Preview and export long titles, multiline text, Telugu and emoji. Test missing artwork, native share cancellation and a browser without file sharing. Check that excluded fields never enter the output.

## 6. Optional cross-device sync

**User outcome:** Opt in on two devices, keep editing offline and resolve simultaneous edits without losing either review.

- [ ] **6A — Choose the deployment model.** Compare a hosted API with managed authentication and a per-user database against the expected operating budget, backup options and account deletion support. Keep the existing loopback server private. A static Netlify preview alone cannot provide sync.
- [ ] **6B — Isolate accounts.** Require explicit opt-in and show exactly what will upload. Enforce ownership on every read and write. Keep credentials and local snapshots out of sync. Support sign-out, device revocation, export and deletion of the cloud copy without silently deleting local data.
- [ ] **6C — Sync changes.** Persist pending changes alongside each local write. Exchange stable IDs, operation IDs, server revisions and deletion markers. Retry safely after interruptions. Do not compare device clocks to choose a winning review.
- [ ] **6D — Resolve conflicts.** Automatically merge independent changes. For competing edits to the same note, show both versions and let the user keep either or both. Show pending, synced and action-needed states in Settings.

**Release check:** Use two devices and two separate accounts. Verify isolation, interrupted uploads, repeated requests, offline edits, conflicting notes and deletion on one device while the other is offline. Disable sync and confirm local browsing, writes, export and recovery still work.

## First pull request and release checks

Start with **1A only**: a snapshot helper in [library.py](./library.py) and temporary-database tests in [test_cinema.py](./test_cinema.py). Verify a restored copy before adding scheduling or UI. Keep each subsequent change independently reviewable.

For every release:

- [ ] Run `python3 -m unittest -v`. Use disposable databases and synthetic journal entries, never a personal library.
- [ ] Check affected screens at 320, 390, 768 and 1366 px, in both themes and compact mode. Check keyboard navigation, long titles and empty states.
- [ ] Stop external network access and verify the local catalog, lists and journal still work while the local server runs.
- [ ] For storage changes, rehearse upgrade and rollback on a copy. If migration fails, leave the original intact. Update [setup and recovery](./SETUP.md) before release.
