# My Cinema

A personal movie library and journal for remembering **what you watched and how it made you feel**. Pick a movie by mood, save it for later, and keep your thoughts on one device or sync them across devices.

**[Open My Cinema online](https://benevolent-cascaron-c4e5fb.netlify.app/)** · [Setup guide](./SETUP.md) · [Online setup and sync](./SETUP.md#online-setup-and-sync) · [Import an old library](./SETUP.md#import-your-old-library) · [Back up your data](./SETUP.md#backups-and-recovery) · [Implementation roadmap](./ROADMAP.md)

![My Cinema in dark mode, with La La Land in the spotlight and movies organized by mood](./assets/preview.jpg)

## Local quick start

With Python 3.10 or newer, run this from the project directory:

```sh
python3 server.py
```

Open [My Cinema](http://127.0.0.1:8000/) and leave the server running. No package installs or API key are required for the built-in catalog. See the [setup guide](./SETUP.md) for Windows, live TMDB search, and troubleshooting.

## Using My Cinema

| View | What you can do |
| --- | --- |
| Discover | Explore 54 local films by mood, select **For you** for recommendations, or press `/` to search. |
| Watch Later | Bookmark a poster. Marking a movie watched clears the bookmark; add it back to plan a rewatch. |
| Favorites | Heart the films you want to return to, without losing your notes. |
| Watched | Open a movie and choose **Log a viewing** or **Watch again**. Record the date, rating, feeling and thoughts for each watch. |
| Journal | Revisit individual viewings in date order. Open one to edit or share just that entry. Movie notes and undated viewings stay separate. |
| Collections | Choose **New collection**, then open a movie, expand **Collections**, select one or more names and save. **Manage** lets you rename or delete a collection without deleting movies. On small screens, look for **Lists**. |

Can't find a title? Use **Add movie** in a list or search results. **Settings** offers light, dark and system themes, four accent colors, compact posters and automatic local backups.

### Year in Cinema

Open **Journal** and choose a viewing year. Select a total, feeling or genre to see the matching entries. **All entries** returns to the full timeline; tap **Year in Cinema** to fold the summary away.

- Watching one film twice in December and once the following January counts as one December rewatch and no January rewatch. Editing your review never moves a viewing between years.
- Ratings and runtimes only contribute when known. Watch time includes each rewatch. Each viewing can contribute to more than one genre.
- **Undated** lists viewings without a known date. Use **Add date** to enter the actual watch date and save. Movie notes do not count as viewings.

### How recommendations work

Choose a mood and tap **For you** (the sparkle icon on narrow screens). The app ranks unwatched catalog films by shared genres with films that made you feel that way. For example, an **Inspired** viewing can inform **Inspiring** picks. The latest rated viewing counts once per movie, even after several rewatches. A rating of four or five stars qualifies; favorites also qualify when unrated.

The row respects your filters and explains each match. When there isn't a useful match, it labels the suggestions **Mood picks**. Ranking runs entirely on your device and never reads your private review text or tags.

## Using My Cinema online

On a [Netlify deployment](./SETUP.md#online-setup-and-sync), use the same movie lists, editor, journal, collections, recommendations, year summaries and backups in the browser. **Sync is off by default.** Select **Settings → Cloud sync** on your first device, create an account and save its recovery key. Connect another device with that key. Keep the key private.

When two devices change the same review, the app shows both versions. Keep one or combine them before syncing. The existing text share preview is unchanged.

## Where your data lives

- **Local app:** your lists, journal and preferences stay in `data/cinema.sqlite3` on this computer. Clearing browser data does not erase the database. Deleting the project folder **does** remove it.
- My Cinema keeps the last seven daily snapshots of changed libraries. Use **Settings → Back up now** for an extra copy or **View backups** to restore one. [Keep a separate copy off this disk](./SETUP.md#backups-and-recovery).
- **Hosted app:** the working library and backups are stored in this browser. Without sync or an export, clearing site data can erase them. Use a separate browser profile for each person.
- **Optional sync:** Netlify Blobs stores the current library, preferences and registered devices. Local snapshots, server API keys and search history are not uploaded. Anyone with your recovery key can connect. The host can read stored content; this is not end-to-end encrypted.
- Discover sends online searches to TMDB or, without a key, Cinemeta. Poster requests go to image providers. Searches inside your lists and journal stay local.

## Development

The frontend uses HTML, CSS and JavaScript modules. The [server](./server.py) serves the app and handles movie search; the [library](./library.py) manages SQLite, imports and edit conflicts. Run the [library tests](./test_cinema.py) and [migration tests](./test_history.py) with `python3 -m unittest -v`. They use temporary databases and mocked catalog responses. Run `node test_recommendations.mjs` for [ranking tests](./test_recommendations.mjs) and `node test_year.mjs` for [yearly statistics](./test_year.mjs); Node is needed for JavaScript tests and hosted functions, not the Python app. Run `npm ci`, `npm test` and `npm run test:hosted` for the complete JavaScript suite.

## Credits

Film data and artwork: [TMDB](https://www.themoviedb.org/). This product uses the TMDB API but is not endorsed or certified by TMDB. Artwork belongs to its respective rights holders. DM Sans is bundled under the [SIL Open Font License](./assets/dm-sans-license.txt).
