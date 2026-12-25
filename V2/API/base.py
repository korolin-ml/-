import sqlite3, json, re
from datetime import datetime, date, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ZONE = timezone(timedelta(hours=7))


def js(v):
    return json.dumps(
        v, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
    )


class Refusal(Exception):
    def __init__(self, msg, status=409, field=None, **extra):
        super().__init__(msg)
        self.status = status
        self.extra = dict(message=msg, status=status, field=field, **extra)


def require(ok, msg, status=409, field=None, **extra):
    if not ok:
        raise Refusal(msg, status, field, **extra)


def text(s, key="note", limit=180):
    require(
        isinstance(s, str)
        and bool(s.strip())
        and len(s) <= limit
        and not any(ord(c) < 32 for c in s),
        "Заполните поле (до %s знаков)" % limit,
        422,
        key,
    )
    return s.strip()


def code(s, key):
    require(
        isinstance(s, str) and re.fullmatch("[A-Z0-9][A-Z0-9_-]{0,23}", s),
        "Укажите код: A–Z, цифры, дефис или подчёркивание",
        422,
        key,
    )
    return s


def number(x, key, limit=10000, lo=1):
    require(
        type(x) == int and lo <= x <= limit,
        f"Укажите целое число от {lo} до {limit}",
        422,
        key,
    )
    return x


def iso(x, key="day"):
    try:
        valid = isinstance(x, str) and date.fromisoformat(x).isoformat() == x
    except ValueError:
        valid = False
    require(valid, "Укажите существующую дату ГГГГ-ММ-ДД", 422, key)
    return x


