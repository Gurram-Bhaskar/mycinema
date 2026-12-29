"""Run My Cinema locally with Python 3.10+ and SQLite."""
import argparse
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import re
import sqlite3
import time
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, urlencode, urlsplit
from urllib.request import Request, urlopen

from library import BackupError, Conflict, ID_PATTERN, Library, check

ROOT = Path(__file__).resolve().parent
DATABASE = ROOT / "data" / "cinema.sqlite3"
STATIC = {"index.html", "app.js", "icons.js", "db.js", "style.css", "manifest.json",
          "catalog.json", "recommendations.mjs", "year.mjs", "sw.js",
          "sync.mjs", "sync-core.mjs", "browser-library.mjs"}
GENRES = {28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime",
          99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History",
          27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance",
          878: "Sci-Fi", 53: "Thriller", 10752: "War", 37: "Western"}
LANGUAGES = {"en": "English", "te": "Telugu", "hi": "Hindi", "ta": "Tamil",
             "kn": "Kannada", "ml": "Malayalam", "ko": "Korean", "ja": "Japanese",
             "fr": "French", "es": "Spanish", "bn": "Bengali", "mr": "Marathi",
             "pa": "Punjabi", "gu": "Gujarati", "de": "German", "it": "Italian"}


def tmdb_key():
    if os.getenv("TMDB_API_KEY"):
        return os.environ["TMDB_API_KEY"]
    # Support the original local config, without executing JS or serving credentials.
    config = ROOT / "config.js"
    if config.exists():
        match = re.search(r"""TMDB_API_KEY\s*=\s*["']\s*([\w.-]+)\s*["']""", config.read_text())
        if match and (match[1].startswith("eyJ") or re.fullmatch("[0-9a-fA-F]{32}", match[1])):
            return match[1]
    return ""


def fetch_json(url):
    # Retry a short-lived connection reset once, but never retry rejected credentials.
    for attempt in range(2):
        try:
            with urlopen(url, timeout=5) as response:
                return json.load(response)
        except HTTPError:
            raise
        except (URLError, ConnectionError):
            if attempt:
                raise


@lru_cache(maxsize=96)
def lookup(key, query, genre, language, indian, recent, time_bucket):
    """Only title searches and discovery filters go to external catalogs."""
    if not key:
        if not query:
            return []
        data = fetch_json("https://v3-cinemeta.strem.io/catalog/movie/top/search="
                          + quote(query, safe="") + ".json")
        movies = []
        for item in data["metas"][:30]:
            imdb = item["id"]
            if item.get("type") != "movie" or not re.fullmatch(r"tt\d{6,12}", imdb):
                continue
            year = str(item.get("releaseInfo", ""))[:4]
            movies.append({"id": imdb, "title": item["name"], "date": year if year.isdigit() else "",
                           "posterUrl": f"https://images.metahub.space/poster/small/{imdb}/img"})
        return movies

    params = {"include_adult": "false", "region": "IN", "language": "en-US"}
    headers = {}
    if key.startswith("eyJ"):
        headers["Authorization"] = "Bearer " + key
    else:
        params["api_key"] = key
    if query:
        route = "search"
        params["query"] = query
    else:
        route = "discover"
        if genre:
            params["with_genres"] = next(str(i) for i, g in GENRES.items() if g == genre)
        if language:
            params["with_original_language"] = next(k for k, v in LANGUAGES.items() if v == language)
        if indian:
            params["with_origin_country"] = "IN"
        if recent:
            params["primary_release_date.gte"] = time.strftime("%Y-%m-%d", time.gmtime(time.time() - 60*86400))
            params["primary_release_date.lte"] = time.strftime("%Y-%m-%d", time.gmtime())
    endpoint = f"https://api.themoviedb.org/3/{route}/movie?" + urlencode(params)
    data = fetch_json(Request(endpoint, headers=headers))
    return [{
        "id": str(m["id"]), "title": m["title"], "date": m.get("release_date") or "",
        "posterUrl": "https://image.tmdb.org/t/p/w342" + m["poster_path"] if m.get("poster_path") else "",
        "language": LANGUAGES.get(m.get("original_language"), m.get("original_language", "")),
        "overview": m.get("overview") or "", "score": round(m.get("vote_average") or 0, 1),
        "genres": [GENRES[i] for i in m.get("genre_ids", []) if i in GENRES],
    } for m in data["results"] if not m.get("adult")]


