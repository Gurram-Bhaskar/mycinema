# My Cinema implementation roadmap

[Project overview](./README.md) · [Setup and recovery](./SETUP.md)

**Phases 1–4 and 6 are live.** The app includes [automatic backups and recovery](./SETUP.md#backups-and-recovery), collections, individual viewings, [local recommendations](./README.md#how-recommendations-work), [Year in Cinema](./README.md#year-in-cinema) and [optional cloud sync](./SETUP.md#online-setup-and-sync). Phase 5 is skipped.

Unchecked tasks are planned work.

## Delivery order

Estimates are working days for one developer, including tests. They are planning ranges, not deadlines. The local features can ship without a cloud service.

| Milestone | Priority | Depends on | Estimate |
| --- | --- | --- | ---: |
| 1. Automatic backups and recovery | High | Current SQLite library | Complete |
| 2. Custom collections and rewatch history | Medium | 1 | Complete |
| 3. Recommendations based on feelings | Medium | 2 | Complete |
| 4. Year in Cinema | Medium | Dated viewings from 2 | Complete |
| 5. Shareable review cards | Low | Existing share preview | Skipped |
| 6. Optional cross-device sync | High | 1, stable record IDs from 2 and a hosted service | Complete |


## 1. Automatic backups and recovery

**User outcome:** Recover a journal after an accidental edit, deletion or failed upgrade.

- [x] **1A — Snapshot.** In [library.py](./library.py), use SQLite’s backup API to copy the database to a temporary file under the ignored `data/backups/` directory. Check database integrity, then rename the file into place. Keep the last seven successful daily copies. Never prune a good backup after a failed write.
- [x] **1B — Schedule and status.** In [server.py](./server.py), check on startup and after the first change of a new local day. Serialize backup jobs and skip unchanged libraries. In Settings, show the last successful backup, any error and **Back up now**. Backups run only while the app server is running.
- [x] **1C — Restore.** List known snapshots by ID, date and movie count. Validate the chosen copy, show what will be replaced, and require confirmation. Pause writes, take a safety copy, restore and reopen the database. Keep **Import JSON** as a separate, non-overwriting merge.

**Release check:** Save a review and theme, take a snapshot, change both, then restore and restart. Both must match the snapshot. Simulate a full disk, corrupt backup and concurrent save; none may damage the active library. Document that same-disk backups cannot recover a lost disk.

## 2. Custom collections and rewatch history

**User outcome:** Keep a “Comfort films” collection and compare the first viewing of a film with a later rewatch.

- [x] **2A — Migrate safely.** Add versioned SQLite migrations with a verified pre-upgrade snapshot. Keep existing movie IDs. Add `viewings` with a stable ID, movie ID, local watch date, optional rating, feeling, review and tags. Add `collections` and `collection_movies` with unique membership per movie and collection.
- [x] **2B — Record viewings.** Add **Log a viewing** and **Watch again** to the movie editor. Show a timeline in Journal. Move existing watched reviews into one undated entry when the date is unknown. Preserve notes on unwatched titles without inventing a viewing. Never treat the release date, save date or last edit as the watch date.
- [x] **2C — Manage collections.** Support create, rename, add and remove from movie details. Deleting a collection removes memberships only. Keep Favorites and Watch Later as independent shortcuts.
- [x] **2D — Update data exchange.** Extend the library API and [JSON backup format](./db.js) with a format version and related records. Keep reading both older JSON formats. Merge related records by stable ID in a transaction, including new viewings for a movie already in the library.

**Release check:** Log two different dates and feelings for one title. Edit the second without changing the first. Put the film in two collections and delete one. Export and import twice into a fresh library: expect one movie, two viewings and one collection. Run the migration twice with no duplicates.

## 3. Recommendations based on feelings

**User outcome:** Choose “I want to feel inspired” and see a few suggestions with a reason for each.

- [x] Add an optional **For you** row to Discover. Start with the [local catalog](./catalog.json), not a new external service. Keep ordinary search and mood filters unchanged.
- [x] Map journal feelings to catalog moods explicitly, such as **Happy → Feel-good**. Rank unseen films by the requested mood and shared genres with highly rated or favorite films that prompted that feeling. Count a rewatched film once so it cannot dominate.
- [x] Respect active filters, exclude watched titles, and explain each match, for example “You felt inspired after watching 3 Idiots.” With no useful history, show mood picks instead of claiming personalization. Keep journal text out of requests and ranking.

**Release check:** Test an empty library, conflicting ratings, repeated viewings, missing genre data and a fully watched catalog. Verify deterministic results, no duplicates and no network request for recommendations.

## 4. Year in Cinema

**User outcome:** Look back at a year of films and see how tastes and feelings changed.

- [x] Add a year selector in Journal. Aggregate local watch dates, not edit timestamps. Show total viewings, unique films, repeat viewings within that year, most common feelings and favorite genres.
- [x] Count missing ratings and runtimes as unknown, not zero. List undated entries separately with an option to add dates. Let each summary open its matching entries.
- [x] Use lightweight, labeled bars and text totals. Include an empty year state and a readable mobile layout without introducing a chart dependency.

**Release check:** Watching a movie twice in December and once in January produces two viewings, one unique movie and one repeat in the first year; one viewing and no repeats in the next. Editing a December review in January must not change those counts.

## 5. Shareable review cards (skipped)

**User outcome:** Share a selected review as an image without exposing private notes or the rest of the journal.

- [ ] Extend [the share preview](./app.js) with **Text** and **Image** options. Start with the title and optional rating. Let the user choose a feeling and review excerpt; exclude tags, dates and other entries by default.
- [ ] Render a PNG locally using Canvas and the bundled font. Show the exact preview before sharing. Fall back to a text-only design when artwork is unavailable, and keep **Download PNG** and **Copy text** available without native file sharing.

**Release check:** Preview and export long titles, multiline text, Telugu and emoji. Test missing artwork, native share cancellation and a browser without file sharing. Check that excluded fields never enter the output.

## 6. Optional cross-device sync

**User outcome:** Opt in on two devices, keep editing offline and resolve simultaneous edits without losing either review.

- [x] **6A — Deployment model.** [Netlify Functions and Blobs](./SETUP.md#online-setup-and-sync) use the existing host without an always-on database server. A separate managed identity service and relational database would offer account recovery and better large-library querying, but add infrastructure. The current approach uses recovery keys and whole-library revisions. Review host quotas before wider rollout.
- [x] **6B — Isolate accounts.** Require explicit opt-in and show exactly what will upload. Enforce ownership on every read and write. Keep credentials and local snapshots out of sync. Support sign-out, device revocation, export and deletion of the cloud copy without silently deleting local data.
- [x] **6C — Sync changes.** Persist pending changes alongside each local write. Exchange stable IDs, operation IDs, server revisions and deletion markers. Retry safely after interruptions. Do not compare device clocks to choose a winning review.
- [x] **6D — Resolve conflicts.** Automatically merge independent changes. For competing edits to the same note, show both versions and let the user keep either or both. Show pending, synced and action-needed states in Settings.

**Release check:** Use two devices and two separate accounts. Verify isolation, interrupted uploads, repeated requests, offline edits, conflicting notes and deletion on one device while the other is offline. Disable sync and confirm local browsing, writes, export and recovery still work.

## Next pull request and release checks

The [live site](https://benevolent-cascaron-c4e5fb.netlify.app/) passed title search, language and genre discovery, device pairing, sync, duplicate request handling, revocation and cloud deletion checks with synthetic data. Repeat the [production checks](./SETUP.md#production-checks) after deployment changes.

For every release:

- [ ] Run `python3 -m unittest -v`. Use disposable databases and synthetic journal entries, never a personal library.
- [ ] Check affected screens at 320, 390, 768 and 1366 px, in both themes and compact mode. Check keyboard navigation, long titles and empty states.
- [ ] Stop external network access and verify the local catalog, lists and journal still work while the local server runs.
- [ ] For storage changes, rehearse upgrade and rollback on a copy. If migration fails, leave the original intact. Update [setup and recovery](./SETUP.md) before release.
