# Set up My Cinema

[Back to the README](./README.md)

## 1. Get the project

For the local version, you need a modern browser and Python 3.10 or newer with the standard SQLite module. No Node.js, database service or third-party Python packages are needed.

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
- **Different address, device or browser:** open the original app where your movies were saved. Choose **Settings → Export JSON Backup**. On the updated hosted app, choose **Import movies** and then **Settings → Export JSON**. In the local app, choose **Settings → Import JSON** and select that backup.

Both older JSON formats (`stores.movies` and `movies`) are supported. Version 2 exports include collections, membership IDs and individual viewings. Import keeps existing movies and reviews, adds missing related entries by ID, and never clears the library. Repeating the same import does not duplicate a viewing. Old browser favorites also appear in Watched. The importer preserves both previous review fields and does not delete the browser copy.

**Verify your lists and reviews before clearing any old browser data.**

### Upgrading an existing SQLite library

Stop the old server before launching the new version. It verifies a **Before upgrade** snapshot, then upgrades the database in a transaction. If either step fails, the original data stays intact. The old server must not be used to edit the new database.

Previously watched movies get one **Date unknown** viewing containing the original review. Unwatched notes stay as **Movie notes**. Open a viewing in Journal and enter the actual date if you know it. Adding a new viewing defaults to today's local date; clear the date if unknown. Use **Watch again** for a separate entry instead of replacing the old one.

Restoring an older snapshot in the new app automatically converts it to the current format. To return to the old software instead, stop the server, keep a separate copy of the current database, then copy the pre-upgrade snapshot to `data/cinema.sqlite3` before starting the old version. The old version cannot represent newer viewings or collections.

## Backups and recovery

### Automatic and manual snapshots

Open **Settings → Library & backups** to see the last verified backup and any errors. The local server checks at startup and after changes. It creates at most one daily snapshot per local calendar day, skipping an empty new library and days with no changes since the last daily copy. It does not run in the background when the server is stopped.

Snapshots include movies, journal entries, ratings, tags and appearance settings. They live in `data/backups/`. My Cinema keeps the seven most recent verified daily snapshots. **Back up now** creates an additional manual snapshot, even if today's daily copy already exists. Use it after important edits: changes made after today's snapshot are not in that copy. Manual and safety copies do not expire automatically.

### Restore or undo a restore

1. Open **Settings → View backups**. Pick a copy by date, type and movie count. Invalid copies cannot be selected.
2. Select **Restore**. Check both counts before confirming. This **replaces** the entire library and settings, unlike JSON import. Cancel to leave everything unchanged.
3. My Cinema verifies the snapshot again and creates a **Before restore** safety copy. If the library changed since the preview, review the refreshed list before retrying. If the safety copy fails, the restore stops without changing your library.
4. To undo, restore the **Before restore** copy from just before the change. Check your lists and journal after restoring.

If a backup fails, check disk space and write access to the data folder, then try **Back up now**. A failed automatic backup does not undo a successful movie save.

### Keep a separate copy

**Local snapshots cannot protect against losing the disk or deleting the project folder.** Store another copy on a different device.

- **Movies and journal:** choose **Settings → Export JSON**. Keep the downloaded copy somewhere separate from the project. **Import JSON** adds missing movies; it does not roll back newer edits to existing movies.
- **Complete library, including preferences:** stop the server and copy `data/cinema.sqlite3` to a safe location. To restore it, stop the server, set aside any current database first, then place the saved file at the same path and restart.

