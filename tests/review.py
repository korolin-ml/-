from support import *
import re, os
from concurrent.futures import ThreadPoolExecutor

os.environ["PYTHONUTF8"] = "1"


def execute(args, commands=""):
    p = subprocess.run(
        [sys.executable, "-B", *args],
        cwd=HOME,
        text=True,
        input=commands,
        capture_output=True,
        encoding="utf-8",
        timeout=25,
    )
    return dict(
        code=p.returncode,
        output=(p.stdout + p.stderr)
        .replace(str(HOME), "PROJECT")
        .replace(str(Path(sys.base_prefix)), "PYTHON"),
    )


def regression():
    file = "tests/defect.py"
    source = (HOME / file).read_text("utf-8").splitlines()
    marker = "blocked =" if STUDIO else "counted ="
    stop = next(n for n, v in enumerate(source, 1) if marker in v)
    original = execute([file])
    bad = execute([file, "--defect"])
    expr = (
        "(limits, gap, gap <= 10, gap < 10)"
        if STUDIO
        else "(start,days,calendar.isoformat(),d.isoformat(),left)"
    )
    pdb = execute(
        ["-m", "pdb", file, "--defect"],
        f"b {stop}\nc\np {expr}\nn\np "
        + ("blocked" if STUDIO else "counted.isoformat()")
        + "\nc\nq\n",
    )
    fixed = execute([file])
    optimized = execute(["-O", file])
    assert "AssertionError" in bad["output"] and "FAILED" in bad["output"]
    assert "True, False" in pdb["output"] if STUDIO else "2026-04-09" in pdb["output"]
    check(
        "R12",
        [x["code"] for x in [original, bad, fixed]],
        [0, 1, 0],
        "Ф-26: исправная функция, дефект, повтор после исправления",
    )
    result = lambda r: re.search("Результат: (.*)", r["output"]).group(1).strip()
    check(
        "R13",
        [
            result(fixed) == result(optimized),
            "Контрольный вход" in fixed["output"],
            "Контрольный вход" in optimized["output"],
            optimized["code"],
        ],
        [True, True, False, 0],
        "Проверка __debug__ и обычной сборки с -O",
    )
    trace = pdb["output"].split("(Pdb) q")[0].split("Traceback")[0]
    save(
        "debug",
        dict(
            baseline=original,
            defect=bad,
            debugger=trace,
            breakpoint=stop,
            corrected=fixed,
            optimized=optimized,
        ),
    )
    print(trace[:730])


def races(root):
    with live(root / "race.db", 2) as q:

        def race(i):
            try:
                if STUDIO:
                    return q("B", "book", **fields("M7" if i else "M8"))["caseId"]
                return q("B", "issue", owner="U1" if i else "U2", copy="K10", days=7)[
                    "caseId"
                ]
            except AssertionError as e:
                if e.args[0][2] == 409:
                    return 0
                raise

        with ThreadPoolExecutor(2) as pool:
            rs = list(pool.map(race, [0, 1]))
        check(
            "R14",
            [sorted(rs), len(q()["cases"]), len(q()["events"])],
            [[0, 1], 1, 2],
            "Два параллельных запроса на один ресурс",
        )
    with live(root / "repeat.db", 2) as q:

        def deliver(i):
            return q(
                "A", "send", commandId="one-same", user=fields()["owner"], **fields()
            )

        with ThreadPoolExecutor(5) as pool:
            rows = list(pool.map(deliver, range(5)))
        check(
            "R15",
            [len(set(json.dumps(z, sort_keys=True) for z in rows)), len(q()["events"])],
            [1, 1],
            "Пять одновременных доставок одной команды",
        )
        first = q("S", "approve", caseId=1, version=1, route="/preview")
        assert get(q, 1)["state"] == "sent"
        if STUDIO:
            q("B", "book", **fields("M8"))
        else:
            q("B", "issue", owner="U1", copy="K01", days=1)
        answer = q("S", "approve", 409, caseId=1, version=1, serial=first["serial"])
        check(
            "R16",
            [answer["status"], get(q, 1)["state"]],
            [409, "sent"],
            "Изменение данных между расчётом и записью",
        )
    with live(root / "boundary.db", 2) as q:
        if STUDIO:
            v = q("B", "book", **fields())
            apply(
                q,
                "B",
                "adjust",
                v["caseId"],
                session=1,
                day="2027-04-05",
                start="10:00",
                end="11:00",
            )
            q("B", "book", 409, **fields())
            apply(q, "B", "cancel", 1, session=1)
            q("B", "book", **fields())
            check(
                "R17",
                len([s for s in q()["sessions"] if s["state"] == "booked"]),
                1,
                "Редактирование исключает только собственный интервал",
            )
            q("S", "clock", day="2027-04-05", minute=601)
            apply(
                q,
                "B",
                "adjust",
                2,
                session=2,
                day="2027-04-06",
                start="12:00",
                end="13:00",
                status=409,
            )
            check("R18", get(q, 2)["version"], 2, "После начала перенос запрещён")
        else:
            u = "U2"
            args = fields()
            q("A", "send", user=u, **args)
            q("A", "send", 409, user=u, **args)
            q("A", "send", user="U3", **fields("U3"))
            apply(q, "S", "approve", 1)
            apply(q, "S", "approve", 2)
            personal = q("A", user=u)
            check(
                "R17",
                [len(personal["cases"]), len(personal["holds"]), personal["events"]],
                [1, 1, []],
                "У читателя нет чужих заявок и внутреннего журнала",
            )
            q("S", "limit", reader=u, limit=1)
            q("B", "issue", owner=u, copy="K10", days=1)
            apply(q, "B", "collect", 1, status=409)
            check(
                "R18",
                [get(q, 1)["state"], q()["holds"][0]["copy"]],
                ["reserved", "K01"],
                "Отказ по лимиту не снимает резерв",
            )


if __name__ == "__main__":
    regression()
    with tempfile.TemporaryDirectory() as d:
        races(Path(d))
    save("review", LOG)
