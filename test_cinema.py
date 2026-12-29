"""Regression tests use temporary databases and do not need a TMDB key."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, datetime, timedelta
import errno
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from threading import Thread
import json
import unittest
from unittest.mock import patch
from urllib.request import Request
from http.client import HTTPConnection

from library import BackupError, Conflict, Library, revision
from server import ROOT, lookup, make_server

LEGACY = {
    "tmdbId": 157336, "title": "Interstellar", "year": "2014",
    "posterUrl": "https://image.tmdb.org/t/p/w500//yQvGrMoipbRoddT0ZR8tPoR7NfX.jpg",
    "journalEntry": "The ending stayed with me.", "tags": "space, family",
    "listType": "favorites", "createdAt": 1600000000000,
}


class LibraryTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "library.sqlite3"
        self.library = Library(self.path)

    def test_legacy_and_current_backup_round_trip(self):
        second = dict(LEGACY, tmdbId=42, listType="watch-later", journal="Second note", year="-")
        self.library.merge({"stores": {"movies": [LEGACY, second]}})
        data = self.library.read()
        films = {movie["id"]: movie for movie in data["movies"]}
        old = films["157336"]
        self.assertTrue(old["watched"] and old["favorite"] and not old["watchLater"])
        self.assertEqual(old["viewings"][0]["journal"], LEGACY["journalEntry"])
        self.assertEqual(old["viewings"][0]["watchedOn"], "")
        self.assertEqual(films["42"]["viewings"], [])
        self.assertEqual(old["createdAt"], LEGACY["createdAt"])
        self.assertEqual(films["42"]["journal"], LEGACY["journalEntry"] + "\n\nSecond note")
        self.assertTrue(films["42"]["watchLater"])
        self.assertEqual(self.library.merge(data), {"imported": 0, "skipped": 2})
        fresh = Library(self.path.with_name("restored.sqlite3"))
        fresh.merge(data)
        self.assertEqual(data, fresh.read())

    def test_stale_changes_do_not_overwrite_notes_or_resurrect_removed_movies(self):
        saved = self.library.save(LEGACY)
        edit = self.library.save(dict(saved, journal="Updated", feeling="Moved", rating=5))
        with self.assertRaises(Conflict):
            self.library.save(saved)
        with self.assertRaises(Conflict):
            self.library.remove(saved["id"], saved["updatedAt"])
        self.library.merge({"movies": [LEGACY]})
        self.assertEqual(Library(self.path).read()["movies"], [edit])
        self.library.remove(edit["id"], edit["updatedAt"])
        with self.assertRaises(Conflict):
            self.library.save(edit)
        self.assertEqual(self.library.read()["movies"], [])

    def test_invalid_backup_cannot_erase_or_partially_import(self):
        self.library.save(LEGACY)
        before = self.library.read()
        for payload in ({}, {"stores": []}, {"movies": "movies"},
                        {"movies": [dict(LEGACY, tmdbId=1), {"id": 2}]},
                        {"movies": [dict(LEGACY, posterUrl="https://invalid.example/other")]},
                        {"movies": [dict(LEGACY, createdAt=10**26)]}):
            with self.assertRaises(ValueError):
                self.library.merge(payload)
            self.assertEqual(self.library.read(), before)

    def test_settings_survive_reopening(self):
        theme = {"theme": "system", "accent": "rose", "compact": True}
        self.library.customize(theme)
        with self.assertRaises(ValueError):
            self.library.customize(dict(theme, accent="invalid"))
        self.assertEqual(Library(self.path).read()["settings"], theme)

    def test_shipped_movies_are_savable_and_have_artwork(self):
        movies = json.loads((ROOT / "catalog.json").read_text())
        for movie in movies:
            self.library.save(dict(movie, watchLater=True))
            self.assertTrue((ROOT / "assets/posters" / (movie["id"] + ".jpg")).is_file())
        self.assertEqual(len(movies), len(self.library.read()["movies"]))


class BackupTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "library.sqlite3"
        self.library = Library(self.path)

    def test_restores_notes_and_theme_after_restart_and_can_undo(self):
        movie = self.library.save(LEGACY)
        self.library.customize({"theme": "light", "accent": "peach", "compact": True})
        original = self.library.read()
        self.library.backup_now()
        self.library.save(dict(movie, journal="Newer review"))
        self.library.customize({"theme": "dark", "accent": "rose", "compact": False})
        changed = self.library.read()
        status = self.library.backup_status()
        manual = status["items"][0]
        self.assertEqual(manual["kind"], "manual")
        self.library.restore(manual["id"], status["revision"])
        reopened = Library(self.path)
        self.assertEqual(reopened.read(), original)
        status = reopened.backup_status()
        self.assertEqual(status["items"][0]["kind"], "safety")
        reopened.restore(status["items"][0]["id"], status["revision"])
        self.assertEqual(reopened.read(), changed)

    @patch("library.date", wraps=date)
    @patch("library.time.time_ns")
    def test_daily_rotation_skips_unchanged_days_and_preserves_manual(self, clock, local):
        def day(n):
            now = datetime(2026, 12, 20, 12) + timedelta(days=n)
            clock.return_value = int(now.timestamp()) * 10**9
            local.today.return_value = now.date()

        day(0)
        self.library.daily_backup()
        self.assertEqual(self.library.backup_status()["items"], [])
        self.library.save(LEGACY)
        self.library.backup_now()
        day(1)
        self.library = Library(self.path)
        self.library.daily_backup()
        self.assertEqual(len(self.library.backup_status()["items"]), 2)
        for n in range(1, 10):
            day(n)
            self.library.save(dict(LEGACY, tmdbId=n))
            self.library.save(dict(LEGACY, tmdbId=100 + n))
        status = self.library.backup_status()
        self.assertEqual([i["kind"] for i in status["items"]], ["daily"] * 7 + ["manual"])
        self.assertEqual([i["count"] for i in status["items"][:7]], [18, 16, 14, 12, 10, 8, 6])
        day(10)
        restarted = Library(self.path)
        restarted.daily_backup()
        self.assertEqual(restarted.backup_status()["items"][0]["count"], 19)

    def test_disk_full_preserves_snapshots_and_committed_movie(self):
        self.library.save(LEGACY)
        before = self.library.backup_status()
        with patch("library.os.replace", side_effect=OSError(errno.ENOSPC, "Disk full")):
            with self.assertRaises(BackupError):
                self.library.backup_now()
            self.library.save(dict(LEGACY, tmdbId=12))
            current = self.library.backup_status()
            self.assertEqual(current["count"], 2)
            self.assertTrue(current["error"])
            with self.assertRaises(BackupError):
                self.library.restore(before["items"][0]["id"], current["revision"])
        self.assertEqual(self.library.backup_status()["items"], before["items"])
        self.assertEqual(len(list(self.library.backup_dir.iterdir())), 1)
        self.assertEqual(len(self.library.read()["movies"]), 2)

    def test_failed_daily_backup_does_not_fail_save_and_retries(self):
        with patch("library.os.replace", side_effect=OSError(errno.ENOSPC, "Disk full")):
            self.library.save(LEGACY)
        self.assertTrue(self.library.backup_status()["error"])
        self.assertEqual(list(self.library.backup_dir.iterdir()), [])
        self.library.save(dict(LEGACY, tmdbId=12))
        status = self.library.backup_status()
        self.assertFalse(status["error"])
        self.assertEqual(status["items"][0]["count"], 2)

    def test_restore_rollback_after_replacing_rows(self):
        self.library.save(LEGACY)
        self.library.save(dict(LEGACY, tmdbId=12))
        before = self.library.read()
        status = self.library.backup_status()

        def fail_after_delete(db):
            if db.total_changes:
                raise sqlite3.OperationalError("simulated failure during verification")
            return revision(db)

        with patch("library.revision", side_effect=fail_after_delete):
            with self.assertRaises(BackupError):
                self.library.restore(status["items"][0]["id"], status["revision"])
        self.assertEqual(Library(self.path).read(), before)
        self.assertEqual(self.library.backup_status()["items"][0]["kind"], "safety")

    def test_changed_or_corrupt_backup_is_not_restored(self):
        self.library.save(LEGACY)
        before = self.library.read()
        status = self.library.backup_status()
        key = status["items"][0]["id"]
        path = self.library.backup_dir / (key + ".sqlite3")
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("DELETE FROM movies")
        with self.assertRaises(BackupError):
            self.library.restore(key, status["revision"])
        path.write_bytes(b"broken")
        self.assertIsNone(self.library.backup_status()["items"][0]["count"])
        with self.assertRaises(BackupError):
            self.library.restore(key, status["revision"])
        self.assertEqual(before, self.library.read())

    def test_concurrent_save_and_restore_keep_the_new_entry(self):
        self.library.save(LEGACY)
        status = self.library.backup_status()
        with ThreadPoolExecutor(max_workers=2) as pool:
            edit = pool.submit(self.library.save, dict(LEGACY, tmdbId=100))
            restore = pool.submit(self.library.restore, status["items"][0]["id"], status["revision"])
            edit.result(timeout=5)
            try:
                restore.result(timeout=5)
            except BackupError as error:
                self.assertIn("library changed", str(error))
        self.assertEqual(len(self.library.read()["movies"]), 2)


class CatalogTests(unittest.TestCase):
    @patch("server.fetch_json")
    def test_access_token_is_sent_only_as_a_header(self, fetch):
        fetch.return_value = {"results": [
            {"id": 1, "title": "Jersey", "genre_ids": [18], "original_language": "te"},
            {"id": 2, "title": "Excluded", "adult": True}
        ]}
        token = "eyJ.example.test"
        result = lookup(token, "Jersey", "", "", False, False, 1)
        request = fetch.call_args.args[0]
        self.assertIsInstance(request, Request)
        self.assertNotIn(token, request.full_url)
        self.assertEqual(request.get_header("Authorization"), "Bearer " + token)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["language"], "Telugu")
        self.assertEqual(result[0]["genres"], ["Drama"])

    @patch("server.fetch_json")
    def test_genre_and_language_discovery(self, fetch):
        fetch.return_value = {"results": []}
        lookup("fake-key", "", "Drama", "Telugu", True, True, 2)
        url = fetch.call_args.args[0].full_url
        for part in ("discover/movie", "with_genres=18", "with_original_language=te",
                     "with_origin_country=IN", "primary_release_date.gte", "include_adult=false"):
            self.assertIn(part, url)

    @patch("server.fetch_json")
    def test_no_key_fallback(self, fetch):
        fetch.return_value = {"metas": [
            {"id": "tt2543164", "type": "movie", "name": "Arrival", "releaseInfo": "2016"}
        ]}
        self.assertEqual(lookup("", "Arrival", "", "", False, False, 3)[0]["date"], "2016")


class HttpTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.server = make_server(0, Path(folder.name) / "test.sqlite3")
        self.server.key = ""
        self.addCleanup(self.server.server_close)
        Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.shutdown)

    def request(self, path, method="GET", body=None, **headers):
        with closing(HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)) as conn:
            if body is not None:
                headers["Content-Type"] = "application/json"
                body = json.dumps(body)
            conn.request(method, path, body=body, headers=headers)
            response = conn.getresponse()
            if path.startswith("/api/"):
                self.assertEqual(response.getheader("Cache-Control"), "no-store")
            return response.status, json.loads(response.read())

    def test_browser_save_edit_delete(self):
        path = "/api/movies/123"
        film = {"id": "123", "title": "Test", "watchLater": True}
        status, movie = self.request(path, "PUT", film)
        self.assertEqual(status, 200)
        self.assertEqual(self.request(path, "PUT", film)[0], 409)
        status, movie = self.request(path, "PUT", dict(movie, journal="Émotion 🎬", watched=True))
        self.assertEqual(status, 200)
        self.assertEqual(self.request("/api/library")[1]["movies"][0]["viewings"][0]["journal"], "Émotion 🎬")
        self.assertEqual(self.request(path, "DELETE", movie)[0], 200)
        self.assertEqual(self.request("/api/library")[1]["movies"], [])

    def test_allowlist_and_origin_boundaries(self):
        for path in ("/config.js", "/server.py", "/data/cinema.sqlite3", "/.git/config", "/assets/../config.js"):
            self.assertEqual(self.request(path)[0], 404)
        self.assertEqual(self.request("/api/library", Host="another.example")[0], 403)
        self.assertEqual(self.request("/api/import", "POST", {}, Origin="https://other.example")[0], 403)
        self.assertEqual(self.request("/api/import", "POST", {})[0], 400)

    def test_collection_only_movie_survives_collection_deletion(self):
        status, group = self.request("/api/collections", "POST", {"name": "Weekend"})
        self.assertEqual(status, 201)
        movie = {"id": "42", "title": "Sample", "collectionIds": [group["id"]]}
        self.assertEqual(self.request("/api/movies/42", "PUT", movie)[0], 200)
        self.assertEqual(self.request("/api/collections", "PUT", dict(group, name="Sunday"))[0], 200)
        self.assertEqual(self.request("/api/collections", "DELETE", group)[0], 200)
        data = self.request("/api/library")[1]
        self.assertEqual(data["version"], 2)
        self.assertEqual(data["movies"][0]["collectionIds"], [])
        self.assertEqual(data["movies"][0]["viewings"], [])
        self.assertEqual(data["collections"], [])

    def test_backup_preview_confirmation_and_stale_restore(self):
        self.assertEqual(self.request("/api/backups", "POST", {})[0], 201)
        status = self.request("/api/backups")[1]
        item = status["items"][0]
        self.assertEqual(item["count"], 0)
        self.assertEqual(self.request("/data/backups/" + item["id"] + ".sqlite3")[0], 404)
        body = {"id": item["id"], "revision": status["revision"]}
        url = "/api/backups/restore"
        self.assertEqual(self.request(url, "POST", body)[0], 400)
        body["confirm"] = True
        self.assertEqual(self.request(url, "POST", dict(body, id="../test.sqlite3"))[0], 409)
        self.request("/api/import", "POST", {"movies": [LEGACY]})
        self.assertEqual(self.request(url, "POST", body)[0], 409)
        fresh = self.request("/api/backups")[1]
        self.assertEqual(fresh["count"], 1)
        body["revision"] = fresh["revision"]
        self.assertEqual(self.request(url, "POST", body)[0], 200)
        self.assertEqual(self.request("/api/library")[1]["movies"], [])
        self.assertEqual(self.request("/api/backups")[1]["items"][0]["kind"], "safety")


if __name__ == "__main__":
    unittest.main()
