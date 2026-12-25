import re


def minute(t):
    if not isinstance(t, str) or not re.fullmatch(
        r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", t
    ):
        raise ValueError("ожидается время ЧЧ:ММ")
    return int(t[:2]) * 60 + int(t[-2:])


def stamp(n):
    return f"{n // 60:02}:{n % 60:02}"


def distance(a, b, c, d):
    return max(c - b, a - d)


def calculate(start, end, other_start, other_end):
    a, b, c, d = map(minute, (start, end, other_start, other_end))
    if a >= b or c >= d:
        raise ValueError("неверный интервал")
    gap = distance(a, b, c, d)
    blocked = gap < 10
    if __debug__ and __name__ == "__main__":
        print("Зазор:", gap)
    return dict(result="Занято" if blocked else "Свободно", blocked=blocked, gap=gap)


def slots(opens, closes, duration, busy, after=-1):
    if not 0 <= opens < closes < 1440 or type(duration) != int or duration <= 0:
        raise ValueError("неверная длительность или границы")
    starts = []
    ordered = sorted(busy)
    cursor = 0
    for start in range(opens, closes - duration + 1, 15):
        if start <= after:
            continue
        # Отрезок, закончившийся до старта с запасом, больше не помешает.
        while cursor < len(ordered) and ordered[cursor][1] + 10 <= start:
            cursor += 1
        if cursor == len(ordered) or start + duration + 10 <= ordered[cursor][0]:
            starts.append(stamp(start))
        if len(starts) == 3:
            break
    return starts
