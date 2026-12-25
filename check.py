from pathlib import Path
import sys, json, subprocess, os, argparse
from collections import Counter

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "runs"
MANDATORY = {
    f"{letter}{i:02}"
    for letter, total in [("M", 10), ("I", 10), ("U", 6), ("E", 4)]
    for i in range(1, total + 1)
}


def read(name):
    return json.loads((OUT / (name + ".json")).read_text("utf-8"))


def collect(v1=False, api=False):
    items = {}

    def add(dataset, where):
        for key, entry in dataset.items():
            if key in items:
                raise RuntimeError("Повтор проверки " + key)
            if entry["факт"] != entry["ожидание"] or entry["статус"] != "Пройдено":
                raise RuntimeError("Расхождение " + key)
            items[key] = dict(entry, source=where)

    for segment in (
        ["v1"] if v1 else ["v1", "rules", "integration", "domain", "isolated", "review"]
    ):
        add(read(segment), segment + ".json")
    if not api:
        flows = ["v1-start", "v1direct-start"]
        if not v1:
            flows += [
                "walk-start",
                "files-start",
                "offline-save",
                "offline-reopen",
                "clash-start",
                "subject-start",
                "bulk-start",
                "migrate-start",
                "edges-start",
                "extra-start",
                "inspect-start",
                "k4-before",
                "k4-after",
            ]
        for mode in flows:
            data = read("ui-" + mode)
            if data["issues"]:
                raise RuntimeError(data["issues"])
            add(data["checks"], "ui-" + mode + ".json")
    if not (v1 or api):
        missing = MANDATORY - set(items)
        if missing:
            raise RuntimeError("Не проведены проверки: " + str(missing))
        assert all(f"R{i:02}" in items for i in range(1, 24))
        assert len(list((OUT / "screens").glob("[ABC][1-4].png"))) == 12
        assert read("efficiency")["equal"] == 500
        assert all(f"P{i:02}" in items for i in [1, 2, 3, 4, 5, 6, 11])
    result = {
        "version": "V1" if v1 else "V2",
        "kind": "python" if api else "full",
        "total": len(items),
        "mandatory": len(MANDATORY.intersection(items)),
        "checks": dict(sorted(items.items())),
        "groups": dict(Counter(k[0] for k in items)),
    }
    name = "v1-results" if v1 else "api-results" if api else "results"
    (OUT / (name + ".json")).write_text(
        json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        "Проверено:",
        len(items),
        "в том числе из обязательного набора:",
        result["mandatory"],
        result["groups"],
    )
    return result


def main():
    if not __debug__:
        raise SystemExit("Запустите тестовый набор без -O")
    p = argparse.ArgumentParser(
        description="Проверки в изолированных каталогах; протоколы пишутся в runs/"
    )
    p.add_argument("--v1", action="store_true")
    p.add_argument("--api", action="store_true")
    a = p.parse_args()
    os.environ["PYTHONUTF8"] = "1"
    os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
    v1 = a.v1 or not (ROOT / "V2").exists()
    steps = (
        ["v1"]
        if v1
        else [
            "v1",
            "new_rules",
            "integration",
            "subject",
            "isolated",
            "review",
            "performance",
            "generate",
        ]
    )
    if not a.api:
        steps += ["browser"]
    OUT.mkdir(exist_ok=True)
    target = OUT / (
        "v1-results.json" if v1 else "api-results.json" if a.api else "results.json"
    )
    target.unlink(missing_ok=True)
    for step in steps:
        cmd = [sys.executable, "-B", str(ROOT / "tests" / (step + ".py"))]
        if v1 and step == "browser":
            cmd += ["v1", "v1direct"]
        subprocess.run(cmd, cwd=ROOT, check=True)
    collect(v1, a.api)


if __name__ == "__main__":
    main()
