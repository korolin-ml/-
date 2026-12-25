from support import *
import first


def run():
    first.first()
    with tempfile.TemporaryDirectory() as d:
        db = Path(d) / "control.sqlite"
        with live(db) as q:
            data = fields()
            owner = data["owner"]
            t = q("A", "send", user=owner, **data)
            k = t["caseId"]
            assert k == 1 and t["state"] == "sent"
            apply(
                q,
                "B",
                "revise",
                k,
                note="Измените время" if STUDIO else "Уточните пункт",
            )
            if STUDIO:
                data["items"][0]["start"] = "10:05"
            else:
                data["point"] = "Север"
            apply(q, "A", "edit", k, user=owner, **data)
            res = apply(q, "B", "approve", k)
            if STUDIO:
                sid = q()["sessions"][0]["id"]
                apply(q, "C", "ready", k, session=sid)
            else:
                loan = q()["loans"][0]["id"]
                apply(q, "B", "return", k, loan=loan, damage=True)
                apply(q, "C", "finish", k, copy="K01")
            apply(q, "B", "publish", k)
            row = get(q, k, "A", owner)
            expected = "ready" if STUDIO else "closed"
            check(
                "V01",
                [row["state"], row["version"], len(row["history"])],
                [expected, 6 if STUDIO else 7, 6 if STUDIO else 7],
                "Путь A, B, C, B, A с исправлением",
                "V1",
            )
            save("control", q())
            save("control-A", q("A", user=owner))
        with live(db) as q:
            check(
                "V02",
                [get(q, k, r, owner)["state"] for r in "ABC"],
                [expected] * 3,
                "Три окна после перезапуска",
                "V1",
            )
        shutil.copyfile(db, OUT / "V1.sqlite")
        with live(Path(d) / "direct.db") as q:
            primary(q)
    save("v1", LOG)


def primary(q):
    def book(room, start, end, status=200, owner="M7"):
        return q(
            "B",
            "book",
            status=status,
            room=room,
            owner=owner,
            items=[dict(day="2027-04-06", start=start, end=end)],
            needs=["K1"],
        )

    one = book("X", "10:00", "11:00")
    book("Y", "10:00", "11:00", owner="M8")
    bad = book("X", "10:35", "11:20", 409)
    apply(q, "B", "cancel", one["caseId"], session=1)
    book("X", "10:35", "11:20")
    active = [a["room"] for a in q()["sessions"] if a["state"] != "cancelled"]
    check(
        "P01",
        [bad["status"], sorted(active)],
        [409, ["X", "Y"]],
        "Разные залы, конфликт в X, отмена и повтор",
        "V1",
    )
    dates = [
        {"day": f"2027-04-{x}", "start": "13:00", "end": "14:00"} for x in ("05", "19")
    ]
    q("B", "book", owner="M7", room="Y", items=dates, needs=["K1"])
    check(
        "V03",
        sum(x["day"] in ("2027-04-05", "2027-04-19") for x in q()["sessions"]),
        2,
        "Две даты без 12 апреля",
        "V1",
    )
    save("primary", q())


if __name__ == "__main__":
    run()
