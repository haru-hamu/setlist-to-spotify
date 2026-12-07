"""このフォルダを http://127.0.0.1:8888/ で開く（Spotifyに登録したリダイレクト先が /callback なので）。

  python serve.py
ブラウザで http://127.0.0.1:8888/ を開く。止めるときは Ctrl+C。
"""
import http.server
import os
import socketserver

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 8888
SERVE = {"index.html", "app.js", "setlist.js", "demo.js", "config.local.json"}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=HERE, **k)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path in ("/", "/callback"):
            self.path = "/index.html"
        elif path.lstrip("/") not in SERVE:
            self.send_error(404)
            return
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", PORT), Handler) as s:
        print(f"http://127.0.0.1:{PORT}/ で開いています（Ctrl+Cで止める）", flush=True)
        s.serve_forever()
