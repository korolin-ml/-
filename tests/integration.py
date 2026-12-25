from support import *


def replay(d):
    src = OUT / "V1.sqlite"
    dst = d / "working.sqlite"
    shutil.copyfile(src, dst)

    def image(path):
        with contextlib.closing(sqlite3.connect(path)) as con:
            assert con.execute("PRAGMA integrity_check").fetchone() == ("ok",)
            assert not con.execute("PRAGMA foreign_key_check").fetchall()
            tables = [
                "dossier",
                "revision",
                "person",
                "receipt",
                "event",
                "decision",
            ] + (
                ["room", "series", "member", "session"]
                if STUDIO
                else ["book", "copy", "loan", "request"]
            )
            return {
                t: con.execute("SELECT * FROM " + t + " ORDER BY rowid").fetchall()
                for t in tables
            }

    before = image(src)
    owner = fields()["owner"]
    pred = before["dossier"][0]
    values = []
    for i in [1, 2]:
        with live(dst, 2) as q:
            views = [get(q, 1, r, owner) for r in "ABC"]
            assert all(
                x["version"] == pred[3]
                and x["state"] == pred[2]
                and x["owner"] == owner
                and x["rule"] == 1
                for x in views
            )
            values.append([q()["schema"], views[0]["version"], len(q()["events"])])
            assert before == image(dst)
            if i == 2:
                q("A", "send", user=owner, **fields())
                assert len(q()["events"]) == len(before["event"]) + 1
                check(
                    "P11",
                    [get(q, 1)["rule"], get(q, 2)["rule"], len(q()["events"])],
                    [1, 2, len(before["event"]) + 1],
                    "Старый результат в A, B и C и отдельное новое событие",
                )
    check(
        "I03",
        values,
        [[2, pred[3], len(before["event"])]] * 2,
        "Миграция копии V1 два раза без изменения прежних таблиц",
    )
    save("migration", {"before": before, "after": values})
    shutil.copyfile(dst, OUT / "migrated.sqlite")


def files(d):
    data = HOME / "data"
    good = (data / "input.csv").read_text("utf-8")
    bad = (data / "invalid.csv").read_text("utf-8")
    tbl = "rooms" if STUDIO else "copies"
    target = ["X", "Y"] if STUDIO else ["K01", "K02"]
    with live(d / "files.sqlite", 2, mode="empty") as q:
        x = q("B", "import", 403, csv=good, name="input.csv")
        check("I02", x["status"], 403, "Импорт запрещён обычному сотруднику B")
        x = q("S", "import", 422, csv=bad, name="invalid.csv")
        check(
            "I06",
            [x["line"], x["field"], len(q()[tbl])],
            [4, "closes" if STUDIO else "title", 0],
            "Ошибка в строке 4 и атомарный отказ",
        )
        meta = dict(csv=good, name="input.csv")
        preview = q("S", "import", route="/preview", **meta)
        assert preview["added"] == 2 and q()[tbl] == []
        x = q("S", "import", **meta)
        check(
            "I04",
            [x["added"], [z["code"] for z in q()[tbl]]],
            [2, target],
            "Предпросмотр без записи и загрузка двух позиций",
        )
        y = q("S", "import", **meta)
        check("I05", [y["skipped"], y["ids"]], [2, target], "Повтор не создаёт копии")
        badkey = (
            good.replace("Студия 2", "Другой зал")
            if STUDIO
            else good.replace("K02;B1", "K02;B3")
        )
        x = q("S", "import", 409, csv=badkey, name="clash.csv")
        check(
            "P04",
            [x["status"], len(q()[tbl]), len(q()["imports"])],
            [409, 2, 4],
            "Новая строка с занятым ключом, журнал обеих ошибок",
        )
        save("files", q())


def wire(d):
    f = d / "wire.sqlite"
    info = fields()
    user = info["owner"]
    cmd = dict(commandId="cmd-p09", user=user, **info)
    with live(f, 2) as q:
        first = q("A", "send", **cmd)
        k = first["caseId"]
        apply(q, "B", "revise", k, note="Уточните запрос")
    with live(f, 2) as q:
        check(
            "I01",
            [get(q, k)["version"], get(q, k)["state"]],
            [2, "revise"],
            "Повторное открытие базы",
        )
        y = q("A", "send", **cmd)
        check(
            "I08",
            [first == y, len(q()["cases"]), len(q()["events"])],
            [True, 1, 2],
            "Потерянный ответ: повтор команды после перезапуска",
        )
        z = q("A", "send", 409, **dict(cmd, point="Изменено", extra=1))
        check("I09", z["status"], 409, "Ключ занят другим содержимым")
        fail = q("B", "reject", 409, caseId=k, version=1, note="Устарело")
        check(
            "I10",
            [fail["current"]["version"], len(q()["events"])],
            [2, 2],
            "Старая версия отклонена, ответ содержит актуальную",
        )
        other = "M9" if STUDIO else "U3"
        forbidden = q(
            "A", "edit", 403, user=other, caseId=k, version=2, **dict(info, owner=other)
        )
        check(
            "I11",
            [forbidden["status"], len(q("A", user=other)["cases"])],
            [403, 0],
            "Изоляция владельца",
        )
        page = q(route="/list?state=revise&page=1&sort=id")
        assert page["total"] == 1 and page["items"][0]["id"] == k
        save("wire", {"accepted": first, "repeat": y, "conflict": fail, "state": q()})


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as name:
        d = Path(name)
        replay(d)
        files(d)
        wire(d)
        save("integration", LOG)
