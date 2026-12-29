"""Integration checks for migrations, collections and per-viewing journals."""
from contextlib import closing
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from library import BackupError, Conflict, Library, clean_movie


class HistoryTests(TestCase):
    def test_sync_apply_is_atomic_and_rejects_stale_edits(self):
        lib = Library(self.path)
        original = lib.read()
        lib.save(dict(id="123", title="Test", favorite=True))
        before = lib.read()
        with self.assertRaises(Conflict):
            lib.merge(original, replace_base=original)
        bad = dict(original, movies=[{"id": "bad"}])
        with self.assertRaises(ValueError):
            lib.merge(bad, replace_base=before)
        self.assertEqual(lib.read(), before)
        lib.merge(original, replace_base=before)
        self.assertEqual(lib.read(), original)
        lib.merge(before, replace_base=original)
        self.assertEqual(lib.read(), before)

    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.path = self.folder / "cinema.sqlite3"

    def create_original(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("CREATE TABLE movies (id TEXT PRIMARY KEY, record TEXT, created INTEGER, updated INTEGER)")
            db.execute("CREATE TABLE preferences (id INTEGER PRIMARY KEY, value TEXT)")
            for key, watched in (("1", True), ("2", False)):
                record = clean_movie(dict(id=key, title="Test", watched=watched, date="2001",
                                          journal="Existing review", rating=4, feeling="Moved"))
                db.execute("INSERT INTO movies VALUES (?,?,100,200)", (key, json.dumps(record)))

    def test_migration_and_old_restore_are_repeatable(self):
        self.create_original()
        lib = Library(self.path)
        original = lib.read()
        self.assertEqual(original["version"], 2)
        one, two = original["movies"]
        self.assertEqual(one["viewings"][0]["watchedOn"], "")
        self.assertEqual(one["viewings"][0]["journal"], "Existing review")
        self.assertEqual(one["journal"], "")
        self.assertEqual(two["viewings"], [])
        self.assertEqual(two["journal"], "Existing review")
        lib = Library(self.path)
        self.assertEqual(lib.read(), original)
        copies = lib.backup_status()["items"]
        self.assertEqual([c["kind"] for c in copies], ["upgrade"])
        lib.collection({"name": "Test"})
        lib.restore(copies[0]["id"], lib.backup_status()["revision"])
        self.assertEqual(lib.read(), original)
        status = lib.backup_status()
        lib.restore(status["items"][0]["id"], status["revision"])
        self.assertEqual(lib.read()["collections"][0]["name"], "Test")

    def test_migration_failure_leaves_original_usable(self):
        self.create_original()
        with patch("library.migrate_reviews", side_effect=RuntimeError):
            with self.assertRaises(RuntimeError):
                Library(self.path)
        with closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM movies").fetchone()[0], 2)
            self.assertFalse(db.execute("SELECT 1 FROM sqlite_master WHERE name='viewings'").fetchone())
        with patch("library.os.replace", side_effect=OSError):
            with self.assertRaises(BackupError):
                Library(self.path)
        self.assertEqual(len(Library(self.path).read()["movies"]), 2)

    def test_rewatch_collections_and_merge(self):
        lib = Library(self.path)
        first = lib.collection({"name": "Comfort films"})
        other = lib.collection({"name": "Weekends"})
        movie = lib.save({"id": "1", "title": "Test", "favorite": True, "watched": True,
                          "collectionIds": [first["id"], other["id"], first["id"]],
                          "viewings": [{"id":"a", "watchedOn":"2021-05-01", "feeling":"Happy"}]})
        self.assertEqual(len(movie["collectionIds"]), 2)
        lib.collection(other, delete=True)
        lib.collection(dict(first, name="Renamed"))
        movie = lib.read()["movies"][0]
        self.assertEqual(movie["collectionIds"], [first["id"]])
        self.assertTrue(movie["favorite"])
        fresh = Library(self.folder / "fresh.sqlite3")
        fresh.merge(lib.read())
        movie["viewings"].append({"id":"b", "watchedOn":"2022-06-02", "feeling":"Moved"})
        movie = lib.save(movie)
        movie["viewings"][1]["journal"] = "The second time"
        lib.save(movie)
        backup = json.loads(json.dumps(lib.read()))
        restored = Library(self.folder / "restored.sqlite3")
        restored.merge(backup)
        restored.merge(backup)
        self.assertEqual(restored.read(), backup)
        fresh.merge(backup)
        fresh.merge(backup)
        result = fresh.read()
        self.assertEqual(len(result["movies"]), 1)
        self.assertEqual(result["collections"], [dict(first, name="Renamed")])
        self.assertEqual(result["movies"][0]["viewings"], backup["movies"][0]["viewings"])
        self.assertEqual(result["movies"][0]["viewings"][0]["feeling"], "Happy")
        self.assertEqual(result["movies"][0]["viewings"][1]["journal"], "The second time")
        with self.assertRaises(Conflict):
            lib.save(movie)
        lib.backup_now()
        before = lib.read()
        lib.collection(first, delete=True)
        status = lib.backup_status()
        lib.restore(status["items"][0]["id"], status["revision"])
        self.assertEqual(before, lib.read())

    def test_invalid_related_records_roll_back_everything(self):
        lib = Library(self.path)
        before = lib.read()
        for bad in [{"viewings":[{"id":"a","watchedOn":"2020-02-31"}]},
                    {"collectionIds":["unknown"]}, {"viewings":[{"id":"<bad>"}]}]:
            with self.assertRaises(ValueError):
                lib.merge({"version":2, "collections":[{"id":"one","name":"Example"}],
                           "movies":[dict(id="123", title="Film", watched=True, **bad)]})
            self.assertEqual(before, lib.read())
