import sys

from .rules import RulesError
from .site import build


def main():
    try:
        result = build()
    except RulesError as exc:
        print("Data files in data/ have problems:", *(f"  {problem}" for problem in exc.problems), sep="\n", file=sys.stderr)
        return 1
    print(f"Built {result.pages} pages and {result.items} items into {result.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
