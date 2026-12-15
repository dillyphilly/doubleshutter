"""
Double Shutter - "Shut the Super Box!"
...
@author Dylan Phillips
"""

import random

import questionary


class DoubleShutter:
    """
    "Shut the Box!"
    """

    def __init__(self):
        self.ds = [list(range(1, 10)), list(range(9, 0, -1))]
        self.i = 0
        self.roll = 0
        self.res = None

    def run(self):
        while self.res is None:
            self.i += 1
            print(self)
            self.turn()
        if self.res == 0:
            print("YOU SHUT THE BOX!! 🥇")
        else:
            print(f"GAME OVER 😞... you scored {self.res:,}!")

    def turn(self):
        self.roll_dice()
        num_options = self._number_options()
        if num_options:
            self.shut_numbers(num_options)
            if self._score() == 0:
                self.res = 0
        else:
            self.res = self._score()

    def roll_dice(self):
        num_dice = 2 if self._sum() > 6 else 1
        _ = input(f"Roll {num_dice} {"dice" if num_dice > 1 else "di"}. (Press enter)")
        self.roll = sum([random.randint(1, 6) for _ in range(num_dice)])
        print(f"You rolled {self.roll}")

    def shut_numbers(self, num_options: dict[str, list[tuple[int, int]]]):
        choice = questionary.select(
            "What number(s) would you like to shut?",
            choices=num_options,
        ).ask()
        shut_nums = num_options[choice]
        for row, idx in shut_nums:
            self.ds[row][idx] = 0

    def _number_options(self) -> dict[str, list[tuple[int, int]]]:
        options = self._find_combinations(self._visible(), self.roll)
        num_options = {}
        for num_set in options:
            num_keys = []
            num_vals = []
            for row, n in num_set:
                if row == 0:
                    num_keys.append(f"Bot {n}")
                    num_vals.append((0, n-1))
                if row == 1:
                    num_keys.append(f"Top {n}")
                    num_vals.append((1, 9-n))
            num_options[str(num_keys)] = num_vals
        return num_options

    def _visible(self) -> list[list[int]]:
        return [
            [max(0, self.ds[0][i]) for i in range(9)],
            [self.ds[1][i] if self.ds[1][i] > 0 and not self.ds[0][i] else 0 for i in range(9)],
        ]

    def _sum(self) -> int:
        return sum(sum(row) for row in self._visible())

    def _score(self) -> int:
        visible = self._visible()
        digits = "".join(
            str(visible[0][i] + visible[1][i])
            for i in range(9)
            if visible[0][i] or visible[1][i]
        )
        return int(digits) if digits else 0

    def __str__(self) -> str:
        return (
            f"\nTurn {self.i}:\n\n"
            f"\tTop {[self.ds[1][i] if not self.ds[0][i] else 0 for i in range(9)]}\n"
            f"\tBot {[self.ds[0][i] if self.ds[0][i] else 0 for i in range(9)]}\n\n"
        )

    @staticmethod
    def _find_combinations(arrays, target):
        results = []

        # Flatten into (array_idx, element_idx, value) so we never lose track of origin
        items = [
            (arr_idx, elem_idx, val)
            for arr_idx, arr in enumerate(arrays)
            for elem_idx, val in enumerate(arr)
            if val > 0
        ]

        # Sort by value (index 2 of the tuple) to allow early breaking
        items.sort(key=lambda x: x[2])

        def backtrack(start_index, current_combo, remaining):
            if remaining == 0:
                results.append(list(current_combo))
                return

            for i in range(start_index, len(items)):
                arr_idx, _, val = items[i]

                # Since items are sorted by value, no subsequent item will fit
                if val > remaining:
                    break

                # Appending (array_idx, val) to match your example output
                current_combo.append((arr_idx, val))
                backtrack(i + 1, current_combo, remaining - val)
                current_combo.pop()

        backtrack(0, [], target)
        return results

if __name__ == "__main__":
    game = DoubleShutter()
    game.run()
