from support import *


def run():
    with tempfile.TemporaryDirectory() as d, live(Path(d) / "rule.sqlite", 2) as q:
        path = (
            "/calculate?start=10:00&end=11:00&next=11:10&finish=11:40"
            if STUDIO
            else "/calculate?start=2026-12-31&days=2"
        )
        x = q("B", route=path)
        state = q()
        check(
            "R19",
            [x["result"], len(state["cases"]), len(state["events"])],
            ["Свободно" if STUDIO else "2027-01-04", 0, 0],
            "Изолированный расчёт формы B3 не меняет базу",
        )
        bad = (
            "/calculate?start=10:00&end=10:00&next=11:10&finish=11:40"
            if STUDIO
            else "/calculate?start=2026-02-29&days=1"
        )
        fail = q("B", status=422, route=bad)
        assert fail["status"] == 422
        q("A", user=fields()["owner"], status=403, route=path)
        raw = fields()
        user = raw["owner"]
        k = q("A", "send", user=user, **raw)["caseId"]
        apply(q, "B", "revise", k, note="Проверьте")
        a = get(q, k)
        check(
            "R20",
            [a["version"], a["allowed"], get(q, k, "A", user)["allowed"]],
            [2, [], ["edit"] if STUDIO else ["edit", "withdraw"]],
            "Ограничение действий после возврата на правку",
        )
        save("isolated", LOG)


if __name__ == "__main__":
    run()