def conn(path):
    db = sqlite3.connect(path, timeout=8, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


def bootstrap(path, domain, mode):
    db = conn(path)
    try:
        old = db.execute("PRAGMA user_version").fetchone()[0]
        tag = db.execute("PRAGMA application_id").fetchone()[0]
        if old and tag != domain.PORT:
            raise RuntimeError("База другого приложения")
        if old > domain.REV:
            raise RuntimeError("Не открывайте новую схему старой программой")
        if not old:
            db.executescript(
                "BEGIN IMMEDIATE;\n" + (HERE / "01.sql").read_text("utf-8")
            )
            domain.populate(db, mode)
            db.execute(f"PRAGMA application_id={domain.PORT}")
            db.execute("PRAGMA user_version=1")
            db.commit()
        for rev in range(max(old, 1) + 1, domain.REV + 1):
            db.executescript(
                "BEGIN IMMEDIATE;\n" + (HERE / f"{rev:02}.sql").read_text("utf-8")
            )
            if db.execute("PRAGMA foreign_key_check").fetchall():
                raise RuntimeError("Повреждены связи")
            db.execute(f"PRAGMA user_version={rev}")
            db.commit()
    finally:
        db.close()


class Work:
    def __init__(self, db, role, who="", cid="", test=False):
        self.db = db
        self.role = role
        self.who = who
        self.cid = cid
        self.test = test
        self.cfg = self.one("SELECT * FROM config")
        self.today = self.cfg["day"]
        self.time = self.cfg["minute"]
        self.at = datetime.now(ZONE).isoformat(timespec="seconds")
        require(role in {"A", "S", "B", "C"}, "Неизвестный профиль", 403)
        if role == "A":
            self.person(who)
        self.actor = "A:" + who if role == "A" else role

    def one(self, sql, *params):
        row = self.db.execute(sql, params).fetchone()
        return dict(row) if row is not None else None

    def all(self, sql, *params):
        return [dict(x) for x in self.db.execute(sql, params)]

    def run(self, sql, *params):
        return self.db.execute(sql, params).lastrowid

    def get(self, i):
        row = self.one("SELECT * FROM dossier WHERE id=?", number(i, "caseId"))
        require(row, "Дело не найдено", 404)
        require(
            self.role != "A" or self.who == row["owner"],
            "Нет доступа к этому делу",
            403,
        )
        row["payload"] = json.loads(row["payload"])
        return row

    def person(self, owner):
        r = self.one(
            "SELECT * FROM person WHERE code=? AND active=1", code(owner, "owner")
        )
        require(r, "Нет активного профиля с таким кодом", 422, "owner")
        return r

    def log(self, kind, detail="", c=None, was=None):
        self.run(
            "INSERT INTO event(at,actor,kind,case_id,version,was,now,details,commandId) VALUES(?,?,?,?,?,?,?,?,?)",
            self.at,
            self.actor,
            kind,
            c and c["id"],
            c and c["version"],
            was,
            c and c["state"],
            detail,
            self.cid,
        )

    def change(self, c, state, kind, note="", payload=None, detail=None):
        was = c["state"]
        v = c["version"]
        p = payload if payload is not None else c["payload"]
        enc = js(p)
        res = self.db.execute(
            "UPDATE dossier SET state=?,payload=?,message=?,version=version+1 WHERE id=? AND version=?",
            (state, enc, note, c["id"], v),
        )
        require(res.rowcount == 1, "Версия уже изменилась")
        c.update(state=state, version=v + 1, message=note, payload=p)
        self.run(
            "INSERT INTO revision VALUES(?,?,?,?,?)", c["id"], v + 1, state, enc, note
        )
        self.log(kind, note if detail is None else detail, c, was)
        return dict(caseId=c["id"], version=c["version"], state=state)

    def new(self, owner, payload):
        self.person(owner)
        i = self.run(
            "INSERT INTO dossier(owner,state,rule,payload)VALUES(?,'new',?,?)",
            owner,
            self.rev,
            js(payload),
        )
        c = self.get(i)
        self.change(c, "sent", "send")
        return c

    def confirm_c(self, c, key, status, detail=""):
        self.run(
            "INSERT INTO decision(case_id,version,subject,result,note)VALUES(?,?,?,?,?)",
            c["id"],
            c["version"],
            str(key),
            status,
            detail,
        )

    def check(self, i, v):
        c = self.get(i)
        require(
            type(v) == int and v == c["version"],
            f"Редакция {v} устарела. В базе версия {c['version']}. Обновите данные и сравните изменения.",
            409,
            "version",
            current=c,
        )
        return c

    def fail(self, q):
        if self.test and q.get("fail_after_first"):
            raise Refusal("Контрольный сбой после первой записи", 503)

    def serial(self):
        return self.one("SELECT coalesce(max(id),0) AS s FROM event")["s"]

    def verify(self, q):
        if "serial" in q:
            require(
                self.serial() == q["serial"],
                "Данные изменились после расчёта. Обновите и повторите проверку.",
                409,
                "serial",
                actual=self.serial(),
            )

    def before(self, q):
        pass

    def cmd(self, q):
        a = q["action"]
        roles = {
            "send": "A",
            "edit": "A",
            "reject": "BS",
            "revise": "BS",
            "approve": "BS",
            "publish": "BS",
            "clock": "S",
        } | self.rights
        require(a in roles, "Неизвестная операция", 422, "action")
        require(self.role in roles[a], "Нет права на операцию", 403)
        self.verify(q)
        if a == "clock":
            day = iso(q.get("day"))
            m = number(q.get("minute", 0), "minute", 1439, 0)
            require(
                (day, m) >= (self.today, self.time),
                "Учебные часы нельзя вернуть назад",
                422,
                "day",
            )
            self.today = day
            self.time = m
            self.run("UPDATE config SET day=?,minute=?", day, m)
            self.log(a, f"{day} {m // 60:02}:{m % 60:02}")
            self.before(q)
            return self.cfg | dict(day=day, minute=m)
        self.before(q)
        if a == "send":
            require(
                q.get("owner") == self.who,
                "Заявку может отправить только владелец",
                403,
            )
            payload = self.parse(q)
            c = self.new(self.who, payload)
            self.after_send(c)
            return dict(caseId=c["id"], state=c["state"], version=c["version"])
        if a in self.free_ops:
            return self.operate(q, None)
        c = self.check(q.get("caseId"), q.get("version"))
        if a == "edit":
            require(q.get("owner") == self.who, "Нельзя сменить владельца", 403)
            require(c["state"] == "revise", "Правка не запрашивалась")
            result = self.change(c, "sent", "edit", payload=self.parse(q))
            self.after_send(c)
            return result
        if a in ("reject", "revise"):
            require(c["state"] == "sent", "Заявка уже рассмотрена")
            return self.change(c, a, a, text(q.get("note")))
        return self.operate(q, c)

    def after_send(self, c):
        pass

    def base_view(self):
        public = self.role == "A"
        clause = " WHERE owner=?" if public else ""
        args = [self.who] if public else []
        people = self.all(
            "SELECT * FROM person" + (" WHERE code=?" if public else ""), *args
        )
        cases = self.all("SELECT * FROM dossier" + clause + " ORDER BY id DESC", *args)
        lookup = {c["id"]: c for c in cases}
        for c in cases:
            c["payload"] = json.loads(c["payload"])
            c["history"] = []
            c["allowed"] = self.allowed(c)
        mask = (
            " WHERE case_id IN (SELECT id FROM dossier WHERE owner=?)" if public else ""
        )
        for r in self.all(
            "SELECT * FROM revision" + mask + " ORDER BY case_id,version", *args
        ):
            r["payload"] = json.loads(r["payload"])
            lookup[r["case_id"]]["history"].append(r)
        events = (
            [] if public else self.all("SELECT * FROM event ORDER BY at DESC,id DESC")
        )
        return dict(
            schema=self.rev,
            actor=self.actor,
            people=people,
            day=self.today,
            minute=self.time,
            cases=cases,
            events=events,
            serial=self.serial(),
            decisions=[]
            if public
            else self.all("SELECT * FROM decision ORDER BY id DESC"),
        )
