"""Private, single-user movie library. No browser storage is required."""
from contextlib import closing, contextmanager
from datetime import date
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile
from threading import RLock
import time
from uuid import uuid4

DEFAULT_SETTINGS = {"theme": "dark", "accent": "violet", "compact": False}
ID_PATTERN = re.compile(r"(?:[1-9]\d{0,11}|tt\d{6,12}|manual-[a-f0-9-]{36})", re.ASCII)
POSTER_PATTERN = re.compile(
    r"https://(?:image\.tmdb\.org/t/p/(?:w\d+|original)/+[\w-]+\.(?:jpg|png|webp)"
    r"|images\.metahub\.space/poster/small/tt\d+/img)"
)


class Conflict(Exception):
    """A newer version already exists, or another window removed this entry."""


class BackupError(Exception):
    """A recoverable backup or restore failure, safe to show in Settings."""


COPY_ERRORS = (sqlite3.Error, OSError, ValueError, TypeError, RecursionError)


def check(condition, message="Invalid movie data."):
    if not condition:
        raise ValueError(message)


def settings(values):
    check(isinstance(values, dict), "Invalid preferences.")
    check(values.get("theme") in ("dark", "light", "system"))
    check(values.get("accent") in ("violet", "mint", "peach", "rose"))
    check(isinstance(values.get("compact"), bool))
    return {k: values[k] for k in DEFAULT_SETTINGS}


def clean_movie(source):
    """Accept current records and both versions of the old IndexedDB journal."""
    check(isinstance(source, dict))
    key = str(source.get("id", source.get("tmdbId", "")))
    check(ID_PATTERN.fullmatch(key), "Invalid movie ID.")

    def string(name, limit=256):
        text = source.get(name, "")
        check(isinstance(text, str) and len(text) <= limit, f"Invalid {name} for movie {key}.")
        return text.strip()

    title = string("title", 500)
    check(title, "A movie title is required.")
    date = str(source.get("date") or source.get("year") or "")
    if date == "-":
        date = ""
    check(not date or re.fullmatch(r"\d{4}(-\d{2}-\d{2})?", date))
    poster = string("posterUrl", 500)
    check(not poster or POSTER_PATTERN.fullmatch(poster), "Unrecognized poster URL.")
    movie = {
        "id": key, "title": title, "date": date, "posterUrl": poster,
        "language": string("language"), "director": string("director", 1000),
        "runtime": string("runtime"), "overview": string("overview", 20000),
        "feeling": string("feeling", 80), "tags": string("tags", 4096),
        "rating": source.get("rating", 0), "score": source.get("score", 0),
    }
    for name in ("genres", "moods"):
        items = source.get(name, [])
        check(isinstance(items, list) and len(items) <= 30)
        check(all(isinstance(s, str) and len(s) <= 80 for s in items))
        movie[name] = items
    check(type(movie["rating"]) is int and 0 <= movie["rating"] <= 5)
    check(type(movie["score"]) in (int, float) and 0 <= movie["score"] <= 10)

    # A few old clients wrote different reviews under both keys. Preserve both.
    entries = dict.fromkeys([string("journalEntry", 100000), string("journal", 200002)])
    movie["journal"] = "\n\n".join(filter(None, entries))
    check(len(movie["journal"]) <= 200002, "Review is too long.")
    previous = source.get("listType")
    check(previous in (None, "favorites", "watched", "watch-later"))
    flags = {"favorite": previous == "favorites", "watchLater": previous == "watch-later",
             "watched": previous in ("favorites", "watched")}
    for name, default in flags.items():
        movie[name] = source.get(name, default)
        check(isinstance(movie[name], bool))
    if source.get("kept") is True or source.get("collectionIds"):
        movie["kept"] = True
    check(movie.get("kept") or any(movie[name] for name in (*flags, "journal", "rating", "feeling", "tags")),
          "Pick a list or add a journal entry.")
    return movie


def timestamp():
    return time.time_ns() // 1_000_000


OLD_TABLES = ("movies", "preferences")
TABLES = OLD_TABLES + ("collections", "viewings", "collection_movies")
REVIEW = ("rating", "feeling", "journal", "tags")


def schema_tables(db):
    version = db.execute("PRAGMA user_version").fetchone()[0]
    if version not in (0, 2):
        raise BackupError("Unsupported library version. Update My Cinema first.")
    return TABLES if version == 2 else OLD_TABLES


def related_id(value):
    check(isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,90}", value),
          "Invalid viewing or collection ID.")
    return value


