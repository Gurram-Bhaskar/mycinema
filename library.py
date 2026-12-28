"""Private, single-user movie library. No browser storage is required."""
from contextlib import closing, contextmanager
import json
import re
import sqlite3
import time

DEFAULT_SETTINGS = {"theme": "dark", "accent": "violet", "compact": False}
ID_PATTERN = re.compile(r"(?:[1-9]\d{0,11}|tt\d{6,12}|manual-[a-f0-9-]{36})", re.ASCII)
POSTER_PATTERN = re.compile(
    r"https://(?:image\.tmdb\.org/t/p/(?:w\d+|original)/+[\w-]+\.(?:jpg|png|webp)"
    r"|images\.metahub\.space/poster/small/tt\d+/img)"
)


class Conflict(Exception):
    """A newer version already exists, or another window removed this entry."""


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
    check(any(movie[name] for name in (*flags, "journal", "rating", "feeling", "tags")),
          "Pick a list or add a journal entry.")
    return movie


def timestamp():
    return time.time_ns() // 1_000_000


class Library:
    def __init__(self, path):
        self.path = path
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with self.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS movies (
                    id TEXT PRIMARY KEY,
                    record TEXT NOT NULL,
                    created INTEGER NOT NULL,
                    updated INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS preferences (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    value TEXT NOT NULL
                );
            """)

    @contextmanager
    def connection(self):
        # Request threads don't share cursors. Commit before reporting success.
        with closing(sqlite3.connect(self.path)) as db, db:
            yield db

    def read(self):
        with self.connection() as db:
            movies = [dict(json.loads(record), createdAt=created, updatedAt=updated)
                      for record, created, updated in db.execute(
                          "SELECT record, created, updated FROM movies ORDER BY updated DESC")]
            prefs = db.execute("SELECT value FROM preferences WHERE id=1").fetchone()
            return {"movies": movies, "settings": json.loads(prefs[0]) if prefs else DEFAULT_SETTINGS}

    def customize(self, values):
        prefs = settings(values)
        with self.connection() as db:
            db.execute("INSERT OR REPLACE INTO preferences VALUES (1, ?)", (json.dumps(prefs),))
        return prefs

    def save(self, source):
        movie = clean_movie(source)
        key = movie["id"]
        expected = source.get("updatedAt")
        check(expected is None or type(expected) is int)
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            old = db.execute("SELECT created, updated FROM movies WHERE id=?", (key,)).fetchone()
            if (old[1] if old else None) != expected:
                raise Conflict
            now = max(timestamp(), (expected or 0) + 1)
            created = old[0] if old else now
            db.execute("INSERT OR REPLACE INTO movies VALUES (?, ?, ?, ?)",
                       (key, json.dumps(movie), created, now))
        return dict(movie, createdAt=created, updatedAt=now)

    def remove(self, key, expected):
        check(type(expected) is int)
        with self.connection() as db:
            changed = db.execute("DELETE FROM movies WHERE id=? AND updated=?", (key, expected))
            if not changed.rowcount:
                raise Conflict

    def merge(self, payload):
        source = payload.get("stores", payload)
        check(isinstance(source, dict) and isinstance(source.get("movies"), list),
              "Choose a My Cinema JSON backup.")
        rows = []
        for entry in source["movies"]:
            movie = clean_movie(entry)
            created = entry.get("createdAt", timestamp())
            updated = entry.get("updatedAt", created)
            for date in (created, updated):
                check(type(date) is int and 0 <= date < 8640000000000000, "Invalid timestamp.")
            rows.append((movie["id"], json.dumps(movie), created, updated))
        with self.connection() as db:
            db.executemany("INSERT OR IGNORE INTO movies VALUES (?, ?, ?, ?)", rows)
            return {"imported": db.total_changes, "skipped": len(rows) - db.total_changes}
