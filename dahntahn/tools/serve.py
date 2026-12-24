"""Dev server for Just Drive: Bridge City with caching disabled, so edits show up on reload.

Usage: python3 tools/serve.py [port]   (default 5177)
"""
import functools
import http.server
import os
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5177
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    handler = functools.partial(NoCacheHandler, directory=root)
    print(f"Just Drive: Bridge City on http://localhost:{port}")
    http.server.ThreadingHTTPServer(("", port), handler).serve_forever()