def collection_name(value):
    check(isinstance(value, str) and 0 < len(value.strip()) <= 60, "Enter a collection name (1–60 characters).")
    return value.strip()


def clean_viewing(item):
    check(isinstance(item, dict))
    day = item.get("watchedOn", "")
    check(isinstance(day, str) and (not day or re.fullmatch(r"\d{4}-\d{2}-\d{2}", day)))
    if day:
        check(date.fromisoformat(day) <= date.today(), "A viewing cannot be in the future.")
    result = {"id": related_id(item.get("id")), "watchedOn": day, "rating": item.get("rating", 0)}
    check(type(result["rating"]) is int and 0 <= result["rating"] <= 5)
    for key, limit in (("feeling", 80), ("tags", 4096), ("journal", 200002)):
        value = item.get(key, "")
        check(isinstance(value, str) and len(value) <= limit)
        result[key] = value.strip()
    return result


def legacy_viewing(movie):
    # Deterministic so repeated legacy imports don't create rewatch events.
    entry = {"id": "legacy-" + movie["id"], "watchedOn": ""}
    for key in REVIEW:
        entry[key] = movie[key]
        movie[key] = 0 if key == "rating" else ""
    return entry


def migrate_reviews(db):
    for key, record in db.execute("SELECT id, record FROM movies").fetchall():
        movie = json.loads(record)
        if movie["watched"]:
            viewing = legacy_viewing(movie)
            db.execute("INSERT INTO viewings VALUES (?, ?, ?)", (viewing["id"], key, json.dumps(viewing)))
            db.execute("UPDATE movies SET record=? WHERE id=?", (json.dumps(movie), key))


def unpack_movie(source):
    movie = clean_movie(source)
    entries = source.get("viewings", [])
    groups = source.get("collectionIds", [])
    check(isinstance(entries, list) and isinstance(groups, list))
    entries = [clean_viewing(item) for item in entries]
    check(len({v["id"] for v in entries}) == len(entries), "Duplicate viewing ID.")
    if not entries and movie["watched"]:
        entries = [legacy_viewing(movie)]
    movie["watched"] = bool(entries)
    return movie, entries, sorted({related_id(key) for key in groups})


def add_relations(db, key, entries, groups):
    for entry in entries:
        old = db.execute("SELECT movie_id FROM viewings WHERE id=?", (entry["id"],)).fetchone()
        check(not old or old[0] == key, "Viewing belongs to a different movie.")
        if not old:
            db.execute("INSERT INTO viewings VALUES (?, ?, ?)", (entry["id"], key, json.dumps(entry)))
    for group in groups:
        check(db.execute("SELECT 1 FROM collections WHERE id=?", (group,)).fetchone(),
              "Collection no longer exists. Reopen the movie.")
        db.execute("INSERT OR IGNORE INTO collection_movies VALUES (?, ?)", (group, key))


def revision(db, tables=None):
    """Compare logical content, not SQLite page layout or the last movie date."""
    digest = hashlib.sha256()
    for table in tables or schema_tables(db):
        digest.update(table.encode())
        for row in db.execute(f"SELECT * FROM {table} ORDER BY 1, 2"):
            digest.update(json.dumps(row).encode())
    return digest.hexdigest()


def verify_copy(db):
    if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise BackupError("The backup failed its integrity check.")
    objects = set(db.execute("SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'"))
    tables = schema_tables(db)
    if objects != {("table", name) for name in tables}:
        raise BackupError("The backup has an unsupported schema.")
    if tables == TABLES:
        check(not db.execute("PRAGMA foreign_key_check").fetchone())
        for key, name in db.execute("SELECT id, name FROM collections"):
            related_id(key)
            collection_name(name)
        for key, record in db.execute("SELECT id, record FROM viewings"):
            check(clean_viewing(json.loads(record))["id"] == key)
    for key, record, created, updated in db.execute("SELECT id, record, created, updated FROM movies"):
        movie = json.loads(record)
        check(clean_movie(movie)["id"] == key and movie.get("id") == key)
        check(type(created) is int and type(updated) is int)
    for key, value in db.execute("SELECT id, value FROM preferences"):
        check(key == 1)
        settings(json.loads(value))


