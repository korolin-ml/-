from support import *


def book(
    q,
    room="X",
    start="10:00",
    end="11:00",
    owner="M7",
    day="2027-04-05",
    needs=None,
    **kw,
):
    return q(
        "B",
        "book",
        room=room,
        owner=owner,
        items=[dict(day=day, start=start, end=end)],
        needs=needs or ["K1"],
        **kw,
    )


def move(q, to="Y", status=200, **kw):
    rows = q()["sessions"]
    t = [r for r in rows if r["room"] == "X" and r["state"] != "cancelled"]
    return q(
        "S",
        "move",
        status,
        ids=[x["id"] for x in t],
        versions={str(x["case_id"]): get(q, x["case_id"])["version"] for x in t},
        room=to,
        **kw,
    )


def task(q, session):
    return next(
        r for r in q()["tasks"] if r["session_id"] == session and r["state"] != "void"
    )["id"]


def equip(q, k, s, a="pack", **kw):
    return apply(q, "C", a, k, session=s, task=task(q, s), **kw)


def tests(d):
    with live(d / "move.db", 2) as q:
        book(q)
        book(q, "X", "13:00", "14:00")
        book(q, "Y", "13:05", "13:20", owner="M8")
        before = q()
        x = move(q, status=409)
        assert q()["sessions"] == before["sessions"] and x["conflict"] == 3
        apply(q, "B", "cancel", 3, session=3)
        saved = q()
        bad = move(q, status=503, fail_after_first=True)
        after = q()
        check(
            "I07",
            [
                bad["status"],
                after["sessions"] == saved["sessions"],
                saved["events"] == after["events"],
                len(after["moves"]),
            ],
            [503, True, True, 0],
            "Сбой при переносе первой из двух записей, проверка после отката",
        )
        p = move(q, route="/preview")
        assert q()["sessions"] == saved["sessions"]
        z = move(q, serial=p["serial"])
        final = q()
        check(
            "P02",
            [
                [r["room"] for r in final["sessions"] if r["state"] != "cancelled"],
                len(final["moves"]),
            ],
            [["Y", "Y"], 2],
            "После снятия помехи оба сеанса оказались в Y",
        )
        check(
            "P05",
            [len(final["moves"]), len(set(m["series_id"] for m in final["moves"]))],
            [2, 1],
            "Одна команда перенесла серию после отката",
        )
        save("move", dict(conflict=x, error=bad, afterRollback=after, final=final))
    with live(d / "slots.db", 2) as q:
        book(q, "Z", "09:45", "10:15")
        p = q(route="/slots?room=Z&day=2027-04-05&duration=30")
        check("P03", p["starts"], ["09:00", "10:30"], "Свободные старты в Z")
        book(q, "Z", "09:00", "09:30")
        book(q, "Z", "09:00", "09:30", status=409)
        save("slots", p)
    with live(d / "old.db") as q:
        book(q)
        book(q, "X", "11:00", "11:20")
    with live(d / "old.db", 2) as q:
        x = move(q, status=409)
        check(
            "P06",
            [x["gap"], [r["room"] for r in q()["sessions"]]],
            [0, ["X", "X"]],
            "Стык внутри прежней серии, Y пуст",
        )
    with live(d / "gear.db", 2) as q:
        first = book(q)
        book(q, "Y", owner="M8")
        equip(q, 1, 1, devices=["K1"])
        e = equip(q, 2, 2, devices=["K1"], status=409)
        assert e["conflict"] == 1
        equip(q, 1, 1, "ready", status=409)
        equip(q, 1, 1, "check", device="K1", checked=True)
        equip(q, 1, 1, "ready")
        apply(q, "B", "publish", 1)
        equip(
            q,
            2,
            2,
            "propose",
            room="Y",
            day="2027-04-06",
            start="10:00",
            end="11:00",
            note="Нужен микрофон",
        )
        apply(q, "B", "offer", 2, offer=1)
        apply(q, "A", "agree", 2, user="M8", offer=1)
        equip(q, 2, 2, devices=["K1"])
        equip(q, 2, 2, "check", device="K1", checked=True)
        equip(q, 2, 2, "ready")
        apply(q, "B", "publish", 2)
        check(
            "D01",
            [(x["day"], x["state"]) for x in q()["sessions"]],
            [("2027-04-05", "ready"), ("2027-04-06", "ready")],
            "Два зала, один микрофон, согласован перенос на другую дату",
        )
        save("gear", q())
    with live(d / "stale.db", 2) as q:
        book(q)
        equip(q, 1, 1, devices=["K1"])
        old = get(q, 1)["version"]
        tid = task(q, 1)
        move(q)
        equip(q, 1, 1, devices=["K1"])
        bad = q("C", "ready", 409, caseId=1, version=old, session=1, task=tid)
        check(
            "E04",
            [bad["current"]["version"], task(q, 1), len(q()["assignments"])],
            [5, 2, 1],
            "Ф-25: старый лист не влияет на новый резерв",
        )
        save("stale", q())
        apply(q, "C", "ready", 1, session=1, task=tid, status=409)
        q("S", "clock", day="2027-04-05", minute=600)
        apply(
            q,
            "B",
            "adjust",
            1,
            session=1,
            day="2027-04-06",
            start="10:00",
            end="11:00",
            status=409,
        )
    with live(d / "swap.db", 2) as q:
        q("S", "device", device="K2", kind="mic", title="Второй")
        book(q)
        book(q, day="2027-04-06")
        equip(q, 1, 1, devices=["K1"])
        equip(q, 2, 2, devices=["K1"])
        equip(q, 1, 1, "swap", old="K1", device="K2")
        a = q()["assignments"]
        check(
            "D02",
            sorted((r["session_id"], r["device"]) for r in a),
            [(1, "K2"), (2, "K1")],
            "Замена микрофона не затронула другую дату",
        )
        save("swap", q())


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d:
        tests(Path(d))
    save("domain", LOG)
