from base import Work, require, Refusal, code, text, iso, number
from rules import calculate, minute, stamp

PORT = 8210
REV = 1


def populate(db, mode):
    db.execute("INSERT INTO config VALUES(1,'2027-04-01',480)")
    db.executemany(
        "INSERT INTO person(code,alias) VALUES(?,?)",
        [("M7", "Точка"), ("M8", "Линия"), ("M9", "Атлас")],
    )
    if mode != "empty":
        db.executemany(
            "INSERT INTO room(code,title,opens,closes)VALUES(?,?,?,?)",
            [
                ("X", "Студия 1", 480, 1260),
                ("Y", "Студия 2", 540, 1320),
                ("Z", "Речевая", 540, 660),
            ],
        )


def interval(a, b):
    try:
        s, e = minute(a), minute(b)
    except ValueError as ex:
        raise Refusal(str(ex), 422, "start") from None
    require(s < e, "Начало должно быть раньше окончания", 422, "end")
    return s, e


class App(Work):
    rev = REV
    rights = {"book": "BS", "cancel": "BS", "ready": "C", "room": "S", "adjust": "BS"}
    free_ops = {"book", "room"}

    def room(self, key):
        room = self.one(
            "SELECT * FROM room WHERE code=? AND active=1", code(key, "room")
        )
        require(room, "Комната не найдена", 422, "room")
        return room

    def session(self, c, q):
        row = self.one(
            "SELECT * FROM session WHERE id=? AND case_id=?",
            number(q.get("session"), "session"),
            c["id"],
        )
        require(row, "Сеанс не найден", 404)
        require(row["state"] != "cancelled", "Сеанс отменён")
        return row

    def validate(self, room, items, skip=()):
        checked = []
        for x in items:
            day = iso(x["day"])
            s, e = interval(x["start"], x["end"])
            require(
                (day, s) > (self.today, self.time), "Выберите будущее время", 422, "day"
            )
            require(
                room["opens"] <= s and e <= room["closes"],
                f"Зал {room['code']} открыт с {stamp(room['opens'])} до {stamp(room['closes'])}",
                409,
                "end",
            )
            candidates = self.all(
                "SELECT * FROM session WHERE room=? AND day=? AND state!='cancelled'",
                room["code"],
                day,
            )
            for y in [z for z in candidates if z["id"] not in skip] + [
                z for z in checked if z["day"] == day
            ]:
                res = calculate(
                    stamp(y["start"]), stamp(y["finish"]), x["start"], x["end"]
                )
                require(
                    not res["blocked"],
                    f"{day}: {x['start']}–{x['end']} и {stamp(y['start'])}–{stamp(y['finish'])}, зал {room['code']}. Интервалы несовместимы.",
                    409,
                    "start",
                    conflict=y["id"],
                    gap=res["gap"],
                )
            checked.append(dict(id=x.get("id", 0), day=day, start=s, finish=e))
        return checked

    def parse(self, q):
        key = self.room(q.get("room"))["code"]
        items = q.get("items")
        require(
            isinstance(items, list) and 1 <= len(items) <= 52,
            "Выберите от 1 до 52 сеансов",
            422,
            "day",
        )
        todo = []
        for i in items:
            require(isinstance(i, dict), "Нужны даты и время", 422)
            iso(i.get("day"))
            interval(i.get("start"), i.get("end"))
            todo.append(dict(day=i["day"], start=i["start"], end=i["end"]))
        needs = q.get("needs", ["K1"])
        require(
            isinstance(needs, list)
            and 1 <= len(needs) <= 6
            and all(isinstance(z, str) and z for z in needs)
            and len(needs) == len(set(needs)),
            "Проверьте состав оборудования",
            422,
            "needs",
        )
        return dict(
            room=key,
            items=sorted(todo, key=lambda x: (x["day"], x["start"])),
            needs=[code(x, "needs") for x in needs],
        )

    def approve(self, c):
        require(c["state"] == "sent", "Нужна новая заявка")
        p = c["payload"]
        xs = self.validate(self.room(p["room"]), p["items"])
        sid = self.run(
            "INSERT INTO series(owner,first_date,last_date) VALUES(?,?,?)",
            c["owner"],
            xs[0]["day"],
            xs[-1]["day"],
        )
        ids = []
        for n, x in enumerate(xs, 1):
            key = self.run(
                "INSERT INTO session(case_id,room,day,start,finish,state,rule)VALUES(?,?,?,?,?,'booked',?)",
                c["id"],
                p["room"],
                x["day"],
                x["start"],
                x["finish"],
                self.rev,
            )
            ids.append(key)
            self.run("INSERT INTO member VALUES(?,?,?)", sid, key, n)
            self.task(key, p)
        return self.change(
            c,
            "booked",
            "approve",
            "Подтверждены сеансы: " + ", ".join(str(i) for i in ids),
        ) | dict(sessions=ids, series=sid)

    def task(self, key, p):
        pass

    def cancel_one(self, c, x):
        self.run("UPDATE session SET state='cancelled' WHERE id=?", x["id"])
        has = self.one(
            "SELECT id FROM session WHERE case_id=? AND state!='cancelled'", c["id"]
        )
        return self.change(
            c,
            self.overall(c) if has else "cancelled",
            "cancel",
            f"Сеанс № {x['id']} отменён",
        )

    def overall(self, c):
        states = {
            x["state"]
            for x in self.all("SELECT state FROM session WHERE case_id=?", c["id"])
        } - {"cancelled"}
        return next(
            (s for s in ("problem", "review", "booked", "ready") if s in states),
            "cancelled",
        )

    def operate(self, q, c):
        a = q["action"]
        if a == "room":
            r = code(q.get("room"), "room")
            s, e = interval(q.get("start"), q.get("end"))
            title = text(q.get("title"), "title", 60)
            require(
                not self.one("SELECT code FROM room WHERE code=?", r),
                "Этот код уже существует",
            )
            self.run(
                "INSERT INTO room(code,title,opens,closes)VALUES(?,?,?,?)",
                r,
                title,
                s,
                e,
            )
            self.log(a, r)
            return dict(room=r)
        if a == "book":
            return self.approve(self.new(q.get("owner"), self.parse(q)))
        if a == "approve":
            return self.approve(c)
        if a == "publish":
            ready = self.all(
                "SELECT * FROM session WHERE case_id=? AND state='review'", c["id"]
            )
            require(ready, "Нет решений звукорежиссёра")
            self.run(
                "UPDATE session SET state='ready' WHERE case_id=? AND state='review'",
                c["id"],
            )
            return self.change(
                c,
                self.overall(c),
                "publish",
                "Комплект подтверждён: " + ", ".join(x["day"] for x in ready),
            )
        x = self.session(c, q)
        if a == "cancel":
            return self.cancel_one(c, x)
        if a == "adjust":
            require(
                (x["day"], x["start"]) > (self.today, self.time), "Сеанс уже начался"
            )
            n = self.validate(self.room(x["room"]), [q], {x["id"]})[0]
            self.run(
                "UPDATE session SET day=?,start=?,finish=?,state='booked',rule=? WHERE id=?",
                n["day"],
                n["start"],
                n["finish"],
                self.rev,
                x["id"],
            )
            self.task(x["id"], c["payload"])
            self.period(x["id"])
            return self.change(
                c,
                "booked",
                a,
                f"№ {x['id']}: {x['day']} {stamp(x['start'])} > {q['day']} {q['start']}",
            )
        if a == "ready":
            require(x["state"] == "booked", "Задание недоступно")
            self.run("UPDATE session SET state='review' WHERE id=?", x["id"])
            self.confirm_c(c, x["id"], "ready")
            return self.change(c, "review", "ready", "Звукорежиссёр передал результат")
        raise Refusal("Недоступная операция", 422)

    def period(self, key):
        i = self.one("SELECT series_id id FROM member WHERE session_id=?", key)["id"]
        bounds = self.one(
            "SELECT min(day) a,max(day) b FROM member JOIN session s ON s.id=member.session_id WHERE series_id=?",
            i,
        )
        self.run(
            "UPDATE series SET first_date=?,last_date=? WHERE id=?",
            bounds["a"],
            bounds["b"],
            i,
        )

    def allowed(self, c):
        if self.role == "A":
            return ["edit"] if c["state"] == "revise" else []
        if self.role == "C":
            return ["ready"] if c["state"] in ("booked", "review") else []
        return {
            "sent": ["approve", "revise", "reject"],
            "booked": ["adjust", "cancel"],
            "review": ["publish", "cancel"],
            "ready": ["cancel"],
        }.get(c["state"], [])

    def view(self, p):
        data = self.base_view()
        rooms = self.all("SELECT * FROM room ORDER BY code")
        ss = self.all(
            "SELECT s.*,m.series_id,m.seq,d.owner FROM session s JOIN member m ON m.session_id=s.id JOIN dossier d ON d.id=s.case_id ORDER BY day,start,s.id"
        )
        if self.role == "A":
            ss = [
                x
                if x["owner"] == self.who
                else {k: x[k] for k in ("day", "room", "start", "finish")}
                | dict(state="busy")
                for x in ss
                if x["owner"] == self.who or x["state"] != "cancelled"
            ]
        return data | dict(rooms=rooms, sessions=ss)

    def extra(self, path, p):
        raise Refusal("Нет такого пути", 404)
