"""Serve the locally built card-creator page.

The page is a small Vite/React app under ``web/``. It exports ``.apkg`` files
entirely in the browser, so this command only needs Python's stdlib HTTP
server; Node is required only to build the static assets once.

A tiny same-origin proxy in front of Tatoeba keeps the browser free of CORS
problems: ``/api/tatoeba/search`` and ``/api/tatoeba/audio/<id>`` forward to
the public Tatoeba endpoints with stdlib ``urllib``.
"""

import http.server
import json
import os
import socketserver
import threading
import urllib.parse
import urllib.request
import webbrowser

DEFAULT_PORT = 8766
TATOEBA_SEARCH_URL = "https://tatoeba.org/en/api_v0/search"
TATOEBA_AUDIO_URL = "https://tatoeba.org/en/audio/download/{audio_id}"
DEEPL_FREE_URL = "https://api-free.deepl.com/v2/translate"
DEEPL_PRO_URL = "https://api.deepl.com/v2/translate"
DEEPL_TARGET_LANG = "EN-US"
USER_AGENT = "anki-doctor/0.1 (personal study card creator)"
MAX_QUERY_LENGTH = 120
MAX_TRANSLATE_LENGTH = 5000


def dist_dir():
    """Absolute path to the built web assets (``web/dist``)."""
    package_dir = os.path.dirname(os.path.abspath(__file__))
    return os.path.normpath(os.path.join(package_dir, os.pardir, "web", "dist"))


def tatoeba_search_url(query, has_audio=False):
    """Public Tatoeba search URL for a Japanese word/phrase."""
    params = {
        "from": "jpn",
        "query": query,
        "orphans": "no",
        "unapproved": "no",
        "sort": "relevance",
    }
    if has_audio:
        params["has_audio"] = "yes"
    return f"{TATOEBA_SEARCH_URL}?{urllib.parse.urlencode(params)}"


def audio_id_from_path(path):
    """Return the numeric audio id from ``/api/tatoeba/audio/<id>``, or None."""
    prefix = "/api/tatoeba/audio/"
    if not path.startswith(prefix):
        return None
    audio_id = path[len(prefix) :].strip("/")
    return audio_id if audio_id.isdigit() else None


def deepl_endpoint(key):
    """Free DeepL keys end with ``:fx``; pro keys use the other endpoint."""
    return DEEPL_FREE_URL if key.endswith(":fx") else DEEPL_PRO_URL


