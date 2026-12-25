from support import *
import random, statistics, timeit

sys.path.insert(0, str(HOME / "V2" / "API"))
from rules import slots, stamp, distance


def previous(opens, closes, duration, busy, after=-1):
    starts = []
    for m in range(opens, closes - duration + 1, 15):
        if m <= after:
            continue
        if all(distance(a, b, m, m + duration) >= 10 for a, b in busy):
            starts.append(stamp(m))
        if len(starts) == 3:
            break
    return starts


rng = random.Random(1)
for i in range(500):
    busy = [
        (m, m + rng.randrange(1, 90))
        for m in rng.sample(range(450, 1250), rng.randrange(0, 30))
    ]
    args = (480, 1260, rng.randrange(10, 140), busy, rng.choice([-1, 566, 733]))
    assert previous(*args) == slots(*args), args

target = (450, 1320, 30, [(i, i + 5) for i in range(450, 1215, 15)])
assert previous(*target) == slots(*target)


def sample(fn):
    return [
        round(t * 1000, 3)
        for t in timeit.repeat(lambda: fn(*target), number=800, repeat=7)
    ]


old = sample(previous)
new = sample(slots)
save(
    "efficiency",
    dict(
        seed=1,
        before=old,
        after=new,
        old_median=statistics.median(old),
        new_median=statistics.median(new),
        result=slots(*target),
        runs=800,
        size=len(target[-1]),
        equal=500,
    ),
)
print(
    "Контроль",
    slots(*target),
    "Медианы, мс:",
    statistics.median(old),
    statistics.median(new),
)
