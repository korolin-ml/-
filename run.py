from pathlib import Path
import sys, subprocess, urllib.request, socket, time, webbrowser, argparse, os, shutil
from contextlib import ExitStack

ROOT = Path(__file__).resolve().parent
PORT = 8210


def stop(p):
    if p.poll() is None:
        p.terminate()
    try:
        p.wait(4)
    except subprocess.TimeoutExpired:
        p.kill()
        p.wait()


def check_free(start):
    with ExitStack() as stack:
        for port in range(start, start + 4):
            sock = stack.enter_context(socket.socket())
            # Как у HTTP-сервера: соединения в TIME_WAIT не мешают перезапуску.
            if os.name == "posix":
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind(("127.0.0.1", port))
                sock.listen(1)
            except OSError:
                raise SystemExit(
                    f"Порт {port} занят. Закройте прошлый запуск или задайте --base."
                ) from None


def main():
    p = argparse.ArgumentParser(
        description="Запуск трёх клиентов и API на этом компьютере. Остановка: Ctrl+C."
    )
    p.add_argument(
        "version",
        choices=[k for k in ("V1", "V2") if (ROOT / k).is_dir()],
        nargs="?",
        default="V2" if (ROOT / "V2").exists() else "V1",
    )
    p.add_argument("--base", type=int, default=PORT)
    p.add_argument("--no-open", action="store_true")
    p.add_argument("--empty", action="store_true")
    p.add_argument("--db", type=Path)
    p.add_argument("--from-v1", action="store_true")
    p.add_argument("--reset", action="store_true")
    a = p.parse_args()
    check_free(a.base)
    home = ROOT / a.version
    db = a.db or ROOT / "local" / (a.version + ".sqlite")
    db.parent.mkdir(exist_ok=True, parents=True)
    if a.reset:
        if a.db:
            raise SystemExit("Сброс разрешён только для стандартной учебной базы")
        if db.exists():
            db.rename(db.with_name(f"{db.stem}-backup-{time.time_ns()}.sqlite"))
    if a.from_v1:
        if a.version != "V2" or db.exists():
            raise SystemExit("Для миграции укажите V2 и новое имя базы")
        shutil.copyfile(ROOT / "evidence" / "V1.sqlite", db)
    urls = [f"http://127.0.0.1:{a.base + i}/" for i in range(4)]
    commands = [
        [
            home / "API" / "server.py",
            db,
            "--seed",
            "empty" if a.empty else "sample",
            "--port",
            str(a.base),
        ]
    ] + [[home / "launch.py", k, "--base", str(a.base)] for k in "ABC"]
    os.environ["PYTHONUTF8"] = "1"
    try:
        with ExitStack() as stack:
            procs = []
            for cmd, url in zip(commands, urls):
                p = subprocess.Popen([sys.executable, "-B", *cmd], cwd=ROOT)
                stack.callback(stop, p)
                procs.append(p)
                for _ in range(150):
                    if p.poll() is not None:
                        raise SystemExit(f"Ошибка запуска {url}")
                    try:
                        with urllib.request.urlopen(
                            url + ("health" if url == urls[0] else ""), timeout=0.5
                        ) as r:
                            if r.status == 200:
                                break
                    except OSError:
                        time.sleep(0.04)
                else:
                    raise SystemExit(f"Нет ответа {url}")
            print("База:", db, "\nОстановка: Ctrl+C", flush=True)
            if not a.no_open:
                for url in urls[1:]:
                    webbrowser.open_new(url)
            while all(p.poll() is None for p in procs):
                time.sleep(0.35)
            raise SystemExit("Один из процессов остановлен")
    except KeyboardInterrupt:
        print("Приложения остановлены.")


if __name__ == "__main__":
    main()
