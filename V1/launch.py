from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
import argparse, shutil

HERE = Path(__file__).resolve().parent
PORT = 8210


def build(app, base):
    folder = HERE / "build" / app
    folder.mkdir(parents=True, exist_ok=True)
    for file in [
        HERE / app / "index.html",
        HERE / app / "app.js",
        HERE / "shared" / "screen.css",
        HERE / "shared" / "ui.js",
        HERE / "shared" / "domain.js",
    ]:
        shutil.copyfile(file, folder / file.name)
    (folder / "address.js").write_text(
        f'const API="http://127.0.0.1:{base}";\n', encoding="utf-8"
    )
    return folder


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("client", choices=list("ABC"))
    p.add_argument("--base", type=int, default=PORT)
    p.add_argument("--build", action="store_true")
    args = p.parse_args()
    path = build(args.client, args.base)
    if not args.build:
        port = args.base + 1 + "ABC".index(args.client)
        with ThreadingHTTPServer(
            ("127.0.0.1", port), partial(Static, directory=str(path))
        ) as server:
            print(f"{args.client}: http://127.0.0.1:{port}", flush=True)
            server.serve_forever()
