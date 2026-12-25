from base import iso, number, require, Refusal, text, code, js
from foundation import App as Desk, PORT as PORT, populate as populate
from exchange import Exchange, failed_import as failed_import

from rules import minute, stamp, slots
import json


REV = 2


class App(Exchange, Desk):
    rev = REV
    rights = Desk.rights | {
        "import": "S",
        "snapshot": "C",
        "move": "S",
        "device": "S",
        "retire": "S",
        "check": "C",
        "pack": "C",
        "propose": "C",
        "offer": "BS",
        "agree": "A",
        "decline": "A",
        "swap": "C",
    }
    free_ops = Desk.free_ops | {"import", "snapshot", "device", "move", "retire"}
    head = ["room", "title", "opens", "closes"]

    def import_one(self, row):
        k = code(row[0], "room")
        title = text(row[1], "title", 60)
        try:
            a = minute(row[2])
        except ValueError:
            raise Refusal("Ожидается ЧЧ:ММ", 422, "opens")
        try:
            b = minute(row[3])
        except ValueError:
            raise Refusal("Ожидается ЧЧ:ММ", 422, "closes")
        require(a < b, "Закрытие должно быть позже открытия", 422, "closes")
        ex = self.one("SELECT * FROM room WHERE code=?", k)
        if ex:
            require(
                (ex["title"], ex["opens"], ex["closes"]) == (title, a, b),
                "Этот код занят другими данными",
                409,
                "room",
            )
            return False
        self.run(
            "INSERT INTO room(code,title,opens,closes)VALUES(?,?,?,?)", k, title, a, b
        )
        return True

    def summary(self, day, k):
        items = self.all(
            "SELECT s.*, d.version FROM session s JOIN dossier d ON s.case_id=d.id WHERE s.day=? ORDER BY s.room,s.start,s.id",
            day,
        )
        groups = {}
        for x in items:
            if k and x["room"] != k:
                continue
            groups.setdefault(x["room"], []).append(x)
        rows = []
        for room, ls in groups.items():
            active = [s for s in ls if s["state"] != "cancelled"]
            rows.append(
                [
                    room,
                    len(active),
                    sum(s["finish"] - s["start"] for s in active),
                    len(ls) - len(active),
                ]
            )
        return dict(
            headers=["Зал", "Активные, шт.", "Занято, мин", "Отмены, шт."],
            rows=rows,
            details=groups,
        )

    def parse(self, q):
        p = super().parse(q)
        for dev in p["needs"]:
            self.device(dev)
        return p

    def device(self, key):
        row = self.one(
            "SELECT * FROM device WHERE code=? AND active=1", code(key, "device")
        )
        require(row, "Неизвестный инвентарный код", 422, "needs")
        return row

    def invalidate(self, session):
        self.run(
            "UPDATE suggestion SET status='void' WHERE task_id IN (SELECT id FROM task WHERE session_id=?) AND status IN('sent','offered')",
            session,
        )
        self.run(
            "UPDATE task SET state='void' WHERE session_id=? AND state!='void'", session
        )

    def task(self, key, p):
        self.invalidate(key)
        self.run(
            "INSERT INTO task(session_id,needs,state) VALUES(?,?,'new')",
            key,
            js(p["needs"]),
        )

    def cancel_one(self, c, x):
        self.invalidate(x["id"])
        return super().cancel_one(c, x)

    def choose(self, q):
        room = self.room(q.get("room"))
        day = iso(q.get("day"))
        duration = number(int(q["duration"]), "duration", 1439)
        require(day >= self.today, "День уже прошёл", 422, "day")
        busy = self.all(
            "SELECT start,finish FROM session WHERE room=? AND day=? AND state!='cancelled'",
            room["code"],
            day,
        )
        return dict(
            starts=slots(
                room["opens"],
                room["closes"],
                duration,
                [(x["start"], x["finish"]) for x in busy],
                self.time if day == self.today else -1,
            ),
            day=day,
            room=room["code"],
            duration=duration,
            serial=self.serial(),
        )

    def extra(self, path, p):
        if path == "/slots":
            require(self.role == "S", "Откройте профиль руководителя", 403)
            return self.choose(p)
        return super().extra(path, p)

    def relocate(self, x, c, to, day, start, end, series, fault=None):
        self.run(
            "INSERT INTO move(series_id,session_id,old_room,new_room,old_day,new_day,old_start,new_start,at,author)VALUES(?,?,?,?,?,?,?,?,?,?)",
            series,
            x["id"],
            x["room"],
            to,
            x["day"],
            day,
            x["start"],
            start,
            self.at,
            self.actor,
        )
        self.fail(fault or {})
        self.run(
            "UPDATE session SET room=?,day=?,start=?,finish=?,rule=2,state='booked' WHERE id=?",
            to,
            day,
            start,
            end,
            x["id"],
        )
        self.task(x["id"], c["payload"])
        self.period(x["id"])

    def move(self, q):
        ids = q.get("ids")
        v = q.get("versions")
        target = self.room(q.get("room"))
        require(
            isinstance(ids, list)
            and ids
            and all(type(x) == int for x in ids)
            and len(ids) == len(set(ids))
            and isinstance(v, dict),
            "Выберите сеансы и передайте их версии",
            422,
            "ids",
        )
        rows = []
        cases = {}
        to = target["code"]
        for key in ids:
            x = self.one(
                "SELECT s.*,m.series_id FROM session s JOIN member m ON m.session_id=s.id WHERE s.id=?",
                key,
            )
            require(x and x["state"] != "cancelled", "Бронь недоступна")
            require(
                (x["day"], x["start"]) > (self.today, self.time),
                "Начавшийся сеанс перенести нельзя",
            )
            require(x["room"] != to, "Выберите другую комнату", 422, "room")
            cid = x["case_id"]
            cases[cid] = self.check(cid, v.get(str(cid)))
            rows.append(x)
        require(len({c["owner"] for c in cases.values()}) == 1, "Разные заказчики")
        if len({x["series_id"] for x in rows}) > 1:
            require(
                len({x["day"] for x in rows}) == 1,
                "Объединить разные серии можно только за одну дату",
            )
        proposed = [
            dict(
                id=x["id"],
                day=x["day"],
                start=stamp(x["start"]),
                end=stamp(x["finish"]),
            )
            for x in rows
        ]
        self.validate(target, proposed, set(ids))
        series = rows[0]["series_id"]
        if len({x["series_id"] for x in rows}) > 1:
            series = self.run(
                "INSERT INTO series(owner,first_date,last_date) VALUES(?,?,?)",
                next(iter(cases.values()))["owner"],
                rows[0]["day"],
                rows[0]["day"],
            )
            self.fail(q)
            for pos, x in enumerate(rows, 1):
                self.run(
                    "UPDATE member SET series_id=?,seq=? WHERE session_id=?",
                    series,
                    pos,
                    x["id"],
                )
            for old in {x["series_id"] for x in rows}:
                other = self.one("SELECT session_id FROM member WHERE series_id=?", old)
                if other:
                    self.period(other["session_id"])
        for i, x in enumerate(rows):
            self.relocate(
                x,
                cases[x["case_id"]],
                to,
                x["day"],
                x["start"],
                x["finish"],
                series,
                q if i == 0 else None,
            )
        result = []
        for c in cases.values():
            result.append(
                self.change(
                    c, self.overall(c), "move", f"Серия {series} перенесена в {to}"
                )
            )
        return dict(series=series, ids=ids, room=to, cases=result)

    def devices_for(self, t):
        return self.all("SELECT * FROM allocation WHERE task_id=? ORDER BY device", t)

    def available(self, x, k, t):
        other = self.one(
            """SELECT s.id,s.room FROM allocation a JOIN task t ON a.task_id=t.id JOIN session s ON s.id=t.session_id WHERE a.device=? AND t.id<>? AND t.state!='void' AND s.state!='cancelled' AND s.day=? AND s.start<? AND s.finish>?""",
            k,
            t,
            x["day"],
            x["finish"],
            x["start"],
        )
        if other:
            raise Refusal(
                f"{k} занят в зале {other['room']}, сеанс № {other['id']}",
                409,
                "devices",
                conflict=other["id"],
            )

    def prepare(self, q, c):
        a = q["action"]
        x = self.session(c, q)
        sid = x["id"]
        t = self.one("SELECT * FROM task WHERE session_id=? AND state!='void'", sid)
        require(
            t and t["id"] == q.get("task"),
            "Устаревший лист подготовки. Обновите список.",
        )
        tid = t["id"]
        needs = json.loads(t["needs"])
        current = self.devices_for(tid)
        require(t["state"] in ("new", "packed"), "Подготовка этого листа закончена")
        if a == "pack":
            lst = q.get("devices")
            require(
                isinstance(lst, list)
                and len(lst) == len(needs)
                and len(set(lst)) == len(lst),
                "Нужен один прибор на каждую позицию",
                422,
                "devices",
            )
            require(
                sorted(self.device(k)["kind"] for k in lst)
                == sorted(self.device(k)["kind"] for k in needs),
                "В комплекте не те типы приборов",
                422,
                "devices",
            )
            for k in lst:
                self.available(x, k, tid)
            if current:
                require(
                    sorted(lst) == [v["device"] for v in current],
                    "Для изменения используйте замену микрофона",
                )
                return dict(
                    caseId=c["id"], version=c["version"], state=c["state"], same=True
                )
            for k in lst:
                self.run("INSERT INTO allocation(task_id,device)VALUES(?,?)", tid, k)
            self.run("UPDATE task SET state='packed' WHERE id=?", tid)
            detail = "Резерв: " + ", ".join(lst)
        elif a == "check":
            k = q.get("device")
            require(
                any(v["device"] == k for v in current), "Сначала сохраните комплект"
            )
            require(type(q.get("checked")) == bool, "Укажите состояние", 422)
            self.run(
                "UPDATE allocation SET checked=? WHERE task_id=? AND device=?",
                int(q["checked"]),
                tid,
                k,
            )
            detail = f"Проверка {k}: " + ("готов" if q["checked"] else "не готов")
        elif a == "swap":
            old = q.get("old")
            k = q.get("device")
            require(
                old != k and any(z["device"] == old for z in current),
                "Выберите другой микрофон",
                422,
                "device",
            )
            require(
                self.device(old)["kind"] == self.device(k)["kind"] == "mic",
                "Заменить можно только микрофон",
                422,
                "device",
            )
            require(
                not any(z["device"] == k for z in current),
                "Этот микрофон уже в комплекте",
            )
            self.available(x, k, tid)
            self.run(
                "UPDATE allocation SET device=?,checked=0 WHERE task_id=? AND device=?",
                k,
                tid,
                old,
            )
            detail = f"Сеанс {sid}: {old} заменён на {k}"
        elif a == "ready":
            require(
                len(current) == len(needs) and all(z["checked"] for z in current),
                "Проверьте все позиции комплекта",
                409,
                "devices",
            )
            self.run("UPDATE task SET state='review' WHERE id=?", tid)
            self.run("UPDATE session SET state='review' WHERE id=?", sid)
            self.confirm_c(c, tid, "ready")
            detail = f"Звукорежиссёр подготовил сеанс № {sid}"
        elif a == "propose":
            reason = text(q.get("note"))
            room = self.room(q.get("room"))
            when = self.validate(room, [q], {sid})[0]
            require(
                (q["room"], q["day"], when["start"], when["finish"])
                != (x["room"], x["day"], x["start"], x["finish"]),
                "Укажите альтернативу",
            )
            self.run(
                "INSERT INTO suggestion(task_id,room,day,start,finish,note,status)VALUES(?,?,?,?,?,?,'sent')",
                tid,
                q["room"],
                q["day"],
                when["start"],
                when["finish"],
                reason,
            )
            self.run("UPDATE task SET state='problem',reason=? WHERE id=?", reason, tid)
            self.run("UPDATE session SET state='problem' WHERE id=?", sid)
            self.confirm_c(c, tid, "propose", reason)
            detail = "Ожидается решение по времени"
        return self.change(c, self.overall(c), a, detail)

    def proposal(self, q, c):
        z = self.one(
            "SELECT g.*,t.session_id,s.case_id FROM suggestion g JOIN task t ON g.task_id=t.id JOIN session s ON s.id=t.session_id WHERE g.id=? AND s.case_id=?",
            number(q.get("offer"), "offer"),
            c["id"],
        )
        require(z, "Предложение не найдено")
        a = q["action"]
        key = z["id"]
        sid = z["session_id"]
        if a == "offer":
            require(z["status"] == "sent", "Предложение уже рассмотрено")
            self.run("UPDATE suggestion SET status='offered' WHERE id=?", key)
            return self.change(c, "offer", a, "Звукорежиссёр предлагает другое время")
        require(z["status"] == "offered", "Предложение недоступно")
        if a == "decline":
            note = text(q.get("note"))
            self.run(
                "UPDATE suggestion SET status='declined',note=? WHERE id=?", note, key
            )
            self.run(
                "UPDATE task SET state=CASE WHEN EXISTS (SELECT 1 FROM allocation WHERE task_id=?) THEN 'packed' ELSE 'new' END,reason=? WHERE id=?",
                z["task_id"],
                note,
                z["task_id"],
            )
            self.run("UPDATE session SET state='booked' WHERE id=?", sid)
            return self.change(c, self.overall(c), a, note)
        x = self.session(c, dict(session=sid))
        require((x["day"], x["start"]) > (self.today, self.time), "Сеанс уже начался")
        self.validate(
            self.room(z["room"]),
            [dict(start=stamp(z["start"]), end=stamp(z["finish"]), day=z["day"])],
            {sid},
        )
        self.run("UPDATE suggestion SET status='accepted' WHERE id=?", key)
        self.relocate(
            x,
            c,
            z["room"],
            z["day"],
            z["start"],
            z["finish"],
            self.one("SELECT series_id FROM member WHERE session_id=?", sid)[
                "series_id"
            ],
        )
        return self.change(
            c,
            self.overall(c),
            a,
            f"Новая дата: {z['day']} {stamp(z['start'])}, зал {z['room']}",
        )

    def business(self, q, c):
        a = q["action"]
        if a == "device":
            k = code(q.get("device"), "device")
            require(q.get("kind") in ("mic", "desk"), "Выберите тип", 422, "kind")
            self.run(
                "INSERT INTO device(code,kind,title)VALUES(?,?,?)",
                k,
                q["kind"],
                text(q.get("title"), "title", 60),
            )
            self.log(a, k)
            return dict(device=k)
        if a == "retire":
            room = self.room(q.get("room"))
            require(
                not self.one(
                    "SELECT id FROM session WHERE room=? AND state!='cancelled' AND day>=?",
                    room["code"],
                    self.today,
                ),
                "В зале остались активные сеансы",
            )
            self.run("UPDATE room SET active=0 WHERE code=?", room["code"])
            self.log(a, room["code"])
            return dict(room=room["code"])
        if a == "move":
            return self.move(q)
        if a in ("pack", "check", "swap", "ready", "propose"):
            return self.prepare(q, c)
        if a in ("offer", "agree", "decline"):
            return self.proposal(q, c)
        if a == "publish":
            self.run(
                "UPDATE task SET state='ready' WHERE state='review' AND session_id IN (SELECT id FROM session WHERE case_id=?)",
                c["id"],
            )
            result = Desk.operate(self, q, c)
            if result["state"] != self.overall(c):
                raise Refusal("Повторите действие для каждой даты")
            return result
        return Desk.operate(self, q, c)

    def allowed(self, c):
        rights = super().allowed(c)
        if self.role == "A":
            if self.one(
                "SELECT g.id FROM suggestion g JOIN task t ON t.id=g.task_id JOIN session s ON s.id=t.session_id WHERE s.case_id=? AND g.status='offered'",
                c["id"],
            ):
                rights += ["agree", "decline"]
            return rights
        if self.role == "C":
            states = {
                x["state"]
                for x in self.all(
                    "SELECT t.state FROM session s JOIN task t ON t.session_id=s.id WHERE s.case_id=?",
                    c["id"],
                )
            }
            return (
                ["pack", "propose"] if "new" in states or "packed" in states else []
            ) + (["check", "swap", "ready"] if "packed" in states else [])
        if c["state"] == "sent":
            return rights
        active = self.all(
            "SELECT * FROM session WHERE case_id=? AND state!='cancelled'", c["id"]
        )
        choices = []
        if active:
            choices += ["cancel", "adjust"] + (["move"] if self.role == "S" else [])
        if any(s["state"] == "review" for s in active):
            choices.append("publish")
        if any(s["state"] == "problem" for s in active):
            choices.append("offer")
        return choices

    def view(self, p):
        v = super().view(p)
        personal = self.role == "A"
        v["gear"] = self.all("SELECT * FROM device WHERE active=1 ORDER BY code")
        v["moves"] = []
        v["tasks"] = []
        v["assignments"] = []
        if not personal:
            v["tasks"] = self.all("SELECT * FROM task WHERE state!='void' ORDER BY id")
            for t in v["tasks"]:
                t["needs"] = json.loads(t["needs"])
            v["assignments"] = self.all(
                "SELECT a.*,t.session_id,s.room,s.day,s.start,s.finish FROM allocation a JOIN task t ON t.id=a.task_id JOIN session s ON s.id=t.session_id WHERE t.state!='void' ORDER BY s.day,s.start,s.id,a.device"
            )
            v["moves"] = self.all("SELECT * FROM move ORDER BY id DESC")
        v["suggestions"] = self.all(
            "SELECT g.*,s.case_id,t.session_id FROM suggestion g JOIN task t ON g.task_id=t.id JOIN session s ON t.session_id=s.id JOIN dossier d ON s.case_id=d.id"
            + (
                " WHERE d.owner=? AND g.status IN ('offered','accepted','declined')"
                if personal
                else ""
            )
            + " ORDER BY g.id DESC",
            *([self.who] if personal else []),
        )
        return v
