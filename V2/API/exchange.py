from base import js, text, iso, require, Refusal, conn, ZONE
from datetime import datetime
from contextlib import closing
import io, csv, json


def failed_import(path, q, e):
    with closing(conn(path)) as db:
        db.execute(
            "INSERT INTO imports(filename,actor,at,added,skipped,reason)VALUES(?,?,?,?,?,?)",
            (
                str(q.get("name", "input.csv"))[:160],
                "S",
                datetime.now(ZONE).isoformat(timespec="seconds"),
                0,
                0,
                str(e),
            ),
        )


def clean(x):
    s = str(x)
    return "'" + s if s.strip().startswith(("=", "+", "-", "@")) else s


class Exchange:
    def ingest(self, q):
        filename = text(q.get("name", "input.csv"), "name")
        raw = q.get("csv")
        require(isinstance(raw, str), "Выберите файл UTF-8", 422, "csv")
        rd = csv.reader(
            io.StringIO(raw.removeprefix("\ufeff")), delimiter=";", strict=True
        )
        seen = set()
        parsed = []
        try:
            require(
                next(rd, []) == self.head,
                "Строка 1: заголовок должен быть " + ";".join(self.head),
                422,
                "csv",
                line=1,
            )
            for row in rd:
                line = rd.line_num
                require(
                    len(row) == 4,
                    f"Строка {line}: ожидаются четыре поля",
                    422,
                    "csv",
                    line=line,
                )
                for key, v in zip(self.head, row):
                    require(
                        v.strip() == v and v and len(v) <= 100,
                        f"Строка {line}: проверьте {key}",
                        422,
                        key,
                        line=line,
                    )
                require(
                    row[0] not in seen,
                    f"Строка {line}: повтор {row[0]} внутри файла",
                    422,
                    self.head[0],
                    line=line,
                )
                seen.add(row[0])
                parsed.append((line, row))
        except csv.Error as e:
            raise Refusal(
                f"Строка {rd.line_num}: ошибка CSV", 422, "csv", line=rd.line_num
            ) from e
        require(parsed, "Нет данных после заголовка", 422, "csv")
        added = 0
        for line, row in parsed:
            try:
                new = self.import_one(row)
            except Refusal as e:
                field = e.extra.get("field") or "csv"
                raise Refusal(
                    f"Строка {line}: {field}. " + str(e), e.status, field, line=line
                ) from e
            if new:
                added += 1
        skipped = len(seen) - added
        self.run(
            "INSERT INTO imports(filename,actor,at,added,skipped,reason)VALUES(?,?,?,?,?,?)",
            filename,
            self.actor,
            self.at,
            added,
            skipped,
            "",
        )
        self.log("import", f"{filename}: принято {added}, пропущено {skipped}")
        return dict(
            added=added,
            skipped=skipped,
            ids=[r[0] for n, r in parsed],
            rows=[r for n, r in parsed],
            headers=self.head,
        )

    def operate(self, q, c):
        if q["action"] == "import":
            return self.ingest(q)
        if q["action"] == "snapshot":
            day = iso(q.get("day", self.today))
            key = q.get("filter", "")
            require(
                isinstance(key, str) and len(key) < 60,
                "Проверьте фильтр",
                422,
                "filter",
            )
            data = self.summary(day, key)
            serial = self.serial()
            sid = self.run(
                "INSERT INTO snapshot(actor,at,day,filter,serial,payload) VALUES(?,?,?,?,?,?)",
                self.actor,
                self.at,
                day,
                key,
                serial,
                js(data),
            )
            self.log("snapshot", f"Снимок {sid} / {day} / {key or 'все'}")
            return dict(id=sid, day=day, filter=key, serial=serial, **data)
        return self.business(q, c)

    def view(self, p):
        r = super().view(p)
        if self.role == "S":
            r["imports"] = self.all("SELECT * FROM imports ORDER BY id DESC")
        if self.role in ("S", "C"):
            r["snapshots"] = self.all(
                "SELECT id,at,day,filter,serial FROM snapshot ORDER BY id DESC"
            )
        return r

    def extra(self, path, p):
        if path == "/calculate":
            from rules import calculate

            require(self.role in ("B", "S"), "Расчёт доступен в B", 403)
            return calculate(p["start"], p["end"], p["next"], p["finish"])
        if path == "/summary":
            require(self.role in ("C", "S"), "Сводка недоступна", 403)
            return self.summary(
                iso(p.get("day", self.today)), p.get("filter", "")
            ) | dict(serial=self.serial())
        if path in ("/report.csv", "/snapshot"):
            require(
                self.role == "S" or (self.role == "C" and path == "/snapshot"),
                "Снимок недоступен",
                403,
            )
            s = self.one("SELECT * FROM snapshot WHERE id=?", int(p.get("id", 0)))
            require(s, "Введите существующий номер снимка", 404, "snapshotId")
            r = json.loads(s.pop("payload"))
            if path == "/snapshot":
                return s | r
            buf = io.StringIO(newline="")
            w = csv.writer(buf, delimiter=";")
            w.writerow(r["headers"] + ["снимок", "версия_данных", "дата"])
            for z in r["rows"]:
                w.writerow([clean(v) for v in z] + [s["id"], s["serial"], s["day"]])
            return buf.getvalue()
        return super().extra(path, p)
