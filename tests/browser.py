from support import *
import os
import contextlib


@contextlib.contextmanager
def clients(root, base):
    tasks = []
    try:
        for n, a in enumerate("ABC", 1):
            p = subprocess.Popen(
                [sys.executable, "-B", str(root / "launch.py"), a, "--base", str(base)],
                cwd=HOME,
                stdout=subprocess.DEVNULL,
            )
            tasks.append(p)
            for _ in range(120):
                if p.poll() is not None:
                    raise RuntimeError("Окно не запущено: " + a)
                try:
                    with urllib.request.urlopen(
                        f"http://127.0.0.1:{base + n}/", timeout=0.4
                    ) as r:
                        if r.status == 200:
                            break
                except OSError:
                    time.sleep(0.03)
            else:
                raise TimeoutError(a)
        yield
    finally:
        for t in tasks:
            if t.poll() is None:
                t.terminate()
            t.wait(timeout=4)


def scenario(mode):
    rev = 1 if mode.startswith("v1") else 2
    base = int(os.getenv("LAB_PORT", str(PORT + 1000)))
    with tempfile.TemporaryDirectory() as work, contextlib.ExitStack() as stack:
        wd = Path(work)
        db = wd / "trial.sqlite"
        if mode == "bulk":
            shutil.copyfile(OUT / "bulk.sqlite", db)
        if mode == "migrate":
            shutil.copyfile(OUT / "V1.sqlite", db)
        script = HOME / "tests" / "browser.cjs"

        def launch(step):
            subprocess.run(
                ["node", script, mode, str(base), str(wd), step],
                check=True,
                cwd=HOME,
                timeout=140,
            )

        if mode == "k4":
            for stage in ["before", "after"]:
                temp = wd / stage
                temp.mkdir()
                db = temp / "exercise.sqlite"
                shutil.copytree(
                    HOME / "V2",
                    temp / "V2",
                    ignore=shutil.ignore_patterns("build", "__pycache__"),
                )
                shutil.copyfile(HOME / "K4" / stage / "app.js", temp / "V2/B/app.js")
                wd = temp
                with clients(temp / "V2", base), live(db, 2, base) as q:
                    launch(stage)
                wd = temp.parent
            return
        stack.enter_context(clients(HOME / f"V{rev}", base))
        if mode == "offline":
            launch("save")
        q = stack.enter_context(
            live(db, rev, base, "empty" if mode == "files" else "sample")
        )
        launch("reopen" if mode == "offline" else "start")
        save(mode + "-state", q())
        print("UI OK", mode)


if __name__ == "__main__":
    for name in sys.argv[1:] or [
        "v1",
        "v1direct",
        "walk",
        "files",
        "offline",
        "clash",
        "subject",
        "bulk",
        "migrate",
        "edges",
        "extra",
        "k4",
        "inspect",
    ]:
        scenario(name)
