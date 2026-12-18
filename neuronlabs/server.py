"""Loopback HTTP transport shared by recorded and live experiments."""

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import PACKAGE, PAIRS
from .validation import validate

FILES = {
    "/icon.svg": ("icon.svg", "image/svg+xml"),
    "/": ("index.html", "text/html"),
    "/styles.css": ("styles.css", "text/css"),
    "/api.js": ("api.js", "text/javascript"),
    "/session.js": ("session.js", "text/javascript"),
    "/app.js": ("app.js", "text/javascript"),
    "/map.json": ("map.json", "application/json"),
}


class Handler(BaseHTTPRequestHandler):
    def reply(self, obj, code=200, mime="application/json"):
        raw = (
            obj if isinstance(obj, bytes) else json.dumps(obj, allow_nan=False).encode()
        )
        self.send_response(code)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        )
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.headers.get("Host") != self.server.host:
            return self.send_error(403)
        if self.path in FILES:
            name, mime = FILES[self.path]
            return self.reply((PACKAGE / "web" / name).read_bytes(), mime=mime)
        if self.path == "/health":
            return self.reply(
                dict(
                    app="NeuronLabs",
                    pairs=PAIRS,
                    mode=self.server.mode,
                    device="cpu" if self.server.mode == "live" else None,
                    neurons=self.server.backend.neurons,
                    **self.server.backend.progress,
                )
            )
        self.send_error(404)

    def do_POST(self):
        if (
            self.headers.get("Host") != self.server.host
            or self.headers.get("Origin") != "http://" + self.server.host
            or self.headers.get_content_type() != "application/json"
        ):
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size < 16000:
                raise ValueError("Invalid request size")
            data = json.loads(self.rfile.read(size))
            validate(self.path, data)
            self.reply(self.server.backend.request(self.path, data))
        except (TypeError, IndexError, KeyError, ValueError, AttributeError) as e:
            self.reply({"error": str(e)}, 400)
        except (ConnectionResetError, BrokenPipeError):
            pass
        except Exception as e:
            print(type(e).__name__, str(e), flush=True)
            self.reply(
                {"error": "Local model or catalog unavailable. Check the terminal."},
                500,
            )


def create_server(port=8787, live=False):
    if live:
        from .download import check_assets

        check_assets()
        from . import live as backend
    else:
        from . import demo as backend
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.backend = backend
    server.mode = "live" if live else "demo"
    server.host = "%s:%d" % server.server_address
    return server
