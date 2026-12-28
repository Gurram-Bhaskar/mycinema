# My Cinema

A personal movie library and journal for remembering **what you watched and how it made you feel**. Pick a movie by mood, save it for later, and keep your thoughts in a local SQLite database.

**[Setup guide](./SETUP.md)** · [Import an old library](./SETUP.md#import-your-old-library) · [Back up your data](./SETUP.md#backups-and-recovery) · [Implementation roadmap](./ROADMAP.md)

![My Cinema in dark mode, with La La Land in the spotlight and movies organized by mood](./assets/preview.jpg)

## Quick start

With Python 3.10 or newer, run this from the project directory:

```sh
python3 server.py
```

Open [My Cinema](http://127.0.0.1:8000/) and leave the server running. No package installs or API key are required for the built-in catalog. See the [setup guide](./SETUP.md) for Windows, live TMDB search, and troubleshooting.

## Using My Cinema

| View | What you can do |
| --- | --- |
| Discover | Explore 54 local films by mood, filter by language, genre or release date, and press `/` to search. |
| Watch Later | Bookmark a poster. Marking a movie watched clears the bookmark; add it back to plan a rewatch. |
| Favorites | Heart the films you want to return to, without losing your notes. |
| Watched | Browse your watch history and reopen a movie to edit it. |
| Journal | Rate a movie, choose a feeling, write a review and add tags. Preview your text before copying or sharing it. |

Can't find a title? Use **Add movie** in a list or search results. **Settings** offers light, dark and system themes, four accent colors, compact posters and library backups.

## Where your data lives

- Your lists, journal and preferences stay in `data/cinema.sqlite3` on this computer. Clearing browser data does not erase the database. Deleting the project folder **does** remove it.
- The local server shares one library across browsers on this computer. There are no accounts or cloud sync. A static Netlify deployment is a catalog preview and can export old browser data; it cannot save to SQLite.
- Discover sends online searches to TMDB or, without a key, Cinemeta. Poster requests go to image providers. Searches inside your lists and journal stay local.

## Development

The frontend uses HTML, CSS and JavaScript modules. The [server](./server.py) serves the app and handles movie search; the [library](./library.py) manages SQLite, imports and edit conflicts. Run the [regression tests](./test_cinema.py) with `python3 -m unittest -v`. They use temporary databases and mocked catalog responses.

## Credits

Film data and artwork: [TMDB](https://www.themoviedb.org/). This product uses the TMDB API but is not endorsed or certified by TMDB. Artwork belongs to its respective rights holders. DM Sans is bundled under the [SIL Open Font License](./assets/dm-sans-license.txt).
