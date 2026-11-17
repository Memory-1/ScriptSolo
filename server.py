#!/usr/bin/env python3
"""
Local web server launcher for ScriptSolo.
Serves static ES modules with strict MIME types and opens the app in your browser.
"""
import argparse
import functools
import http.server
import mimetypes
import os
import socket
import socketserver
import threading
import webbrowser


class ScriptSoloHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
    }

    def end_headers(self):
        # Prevent stale caching during local development/editing
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


def find_available_port(host: str, preferred: int) -> int:
    for port in range(preferred, preferred + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex((host, port)) != 0:
                return port
    return 0


def main():
    parser = argparse.ArgumentParser(description="Run ScriptSolo local web server")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address")
    parser.add_argument("--port", type=int, default=4173, help="Preferred port")
    parser.add_argument("--no-open", action="store_true", help="Do not open browser automatically")
    args = parser.parse_args()

    mimetypes.init()
    root_dir = os.path.dirname(os.path.abspath(__file__))
    port = find_available_port(args.host, args.port)
    handler = functools.partial(ScriptSoloHandler, directory=root_dir)

    with ReusableTCPServer((args.host, port), handler) as httpd:
        actual_port = httpd.server_address[1]
        url = f"http://{args.host}:{actual_port}/"
        print(f"ScriptSolo running at {url}")
        print("Press Ctrl+C to stop.")
        if not args.no_open:
            threading.Timer(0.4, lambda: webbrowser.open(url)).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down ScriptSolo server.")


if __name__ == "__main__":
    main()