Backups can contain private reviews. Git ignores the database, the local credential file and the default backup filenames. A GitHub push is **not** a library backup.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Port 8000 is busy | Start with `python3 server.py --port 8080` (Windows: `py -3 server.py --port 8080`) and use [port 8080](http://127.0.0.1:8080/). |
| Library disconnected | Start the server and open the address it prints, then select **Reconnect**. |
| Cloud service unavailable | Confirm that Netlify built the functions, not just the static files. Check your site address and connection. |
| Search only shows local movies | Check your connection and active filters. For TMDB, check the credential, including any environment override, then restart. |
| Library looks empty after moving folders | Check which project copy the terminal is running. Each copy uses its own `data` directory. Restore a backup if needed. |

## Online setup and sync

### Deploy to Netlify

1. Connect the Git repository and select the branch containing the sync changes. Use the repository root as the base. [netlify.toml](./netlify.toml) builds the public files in `dist` and configures the **search** and **sync** functions. Use a current Node.js 22 runtime. Do not publish the repository root or drag and drop only the static output.
2. In the site's Netlify environment settings, add `TMDB_API_KEY` for **Functions**. Use a TMDB access token or v3 key, then redeploy. Never add the credential to Git. Without it, online title search falls back to Cinemeta; advanced live discovery requires TMDB.
3. Check the deployment log for both functions. The sync function uses the site's [Netlify Blobs store](https://docs.netlify.com/build/data-and-storage/netlify-blobs/). A static-only host such as GitHub Pages does not provide these routes.
4. On first use, load the HTTPS site online. The service worker caches the interface and bundled artwork. The hosted app uses IndexedDB for offline edits and device-local snapshots. Private library responses are never stored in the service worker cache. Export a separate backup before clearing site data.

### Connect your devices

- **First device:** open Settings → Cloud sync. If using the Python app, type your own trusted Netlify HTTPS address. Give the device a recognizable name, leave the key blank, review what will upload, check the consent box and confirm. Save the displayed recovery key in a password manager. The app does not offer an email reset.
- **Next device:** visit the same site and enter the saved key instead of creating a new account. Connecting merges the current device's library with the cloud copy. Use a fresh browser profile for another person's library. For the Python app, use only one syncing browser per SQLite library.
- **Pending:** the app keeps edits locally and compares them with the last acknowledged library on reconnect, after edits, on focus or during periodic checks while open. Choose **Sync now** to retry immediately. Wait for **Synced** before clearing storage or switching devices.
- **Action needed:** review competing edits, choose a version for every conflict, then select **Sync now**. For competing journal text, **Keep both reviews** places both versions in the same entry. Delete-versus-edit conflicts also require a choice.
- **Stop syncing:** sign out to keep a local working copy. Revoke a lost device from another connected device. Revocation blocks its device token, not someone who still knows the master recovery key. **Delete cloud copy** requires the recovery key, invalidates the devices and removes the active cloud library. Local copies and backups remain. Delete site data separately on a shared computer only after protecting your data.

### Limits and privacy

This is designed for small personal libraries, not an unrestricted public service. The host can read the data. Recovery keys and device tokens are bearer credentials. The service stores their hashes, and the browser retains its device token. The recovery key is shown on creation only. Do not share it or include it in a screenshot.

The sync endpoint accepts up to 25 registered devices per account and limits each request to 4.5 million characters; hosting request-size limits also apply. Oversized libraries remain local. Registration is open to visitors. Review usage limits, access controls and abuse protection before public promotion. Sync propagates deletions and restores too; it is not a substitute for independent backups.

### Production checks

Use synthetic movies and separate browser profiles before linking a real library:

1. Search for a title outside the local catalog. Try a language filter, a bookmark, a collection, a dated review, **For you** and **Year in Cinema**. Refresh and verify the saved entries.
2. Create a disposable sync account in profile A and connect B with its key. Check that edits arrive in both directions. Use another account to check isolation.
3. Edit the same review offline in both profiles. Reconnect one at a time, resolve the conflict with **Keep both**, reload, and check both texts. Test deleting a movie while the other profile is offline.
4. Verify JSON export/import and snapshot recovery, revoke B and confirm it can no longer sync. Delete only the disposable cloud copy. Confirm local entries remain.

For local development, `npm ci` installs the hosted SDK. Run `npm test` for unit tests and `npm run test:hosted` for an integration test using Netlify's local Blobs emulator. Neither command deploys the app or accesses your personal library.