class Library:
    def __init__(self, path):
        self.path = path
        self.backup_dir = path.parent / "backups"
        self._lock = RLock()
        self._daily_date = None
        self._verified_counts = {}
        self.backup_error = ""
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            if schema_tables(db) == TABLES:
                return
            if db.execute("SELECT 1 FROM sqlite_master WHERE type='table'").fetchone():
                self._create_backup("upgrade")
            else:
                db.execute("CREATE TABLE movies (id TEXT PRIMARY KEY, record TEXT NOT NULL, "
                           "created INTEGER NOT NULL, updated INTEGER NOT NULL)")
                db.execute("CREATE TABLE preferences (id INTEGER PRIMARY KEY CHECK (id=1), value TEXT NOT NULL)")
            db.execute("CREATE TABLE collections (id TEXT PRIMARY KEY, name TEXT NOT NULL)")
            db.execute("CREATE TABLE viewings (id TEXT PRIMARY KEY, movie_id TEXT NOT NULL "
                       "REFERENCES movies(id) ON DELETE CASCADE, record TEXT NOT NULL)")
            db.execute("CREATE TABLE collection_movies (collection_id TEXT REFERENCES collections(id) "
                       "ON DELETE CASCADE, movie_id TEXT REFERENCES movies(id) ON DELETE CASCADE, "
                       "PRIMARY KEY (collection_id, movie_id)) WITHOUT ROWID")
            migrate_reviews(db)
            db.execute("PRAGMA user_version=2")
            verify_copy(db)

    @contextmanager
    def connection(self, *, write=False):
        # A restore and its safety copy must not interleave with another request.
        with self._lock:
            with closing(sqlite3.connect(self.path)) as db, db:
                db.execute("PRAGMA foreign_keys=ON")
                yield db
                changed = write and db.total_changes > 0
            if changed:
                self.daily_backup()

    def read(self):
        with self.connection() as db:
            db.execute("BEGIN")
            movies = [dict(json.loads(record), createdAt=created, updatedAt=updated, viewings=[], collectionIds=[])
                      for record, created, updated in db.execute(
                          "SELECT record, created, updated FROM movies ORDER BY updated DESC, id")]
            by_id = {movie["id"]: movie for movie in movies}
            for key, record in db.execute("SELECT movie_id, record FROM viewings ORDER BY id"):
                by_id[key]["viewings"].append(json.loads(record))
            for collection, key in db.execute("SELECT * FROM collection_movies ORDER BY collection_id"):
                by_id[key]["collectionIds"].append(collection)
            collections = [{"id": key, "name": name} for key, name in
                           db.execute("SELECT id, name FROM collections ORDER BY name COLLATE NOCASE, id")]
            prefs = db.execute("SELECT value FROM preferences WHERE id=1").fetchone()
            return {"version": 2, "movies": movies, "collections": collections,
                    "settings": json.loads(prefs[0]) if prefs else DEFAULT_SETTINGS}

    def collection(self, body, delete=False):
        key = related_id(body["id"]) if "id" in body else str(uuid4())
        with self.connection(write=True) as db:
            db.execute("BEGIN IMMEDIATE")
            if "id" in body and not db.execute("SELECT 1 FROM collections WHERE id=?", (key,)).fetchone():
                raise Conflict
            if delete:
                db.execute("DELETE FROM collections WHERE id=?", (key,))
                return {"id": key}
            name = collection_name(body.get("name"))
            check(not any(n.casefold() == name.casefold() for n, in
                          db.execute("SELECT name FROM collections WHERE id<>?", (key,))),
                  "This collection name is already in use.")
            db.execute("INSERT INTO collections VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name",
                       (key, name))
            return {"id": key, "name": name}

    def customize(self, values):
        prefs = settings(values)
        with self.connection(write=True) as db:
            db.execute("INSERT OR REPLACE INTO preferences VALUES (1, ?)", (json.dumps(prefs),))
        return prefs

    def save(self, source):
        movie, entries, groups = unpack_movie(source)
        key = movie["id"]
        expected = source.get("updatedAt")
        check(expected is None or type(expected) is int)
        with self.connection(write=True) as db:
            db.execute("BEGIN IMMEDIATE")
            old = db.execute("SELECT created, updated FROM movies WHERE id=?", (key,)).fetchone()
            if (old[1] if old else None) != expected:
                raise Conflict
            now = max(timestamp(), (expected or 0) + 1)
            created = old[0] if old else now
            if old and ("viewings" not in source or "collectionIds" not in source):
                raise Conflict
            db.execute("INSERT INTO movies VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET "
                       "record=excluded.record, updated=excluded.updated",
                       (key, json.dumps(movie), created, now))
            db.execute("DELETE FROM viewings WHERE movie_id=?", (key,))
            db.execute("DELETE FROM collection_movies WHERE movie_id=?", (key,))
            add_relations(db, key, entries, groups)
        return dict(movie, createdAt=created, updatedAt=now, collectionIds=groups,
                    viewings=sorted(entries, key=lambda v: v["id"]))

    def remove(self, key, expected):
        check(type(expected) is int)
        with self.connection(write=True) as db:
            changed = db.execute("DELETE FROM movies WHERE id=? AND updated=?", (key, expected))
            if not changed.rowcount:
                raise Conflict

    def merge(self, payload, *, replace_base=None):
        check(payload.get("version", 1) in (1, 2), "Unsupported backup version.")
        source = payload.get("stores", payload)
        check(isinstance(source, dict) and isinstance(source.get("movies"), list),
              "Choose a My Cinema JSON backup.")
        collections = source.get("collections", [])
        check(isinstance(collections, list))
        imported = related = 0
        with self.connection(write=True) as db:
            db.execute("BEGIN IMMEDIATE")
            if replace_base is not None:
                if self.read() != replace_base:
                    raise Conflict
                check(payload.get("version") == 2 and "collections" in payload and source is payload)
                prefs = settings(payload.get("settings"))
                db.execute("DELETE FROM movies")
                db.execute("DELETE FROM collections")
                db.execute("INSERT OR REPLACE INTO preferences VALUES (1, ?)", (json.dumps(prefs),))
            for group in collections:
                check(isinstance(group, dict))
                db.execute("INSERT OR IGNORE INTO collections VALUES (?, ?)",
                           (related_id(group.get("id")), collection_name(group.get("name"))))
            related = db.total_changes
            for entry in source["movies"]:
                movie, entries, groups = unpack_movie(entry)
                key = movie["id"]
                created = entry.get("createdAt", timestamp())
                updated = entry.get("updatedAt", created)
                for stamp in (created, updated):
                    check(type(stamp) is int and 0 <= stamp < 8640000000000000, "Invalid timestamp.")
                inserted = db.execute("INSERT OR IGNORE INTO movies VALUES (?, ?, ?, ?)",
                                      (key, json.dumps(movie), created, updated)).rowcount
                imported += inserted
                if not inserted and "viewings" not in entry:
                    continue  # Never reinterpret a duplicate old movie as a new viewing.
                before = db.total_changes
                add_relations(db, key, entries, groups)
                extra = db.total_changes - before
                if not inserted and extra:
                    record, last = db.execute("SELECT record, updated FROM movies WHERE id=?", (key,)).fetchone()
                    existing = json.loads(record)
                    if entries:
                        existing["watched"] = True
                    db.execute("UPDATE movies SET record=?, updated=? WHERE id=?",
                               (json.dumps(existing), max(timestamp(), last + 1), key))
                    related += extra
        result = {"imported": imported, "skipped": len(source["movies"]) - imported}
        if related:
            result["related"] = related
        return result

    def _copies(self):
        """Only accept snapshots created for this database, never client paths."""
        if not self.backup_dir.exists():
            return []
        if self.backup_dir.is_symlink():
            raise BackupError("The backup folder must be a local directory.")
        pattern = re.compile(re.escape(self.path.stem) +
                             r"-(\d{19})-(daily|manual|safety|upgrade)-([a-f0-9]{64})\.sqlite3")
        copies = []
        for path in sorted(self.backup_dir.iterdir(), reverse=True):
            match = pattern.fullmatch(path.name)
            if match and not path.is_symlink() and path.is_file():
                stamp, kind, digest = match.groups()
                copies.append((path, {"id": path.stem, "createdAt": int(stamp) // 1_000_000,
                                      "kind": kind}, digest))
        return copies

    @contextmanager
    def _verified(self, path, digest):
        with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            db.execute("PRAGMA trusted_schema=OFF")
            db.execute("BEGIN")
            verify_copy(db)
            if revision(db) != digest:
                raise BackupError("This backup has changed since it was created.")
            yield db

    def _copy_count(self, path, digest):
        # Avoid rereading every movie in every file on each Settings visit.
        # Restore always revalidates the selected snapshot, regardless of this cache.
        try:
            stat = path.stat()
            signature = (stat.st_mtime_ns, stat.st_ctime_ns, stat.st_size)
            cached = self._verified_counts.get(path)
            if cached and cached[0] == signature:
                return cached[1]
            with self._verified(path, digest) as db:
                count = db.execute("SELECT COUNT(*) FROM movies").fetchone()[0]
            self._verified_counts[path] = (signature, count)
            return count
        except (BackupError, *COPY_ERRORS):
            return None

    def backup_status(self):
        with self._lock, self.connection() as db:
            db.execute("BEGIN")
            status = {"revision": revision(db), "count": db.execute("SELECT COUNT(*) FROM movies").fetchone()[0],
                      "items": [], "error": self.backup_error}
            try:
                copies = self._copies()
            except (OSError, BackupError):
                status["error"] = "Cannot read the backup directory."
                return status
            for path, item, digest in copies:
                item["count"] = self._copy_count(path, digest)
                status["items"].append(item)
            return status

    def _snapshot(self, kind):
        # The temporary file is on the same filesystem as the final copy.
        if self.backup_dir.is_symlink():
            raise BackupError("The backup folder must be a local directory.")
        self.backup_dir.mkdir(mode=0o700, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=self.backup_dir, delete=False) as tmp:
            temp = Path(tmp.name)
        try:
            with self.connection() as source, closing(sqlite3.connect(temp)) as target:
                source.backup(target)
                verify_copy(target)
                digest = revision(target)
            name = f"{self.path.stem}-{time.time_ns()}-{kind}-{digest}.sqlite3"
            os.replace(temp, self.backup_dir / name)
            self.backup_error = ""
        finally:
            temp.unlink(missing_ok=True)

    def _create_backup(self, kind):
        try:
            self._snapshot(kind)
        except (BackupError, *COPY_ERRORS) as exc:
            self.backup_error = "Backup failed. Check free disk space and folder permissions."
            raise BackupError(self.backup_error) from exc

    def backup_now(self):
        with self._lock:
            self._create_backup("manual")

    def daily_backup(self):
        """Called on startup and after committed writes. Never fail the original save."""
        with self._lock:
            today = date.today()
            if self._daily_date == today:
                return
            try:
                daily = [(item, digest, path) for path, item, digest in self._copies()
                         if item["kind"] == "daily" and self._copy_count(path, digest) is not None]
                if daily:
                    item, digest, _ = daily[0]
                    if date.fromtimestamp(item["createdAt"] / 1000) == today:
                        self._daily_date = today
                        return
                    with self.connection() as db:
                        if revision(db) == digest:
                            return
                else:
                    with self.connection() as db:
                        if not db.execute("SELECT 1 FROM movies UNION ALL SELECT 1 FROM preferences "
                                          "UNION ALL SELECT 1 FROM collections").fetchone():
                            return
                self._create_backup("daily")
                self._daily_date = today
                # Prune only after publishing a verified replacement.
                for _, _, path in daily[6:]:
                    path.unlink()
                    self._verified_counts.pop(path, None)
            except BackupError as exc:
                self.backup_error = str(exc)
            except (OSError, sqlite3.Error):
                self.backup_error = "Could not maintain daily backups. Check disk space and permissions."

    def restore(self, backup_id, expected):
        """Revalidate the preview, then replace both tables in one SQLite transaction."""
        with self._lock:
            try:
                chosen = next((entry for entry in self._copies() if entry[1]["id"] == backup_id), None)
                if not chosen:
                    raise BackupError("Backup not found. Refresh the list and try again.")
                path, _, digest = chosen
                with self._verified(path, digest) as copy, self.connection() as db:
                    # Reserve writes across processes too. A separate reader can still
                    # snapshot the committed state before the first DELETE.
                    db.execute("BEGIN IMMEDIATE")
                    if revision(db) != expected:
                        raise BackupError("Your library changed. Review the updated counts and try again.")
                    self._create_backup("safety")
                    tables = schema_tables(copy)
                    for table in reversed(TABLES):
                        db.execute(f"DELETE FROM {table}")
                    for table in tables:
                        rows = copy.execute(f"SELECT * FROM {table}")
                        params = ",".join("?" for _ in rows.description)
                        db.executemany(f"INSERT INTO {table} VALUES ({params})", rows)
                    restored = revision(db) if tables == TABLES else revision(db, tables)
                    if restored != digest:
                        raise BackupError("Restore verification failed. No changes were applied.")
                    if tables == OLD_TABLES:
                        migrate_reviews(db)
                    verify_copy(db)
            except COPY_ERRORS as exc:
                raise BackupError("Could not restore this backup. Your library was not replaced.") from exc
