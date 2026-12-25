"""Только для чтения: прямой HTTP-доступ к Git из комплекта, без внешнего узла."""

import argparse, html, re, subprocess, tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs, quote

ROOT = Path(__file__).resolve().parent
NAME = "studio" if "01" == "01" else "library"
BASE = "/" + NAME + ".git"
PORT = 8210 + 4
safe = html.escape


def repo(*args, folder):
    return subprocess.check_output(
        ["git", *args], cwd=folder, encoding="utf-8", errors="replace"
    )


class Browser(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, data, mime="text/html; charset=utf-8"):
        if isinstance(data, str):
            data = data.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        uri = urlsplit(self.path)
        folder = self.server.folder
        if self.headers.get("Host") not in (
            f"127.0.0.1:{self.server.server_port}",
            f"localhost:{self.server.server_port}",
        ):
            return self.send_error(403)
        if uri.path in ("/", BASE, BASE + "/"):
            params = parse_qs(uri.query)
            rev = params.get("revision", ["HEAD"])[0]
            path = params.get("file", [""])[0]
            if rev not in self.server.commits + ["HEAD"]:
                return self.send_error(404)
            paths = repo(
                "ls-tree", "-r", "--name-only", rev, folder=folder
            ).splitlines()
            heading = f'<a href="{BASE}">{NAME}.git</a>'
            if path:
                if path not in paths:
                    return self.send_error(404)
                code = repo("show", rev + ":" + path, folder=folder)
                body = f'<p><a href="{BASE}?revision={rev}">К списку файлов</a></p><h2>{safe(path)}</h2><pre>{safe(code)}</pre>'
            else:
                links = "".join(
                    f'<li><a href="{BASE}?revision={rev}&amp;file={quote(p)}">{safe(p)}</a></li>'
                    for p in paths
                )
                rows = "".join(
                    f'<tr><td><a href="{BASE}?revision={h}">{h[:10]}</a></td><td>{safe(date)}</td><td>{safe(subject)}</td></tr>'
                    for h, date, subject in self.server.log
                )
                body = f"<p>Локальный Git. Доступ только для чтения.</p><pre>git clone http://127.0.0.1:{self.server.server_port}{BASE}</pre><h2>История</h2><table><tr><th>Коммит</th><th>Дата</th><th>Изменение</th></tr>{rows}</table><h2>Дерево: {safe(rev[:10])}</h2><ul>{links}</ul>"
            return self.reply(
                f'<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{NAME}.git</title><link rel="icon" href="data:,"><style>body{{margin:2em auto;max-width:70rem;padding:0 1rem;font:1rem/1.6 sans-serif;color:#17302b}}a{{color:#09594a}}pre{{overflow:auto;padding:1rem;background:#f3f5f3}}table{{border-collapse:collapse;display:block;overflow:auto}}td,th{{border-bottom:1px solid #abb8b8;text-align:left;padding:.6em}}td:first-child,td:nth-child(2){{white-space:nowrap}}ul{{overflow-wrap:anywhere;columns:18rem}}</style><h1>{heading}</h1>{body}</html>'
            )
        if not uri.path.startswith(BASE + "/"):
            return self.send_error(404)
        name = uri.path[len(BASE) + 1 :]
        if not re.fullmatch(
            r"HEAD|info/refs|objects/(?:info/packs|[a-f0-9]{2}/[a-f0-9]{38}|pack/pack-[a-f0-9]{40}\.(?:idx|pack))",
            name,
        ):
            return self.send_error(404)
        file = folder / name
        if not file.is_file():
            return self.send_error(404)
        return self.reply(
            file.read_bytes(),
            "text/plain"
            if name in ("HEAD", "info/refs")
            else "application/octet-stream",
        )


def serve(port):
    bundle = ROOT / "history" / "source.bundle"
    if not bundle.is_file():
        raise SystemExit(
            "Запустите из распакованного архива с history/source.bundle. Для обычного клона используйте git log."
        )
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / "repository"
        subprocess.run(["git", "clone", "-q", "--bare", bundle, folder], check=True)
        repo("update-server-info", folder=folder)
        with ThreadingHTTPServer(("127.0.0.1", port), Browser) as srv:
            srv.folder = folder
            srv.log = [
                line.split("\t", 2)
                for line in repo(
                    "log", "--format=%H%x09%as%x09%s", folder=folder
                ).splitlines()
            ]
            srv.commits = [row[0] for row in srv.log]
            print(f"Git: http://127.0.0.1:{port}{BASE}", flush=True)
            try:
                srv.serve_forever()
            except KeyboardInterrupt:
                pass


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=PORT)
    serve(p.parse_args().port)
