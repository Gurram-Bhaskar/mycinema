# Set up My Cinema

[Back to the README](./README.md)

## 1. Get the project

You need a modern browser and Python 3.10 or newer with the standard SQLite module. No Node.js, database service or third-party Python packages are needed.

If you already have the project, open a terminal in its folder and skip to step 2. Otherwise, download and extract the GitHub ZIP or clone the repository:

```sh
git clone https://github.com/Gurram-Bhaskar/mycinema.git
cd mycinema
```

## 2. Start the app

| Platform | Command |
| --- | --- |
| Linux or macOS | `python3 server.py` |
| Windows | `py -3 server.py` |

Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) in your browser. The server creates `data/cinema.sqlite3` on first launch. Keep the terminal open. Press **Ctrl+C** to stop the server; run the same command to start it again.

Use the supplied [server](./server.py), not Live Server, a generic file server, or a double-click on the HTML file. The supplied server binds to this computer only and does not serve the database or your API credential. It has no user authentication, so use it on a trusted computer.

**Check the setup:** bookmark a movie in Discover, open Watch Later and reload the page. The movie should still be there. Tap its bookmark again if you want to remove it.

## 3. Enable TMDB search (optional)

The built-in movies, manual entries and journal work offline while the server is running. Without a key, online title search uses Cinemeta, which provides less metadata. To enable live TMDB search and discovery filters:

1. Get a read access token or v3 API key from your [TMDB API settings](https://www.themoviedb.org/settings/api).
2. If `config.js` does not already exist, copy [config.example.js](./config.example.js) to `config.js` next to `server.py`. Keep the original example unchanged.
3. In the copy, replace the placeholder between the quotes with your credential. Leave the variable name as `TMDB_API_KEY`.
4. Restart the server. Open Settings and check that the catalog credit says **Search powered by TMDB**. Try a title outside the built-in catalog.

Alternatively, set the `TMDB_API_KEY` environment variable before starting the server. It takes precedence over the local file. Keep credentials out of screenshots, commits and shared backups.

## Import your old library

Browser storage belongs to the original browser profile and exact address, including the protocol, hostname and port. For example, `localhost` and `127.0.0.1` are different browser origins.

- **Same address and browser profile:** choose **Import movies** when prompted, or **Settings → Import original browser library**.
- **Different address, device or browser:** open the original app where your movies were saved. Choose **Settings → Export JSON Backup**. If the new static preview is there instead, use **Export JSON** in the migration notice. In the local app, choose **Settings → Import JSON** and select that backup.

Both the old `stores.movies` format and the current `movies` format are supported. Imports skip IDs already in SQLite and never clear the library. Old favorites also appear in Watched. The importer preserves both previous review fields and does not delete the browser copy.

**Verify your lists and reviews before clearing any old browser data.**

## Backups and recovery

- **Movies and journal:** choose **Settings → Export JSON**. Keep the downloaded copy somewhere separate from the project. **Import JSON** adds missing movies; it does not roll back newer edits to existing movies.
- **Complete library, including preferences:** stop the server and copy `data/cinema.sqlite3` to a safe location. To restore it, stop the server, set aside any current database first, then place the saved file at the same path and restart.

Backups can contain private reviews. Git ignores the database, the local credential file and the default backup filenames. A GitHub push is **not** a library backup.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Port 8000 is busy | Start with `python3 server.py --port 8080` (Windows: `py -3 server.py --port 8080`) and use [port 8080](http://127.0.0.1:8080/). |
| Library disconnected | Start the server and open the address it prints, then select **Reconnect**. |
| Catalog preview only | A static host cannot run the Python service. Start the app locally using step 2. |
| Search only shows local movies | Check your connection and active filters. For TMDB, check the credential, including any environment override, then restart. |
| Library looks empty after moving folders | Check which project copy the terminal is running. Each copy uses its own `data` directory. Restore a backup if needed. |
