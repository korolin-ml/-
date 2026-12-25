from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "V2" / "API"))
from rules import calculate, minute, distance

INPUT = ("10:00", "11:00", "11:10", "12:00")
EXPECTED = "Свободно"


def wrong(a, b, c, d):
    limits = tuple(map(minute, (a, b, c, d)))
    gap = distance(*limits)
    blocked = gap <= 10
    return {"result": "Занято" if blocked else "Свободно"}


class Regression(unittest.TestCase):
    def test_limit(self):
        actual = chosen(*INPUT)["result"]
        if __debug__:
            print("Контрольный вход:", INPUT)
        print("Результат:", actual)
        self.assertEqual(actual, EXPECTED)


if __name__ == "__main__":
    chosen = wrong if "--defect" in sys.argv else calculate
    unittest.main(argv=[sys.argv[0]])
