from support import *
import datetime as dt
import random
from unittest.mock import patch
import argparse

sys.path.insert(0, str(HOME / "V2" / "API"))
import server
import domain
from base import bootstrap, conn


# Для равных отметок времени порядок событий проверяется по первичному ключу.
class Calendar(dt.datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2026, 1, 1, 10, 0, 0, tzinfo=tz)


def generate(path, seed, quantity=60):
    if path.exists():
        raise FileExistsError("Для генератора укажите новый файл")
    rng = random.Random(seed)
    bootstrap(path, domain, "sample")
    counter = 0
    with contextlib.closing(conn(path)) as db, patch("base.datetime", Calendar):

        def call(action, **args):
            nonlocal counter
            counter += 1
            cmd = dict(action=action, commandId=f"fixture-{counter:04}", **args)
            return server.process(db, "S", "", cmd, False, False)

        for i in range(quantity):
            if STUDIO:
                day = dt.date(2027, 4, 5) + dt.timedelta(days=i)
                start = rng.randrange(9, 17)
                call(
                    "book",
                    room=rng.choice(["X", "Y"]),
                    owner=rng.choice(["M7", "M8", "M9"]),
                    needs=["K1"],
                    items=[
                        dict(
                            day=day.isoformat(),
                            start="%02d:00" % start,
                            end="%02d:45" % start,
                        )
                    ],
                )
            else:
                loan = call(
                    "issue",
                    owner=rng.choice(["U1", "U2", "U3", "U4"]),
                    copy=rng.choice(["K01", "K02", "K10", "K11"]),
                    days=rng.randrange(1, 21),
                )
                call(
                    "return",
                    caseId=loan["caseId"],
                    version=loan["version"],
                    loan=loan["loan"],
                )
        rows = [tuple(r) for r in db.execute("SELECT * FROM event ORDER BY id")]
        assert len(rows) >= 100
        return rows


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--seed", type=int, default=int("01"))
    p.add_argument("--output", type=Path)
    a = p.parse_args()
    dest = a.output or OUT / "bulk.sqlite"
    if not a.output and dest.exists():
        dest.unlink()
    sample = generate(dest, a.seed)
    with tempfile.TemporaryDirectory() as d:
        second = generate(Path(d) / "B.sqlite", a.seed)
        assert sample == second
    save(
        "generator",
        dict(
            seed=a.seed,
            events=len(sample),
            cases=len({x[4] for x in sample}),
            environment=platform.system() + " " + platform.release(),
            python=platform.python_version(),
            sqlite=sqlite3.sqlite_version,
        ),
    )
    print("Проверено полное совпадение двух учебных наборов:", len(sample), "событий")
