from support import *

sys.path.insert(0, str(HOME / "V1" / "API"))
import rules


def first():
    examples = [
        ("M01", ("10:00", "11:00", "11:00", "11:30"), "Свободно"),
        ("M02", ("10:00", "11:00", "09:15", "09:50"), "Свободно"),
        ("M03", ("10:00", "11:00", "12:00", "12:00"), "Отказ: неверный интервал"),
        ("M08", ("10:00", "11:00", "09:30", "11:15"), "Занято"),
    ]
    for key, args, expected in examples:
        try:
            answer = rules.calculate(*args)["result"]
        except ValueError as ex:
            answer = "Отказ: " + str(ex)
        check(key, answer, expected, "; ".join(map(str, args)), "V1")


if __name__ == "__main__":
    first()
    save("first", LOG)