class Handler(BaseHTTPRequestHandler):
    # Avoid recording private search terms or movie IDs in the access log.
    def log_request(self, code="-", size="-"):
        pass

    def send(self, status, body, mime="application/json; charset=utf-8", cache="no-store"):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; connect-src 'self' https:; img-src 'self' https://image.tmdb.org https://images.metahub.space; "
                         "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def handle_request(self):
        host = self.headers.get("Host")
        port = self.server.server_port
        # Opening the home page from another site is fine; accessing the API isn't.
        external = (self.headers.get("Origin") not in (None, f"http://{host}") or
                    self.headers.get("Sec-Fetch-Site") == "cross-site")
        if (host not in (f"localhost:{port}", f"127.0.0.1:{port}") or
                (external and not (self.command == "GET" and self.path in ("/", "/index.html")))):
            return self.send(403, {"error": "Only local access is allowed."})

        try:
            url = urlsplit(self.path)
            if self.command in ("GET", "HEAD"):
                if url.path == "/api/library":
                    return self.send(200, {**self.server.library.read(), "tmdb": bool(self.server.key)})
                if url.path == "/api/backups":
                    return self.send(200, self.server.library.backup_status())
                if url.path == "/api/search":
                    return self.search(parse_qs(url.query))
                return self.static(url.path)
            check(self.headers.get_content_type() == "application/json", "Expected JSON.")
            size = int(self.headers.get("Content-Length", 0))
            check(0 < size <= 32 * 1024 * 1024, "Request must be between 1 byte and 32 MB.")
            payload = json.loads(self.rfile.read(size))
            check(isinstance(payload, dict), "Expected a JSON object.")
            return self.write(url.path, payload)
        except BackupError as error:
            self.send(409, {"error": str(error)})
        except Conflict:
            self.send(409, {"error": "This movie changed in another window. Reopen it to edit the latest version."})
        except (ValueError, OverflowError, RecursionError) as error:
            self.send(400, {"error": str(error)})
        except sqlite3.Error:
            self.send(503, {"error": "Could not access SQLite. Check available disk space and try again."})
        except (BrokenPipeError, ConnectionResetError):
            pass

    def write(self, path, body):
        db = self.server.library
        if path == "/api/sync-apply" and self.command == "POST":
            check(isinstance(body.get("base"), dict) and isinstance(body.get("library"), dict))
            return self.send(200, db.merge(body["library"], replace_base=body["base"]))
        if path == "/api/collections" and self.command == "POST":
            check("id" not in body)
            return self.send(201, db.collection(body))
        if path == "/api/collections" and self.command in ("PUT", "DELETE"):
            check("id" in body)
            return self.send(200, db.collection(body, delete=self.command == "DELETE"))
        if path == "/api/backups" and self.command == "POST":
            db.backup_now()
            return self.send(201, {"created": True})
        if path == "/api/backups/restore" and self.command == "POST":
            check(body.get("confirm") is True, "Confirm the restore before continuing.")
            check(isinstance(body.get("id"), str) and isinstance(body.get("revision"), str),
                  "Select a backup and review the current library first.")
            db.restore(body["id"], body["revision"])
            return self.send(200, {"restored": True})
        if path == "/api/import" and self.command == "POST":
            return self.send(200, db.merge(body))
        if path == "/api/settings" and self.command == "PUT":
            return self.send(200, db.customize(body))
        movie_id = path.removeprefix("/api/movies/")
        if path.startswith("/api/movies/") and ID_PATTERN.fullmatch(movie_id):
            if self.command == "PUT":
                check(movie_id == body.get("id"))
                return self.send(200, db.save(body))
            if self.command == "DELETE":
                db.remove(movie_id, body.get("updatedAt"))
                return self.send(200, {"deleted": True})
        self.send(404, {"error": "Unknown endpoint."})

    def static(self, path):
        name = path.lstrip("/") or "index.html"
        if name in STATIC or re.fullmatch(r"(?:assets|icons)/(?:posters/|scenes/)?[\w-]+\.(?:svg|jpg|woff2|txt)", name):
            file = ROOT / name
            if file.is_file():
                mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
                cache = "public, max-age=86400" if name.startswith("assets/") else "no-cache"
                content = file.read_bytes()
                if name == "index.html":
                    content = content.replace(b"<head>", b'<head><meta name="local-sqlite" content="true">')
                return self.send(200, content, mime, cache)
        self.send(404, {"error": "File not found."})

    def search(self, params):
        query = params.get("q", [""])[0].strip()
        genre = params.get("genre", [""])[0]
        language = params.get("language", [""])[0]
        check(len(query) <= 160 and (not genre or genre in GENRES.values())
              and (not language or language in LANGUAGES.values()), "Invalid search.")
        try:
            movies = lookup(self.server.key, query, genre, language, "indian" in params,
                            "recent" in params, int(time.time()) // 300)
        except (OSError, ValueError, KeyError, TypeError):
            return self.send(502, {"error": "Online search is unavailable."})
        self.send(200, {"results": movies})

    do_GET = do_HEAD = do_PUT = do_POST = do_DELETE = handle_request


def make_server(port, path=DATABASE):
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.library = Library(path)
    server.library.daily_backup()
    server.key = tmdb_key()
    return server


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="My Cinema local server")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    os.umask(0o077)
    with make_server(args.port) as app:
        print(f"My Cinema: http://127.0.0.1:{app.server_port}  •  Library: {DATABASE}", flush=True)
        try:
            app.serve_forever()
        except KeyboardInterrupt:
            pass
