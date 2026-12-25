from pathlib import Path
import sys, json, sqlite3, shutil, tempfile, subprocess, time, urllib.request, urllib.error, uuid, socket, contextlib, platform

HOME = Path(__file__).resolve().parents[1]
STUDIO = "01" == "01"
PORT = 8210
OUT = HOME / "runs"
OUT.mkdir(exist_ok=True)
LOG = {}


def save(name, value):
    (OUT / (name + ".json")).write_text(
        json.dumps(value, ensure_ascii=False, indent=2, default=str), encoding="utf-8"
    )


def check(key, actual, expected, subject, stage="V2"):
    if actual != expected:
        raise AssertionError((key, subject, actual, expected))
    if key in LOG:
        raise KeyError(key)
    LOG[key] = {
        "сценарий": subject,
        "версия": stage,
        "ожидание": expected,
        "факт": actual,
        "статус": "Пройдено",
    }
    print(key, "OK", subject, flush=True)


def ask(base, role="S", action=None, status=200, *, user="", route=None, **data):
    if action:
        data.setdefault("commandId", uuid.uuid4().hex)
    body = json.dumps(dict(action=action, **data)).encode() if action else None
    headers = {"X-Profile": role, "X-User": user, "Content-Type": "application/json"}
    req = urllib.request.Request(
        base + (route or ("/command" if action else "/state")),
        data=body,
        headers=headers,
    )
    try:
        r = urllib.request.urlopen(req, timeout=8)
    except urllib.error.HTTPError as e:
        r = e
    with r:
        content = r.read().decode("utf-8-sig")
        res = (
            content
            if "text/csv" in r.headers.get("Content-Type", "")
            else json.loads(content)
        )
        if r.status != status:
            raise AssertionError((action, status, r.status, data, res))
        return res


@contextlib.contextmanager
def live(file, rev=1, port=0, mode="sample"):
    if not port:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
    base = "http://127.0.0.1:" + str(port)
    proc = subprocess.Popen(
        [
            sys.executable,
            "-B",
            f"V{rev}/API/server.py",
            str(file),
            "--port",
            str(port),
            "--seed",
            mode,
            "--test",
        ],
        cwd=HOME,
        stdout=subprocess.DEVNULL,
    )
    try:
        for _ in range(150):
            if proc.poll() is not None:
                raise RuntimeError("Сервис не запустился")
            try:
                if ask(base, route="/health")["version"] == rev:
                    break
            except OSError:
                time.sleep(0.03)
        else:
            raise TimeoutError(base)
        yield lambda *args, **kw: ask(base, *args, **kw)
    finally:
        if proc.poll() is None:
            proc.terminate()
        proc.wait(timeout=5)


def fields(user=None):
    if STUDIO:
        return dict(
            owner=user or "M7",
            room="X",
            items=[dict(day="2027-04-05", start="10:00", end="11:00")],
            needs=["K1"],
        )
    return dict(owner=user or "U2", book="B1", until="2026-04-14", point="Центральный")


def get(q, k, role="S", user=""):
    return next(c for c in q(role, user=user)["cases"] if c["id"] == k)


def apply(q, role, action, k, **params):
    params.setdefault("version", get(q, k)["version"])
    return q(role, action, caseId=k, **params)
