from urllib.parse import urlsplit, parse_qsl
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import traceback, argparse, sqlite3, json, re, contextlib
from base import bootstrap, conn, require, Refusal, js
import domain
from domain import PORT, REV, App


def process(db, role, user, q, test, preview):
    cid = q.get("commandId")
    require(
        isinstance(cid, str) and re.fullmatch(r"[a-zA-Z0-9_.:-]{1,96}", cid),
        "Проверьте код команды",
        422,
        "commandId",
    )
    require(isinstance(q.get("action"), str), "Нет действия", 422, "action")
    db.execute("BEGIN IMMEDIATE")
    s = App(db, role, user, cid, test)
    if preview:
        require(role in ("B", "S", "C"), "Недоступный предварительный расчёт", 403)
    enc = js(q)
    last = s.one("SELECT * FROM receipt WHERE commandId=?", cid)
    if last:
        require(
            s.actor == last["actor"] and enc == last["request"],
            "Код команды уже использован для других данных",
            409,
            "commandId",
        )
        db.rollback()
        return json.loads(last["response"])
    serial = s.serial()
    res = s.cmd(q)
    data = {"commandId": cid, "rule": REV, **res}
    if preview:
        db.rollback()
        return dict(data, preview=True, serial=serial)
    s.run("INSERT INTO receipt VALUES(?,?,?,?)", cid, s.actor, enc, js(data))
    db.commit()
    return data


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_payload(self, status, result):
        csv = isinstance(result, str)
        raw = result.encode("utf-8-sig") if csv else js(result).encode()
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if csv:
            self.send_header("Content-Disposition", 'attachment; filename="report.csv"')
        self.send_header(
            "Content-Type",
            ("text/csv" if csv else "application/json") + "; charset=utf-8",
        )
        self.send_header("Content-Length", str(len(raw)))
        if self.headers.get("Origin") in self.server.allowed:
            self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
            self.send_header(
                "Access-Control-Allow-Headers", "Content-Type, X-Profile, X-User"
            )
            self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
            self.send_header("Vary", "Origin")
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        self.send_payload(200, {})

    def do_GET(self):
        self.serve(False)

    def do_POST(self):
        self.serve(True)

    def serve(self, mutate):
        uri = urlsplit(self.path)
        role = self.headers.get("X-Profile", "")
        user = self.headers.get("X-User", "")
        p = dict(parse_qsl(uri.query))
        q = {}
        try:
            require(
                self.headers.get("Host") in self.server.hosts, "Неверный адрес", 403
            )
            require(
                not self.headers.get("Origin")
                or self.headers["Origin"] in self.server.allowed,
                "Чужой источник запроса",
                403,
            )
            with contextlib.closing(conn(self.server.path)) as db:
                if mutate:
                    require(
                        uri.path in ("/preview", "/command"), "Нет такого пути", 404
                    )
                    require(
                        self.headers.get_content_type() == "application/json",
                        "Требуется JSON",
                        415,
                    )
                    n = int(self.headers.get("Content-Length", "0"))
                    require(0 < n <= 1048576, "Ожидается JSON до 1 МБ", 413)
                    q = json.loads(self.rfile.read(n))
                    require(isinstance(q, dict), "Нужен объект", 422)
                    result = process(
                        db, role, user, q, self.server.testing, uri.path == "/preview"
                    )
                elif uri.path == "/health":
                    result = {"version": REV, "application": PORT}
                else:
                    db.execute("BEGIN")
                    s = App(db, role, user)
                    if uri.path in ("/state", "/list"):
                        result = s.view(p)
                        if uri.path == "/list":
                            key = p.get("q", "").casefold()
                            rows = [
                                x
                                for x in result["cases"]
                                if key in js(x).casefold()
                                and (not p.get("state") or p["state"] == x["state"])
                            ]
                            by = p.get("sort", "id")
                            require(
                                by in ("id", "version", "state"),
                                "Неверный порядок",
                                422,
                            )
                            rows.sort(
                                key=lambda c: (c[by], c["id"]),
                                reverse=p.get("dir") != "asc",
                            )
                            page = max(1, int(p.get("page", 1)))
                            result = dict(
                                items=rows[20 * (page - 1) : 20 * page],
                                total=len(rows),
                                page=page,
                            )
                    else:
                        result = s.extra(uri.path, p)
        except Refusal as e:
            if (
                mutate
                and uri.path == "/command"
                and role == "S"
                and isinstance(q, dict)
                and q.get("action") == "import"
                and REV == 2
            ):
                domain.failed_import(self.server.path, q, e)
            self.send_payload(e.status, e.extra)
            return
        except (KeyError, ValueError, TypeError, OverflowError, UnicodeError) as e:
            self.send_payload(
                422,
                dict(status=422, message="Проверьте входные данные: " + str(e)[:140]),
            )
            return
        except sqlite3.IntegrityError:
            self.send_payload(
                409, dict(status=409, message="Нарушена связь или уникальность записи")
            )
            return
        except Exception:
            traceback.print_exc()
            self.send_payload(
                500,
                dict(
                    status=500,
                    message="Не удалось сохранить данные. Изменения отменены.",
                ),
            )
            return
        self.send_payload(200, result)


def serve(path, port=PORT, seed="sample", testing=False):
    bootstrap(path, domain, seed)
    http = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    http.path = path
    http.testing = testing
    http.hosts = {f"{host}:{http.server_port}" for host in ("localhost", "127.0.0.1")}
    http.allowed = {
        f"http://{host}:{port + i}"
        for i in (1, 2, 3)
        for host in ("localhost", "127.0.0.1")
    }
    return http


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("database", type=Path)
    cli.add_argument("--port", type=int, default=PORT)
    cli.add_argument("--test", action="store_true")
    cli.add_argument("--seed", choices=["sample", "empty"], default="sample")
    cli.add_argument("--init", action="store_true")
    a = cli.parse_args()
    a.database.parent.mkdir(parents=True, exist_ok=True)
    if a.init:
        bootstrap(a.database, domain, a.seed)
    else:
        with serve(a.database, a.port, a.seed, a.test) as server:
            print("API", server.server_address, flush=True)
            server.serve_forever()