def deepl_translate(text, key):
    """Translate Japanese text to English with DeepL. Returns '' on no result."""
    payload = urllib.parse.urlencode(
        {
            "text": text,
            "source_lang": "JA",
            "target_lang": DEEPL_TARGET_LANG,
        }
    ).encode("utf-8")
    request = urllib.request.Request(
        deepl_endpoint(key),
        data=payload,
        headers={
            "Authorization": f"DeepL-Auth-Key {key}",
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": USER_AGENT,
        },
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        data = json.load(response)
    translations = data.get("translations") or []
    if not translations or not isinstance(translations[0], dict):
        return ""
    return str(translations[0].get("text") or "").strip()


def _fetch(url, accept):
    request = urllib.request.Request(
        url, headers={"User-Agent": USER_AGENT, "Accept": accept}
    )
    return urllib.request.urlopen(request, timeout=20)


def _fetch_json(url):
    with _fetch(url, "application/json") as response:
        return json.load(response)


class _ThreadingTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def _handler_for(root):
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=root, **kwargs)

        def do_GET(self):
            parsed = urllib.parse.urlsplit(self.path)
            if parsed.path == "/api/tatoeba/search":
                self._serve_tatoeba_search(parsed.query)
            elif parsed.path.startswith("/api/tatoeba/audio/"):
                self._serve_tatoeba_audio(parsed.path)
            else:
                super().do_GET()

        def do_POST(self):
            parsed = urllib.parse.urlsplit(self.path)
            if parsed.path == "/api/translate":
                self._serve_translate()
            else:
                self.send_error(404)

        def _send_json(self, status, payload):
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _send_bytes(self, body, content_type, cache_control="no-store"):
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", cache_control)
            self.end_headers()
            self.wfile.write(body)

        def _serve_tatoeba_search(self, query):
            params = urllib.parse.parse_qs(query)
            term = (params.get("query") or [""])[0].strip()
            if not term:
                self._send_json(400, {"error": "missing query"})
                return
            if len(term) > MAX_QUERY_LENGTH:
                self._send_json(400, {"error": "query too long"})
                return

            has_audio = (params.get("has_audio") or [""])[0].lower() in (
                "1",
                "yes",
                "true",
            )
            try:
                body = json.dumps(
                    _fetch_json(tatoeba_search_url(term, has_audio=has_audio))
                ).encode("utf-8")
            except Exception as exc:  # noqa: BLE001
                self._send_json(
                    502, {"error": f"Tatoeba search failed ({type(exc).__name__})"}
                )
                return

            self._send_bytes(body, "application/json; charset=utf-8")

        def _serve_translate(self):
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = 0
            if length <= 0 or length > 20000:
                self._send_json(400, {"error": "invalid body"})
                return
            try:
                payload = json.loads(self.rfile.read(length))
                text = str(payload.get("text") or "").strip()
            except Exception:  # noqa: BLE001
                self._send_json(400, {"error": "invalid json"})
                return
            if not text:
                self._send_json(400, {"error": "missing text"})
                return
            if len(text) > MAX_TRANSLATE_LENGTH:
                self._send_json(400, {"error": "text too long"})
                return

            key = os.environ.get("DEEPL_API_KEY", "").strip()
            if not key:
                self._send_json(
                    503,
                    {"error": "DeepL is not configured (set DEEPL_API_KEY)"},
                )
                return

            try:
                translation = deepl_translate(text, key)
            except Exception as exc:  # noqa: BLE001
                self._send_json(
                    502, {"error": f"DeepL request failed ({type(exc).__name__})"}
                )
                return
            if not translation:
                self._send_json(502, {"error": "DeepL returned no translation"})
                return
            self._send_json(200, {"translation": translation, "provider": "deepl"})

        def _serve_tatoeba_audio(self, path):
            audio_id = audio_id_from_path(path)
            if not audio_id:
                self._send_json(400, {"error": "invalid audio id"})
                return

            try:
                with _fetch(
                    TATOEBA_AUDIO_URL.format(audio_id=audio_id), "audio/*"
                ) as response:
                    body = response.read()
                    content_type = response.headers.get("Content-Type", "audio/mpeg")
            except Exception as exc:  # noqa: BLE001
                self._send_json(
                    502, {"error": f"Tatoeba audio failed ({type(exc).__name__})"}
                )
                return

            self._send_bytes(
                body,
                content_type or "audio/mpeg",
                cache_control="public, max-age=86400",
            )

        def log_message(self, *args):
            # Keep the terminal quiet for media/search requests; still useful
            # while debugging, so only silence the API noise.
            if self.path.startswith("/api/"):
                return
            super().log_message(*args)

    return Handler


def _make_server(port, root):
    return _ThreadingTCPServer(("127.0.0.1", port), _handler_for(root))


def serve(port=DEFAULT_PORT, open_browser=True):
    """Serve ``web/dist`` on localhost until interrupted."""
    root = dist_dir()
    index = os.path.join(root, "index.html")
    if not os.path.isfile(index):
        raise SystemExit(
            "The card-creator page has not been built yet.\n"
            "Run once:\n"
            "  cd web && npm install && npm run build\n"
            "then retry: python3 -m ankidoctor web"
        )

    with _make_server(port, root) as httpd:
        url = f"http://127.0.0.1:{port}/"
        print(f"Serving the anki-doctor card creator at {url}")
        print("Press Ctrl+C to stop.")
        if open_browser:
            threading.Timer(0.4, webbrowser.open, args=[url]).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print()
