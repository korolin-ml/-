import re


def minute(t):
    if not isinstance(t, str) or not re.fullmatch(
        r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", t
    ):
        raise ValueError("ожидается время ЧЧ:ММ")
    return int(t[:2]) * 60 + int(t[-2:])


def stamp(n):
    return f"{n // 60:02}:{n % 60:02}"


def calculate(start, end, other_start, other_end):
    a, b, c, d = map(minute, (start, end, other_start, other_end))
    if a >= b or c >= d:
        raise ValueError("неверный интервал")
    gap = max(c - b, a - d)
    blocked = gap < 0
    if __debug__ and __name__ == "__main__":
        print("Интервалы в минутах:", a, b, c, d)
    return dict(result="Занято" if blocked else "Свободно", blocked=blocked, gap=gap)
