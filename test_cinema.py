"""Regression tests use temporary databases and do not need a TMDB key."""
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import json
import unittest
from unittest.mock import patch
from urllib.request import Request
from http.client import HTTPConnection

from library import Conflict, Library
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
        self.assertEqual(old["journal"], LEGACY["journalEntry"])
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
        self.assertEqual(self.request("/api/library")[1]["movies"][0]["journal"], "Émotion 🎬")
        self.assertEqual(self.request(path, "DELETE", movie)[0], 200)
        self.assertEqual(self.request("/api/library")[1]["movies"], [])

    def test_allowlist_and_origin_boundaries(self):
        for path in ("/config.js", "/server.py", "/data/cinema.sqlite3", "/.git/config", "/assets/../config.js"):
            self.assertEqual(self.request(path)[0], 404)
        self.assertEqual(self.request("/api/library", Host="another.example")[0], 403)
        self.assertEqual(self.request("/api/import", "POST", {}, Origin="https://other.example")[0], 403)
        self.assertEqual(self.request("/api/import", "POST", {})[0], 400)


if __name__ == "__main__":
    unittest.main()
