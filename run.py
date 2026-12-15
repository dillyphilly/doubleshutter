"""
Double Shutter - "Shut the Super Box!"
...
@author Dylan Phillips
"""

import random
from dataclasses import dataclass
from enum import IntEnum

import questionary


class Row(IntEnum):
    """Represents the bottom and top rows of tiles on the board."""
    BOTTOM = 0
    TOP = 1


@dataclass(frozen=True)
class TileMove:
    """Represents a single playable tile on the board."""
    row: Row
    index: int
    value: int

    @property
    def label(self) -> str:
        prefix = "Bot" if self.row == Row.BOTTOM else "Top"
        return f"{prefix} {self.value}"


class DoubleShutter:
    """
    "Shut the Box!"
    """

    BOARD_SIZE = 9
    SINGLE_DIE_THRESHOLD = 6

    def __init__(self) -> None:
        # Row 0 (Bottom): 1..9 | Row 1 (Top): 9..1
        self.board: list[list[int]] = [
            list(range(1, self.BOARD_SIZE + 1)),
            list(range(self.BOARD_SIZE, 0, -1)),
        ]
        self.turn_count: int = 0
        self.current_roll: int = 0
        self.final_score: int | None = None

    def run(self) -> None:
        """Execute the main game loop until the box is shut or no moves remain."""
        while self.final_score is None:
            self.turn_count += 1
            print(self)
            self.play_turn()

        if self.final_score == 0:
            print("YOU SHUT THE BOX!! 🥇")
        else:
            print(f"GAME OVER 😞... you scored {self.final_score:,}!")

    def play_turn(self) -> None:
        """Roll the dice, prompt for valid tile combinations, or end the game."""
        self.roll_dice()
        move_options = self._get_move_options()

        if move_options:
            self.shut_tiles(move_options)
            if self._calculate_score() == 0:
                self.final_score = 0
        else:
            self.final_score = self._calculate_score()

    def roll_dice(self) -> None:
        """Determine dice count based on visible sum and roll."""
        num_dice = 2 if self._visible_sum() > self.SINGLE_DIE_THRESHOLD else 1
        noun = "dice" if num_dice > 1 else "di"
        input(f"Roll {num_dice} {noun}. (Press enter)")

        self.current_roll = sum(random.randint(1, 6) for _ in range(num_dice))
        print(f"You rolled {self.current_roll}")

    def shut_tiles(self, move_options: dict[str, list[TileMove]]) -> None:
        """Prompt the user to select a combination and shut those tiles."""
        choice = questionary.select(
            "What number(s) would you like to shut?",
            choices=list(move_options.keys()),
        ).ask()

        # Gracefully exit if the user cancels the interactive prompt (e.g., Ctrl+C)
        if choice is None:
            raise KeyboardInterrupt("Game aborted by user.")

        for move in move_options[choice]:
            self.board[move.row][move.index] = 0

    def _get_visible_board(self) -> list[list[int]]:
        """
        Return a 2D representation of currently playable tiles.
        A top tile is only visible/playable once the bottom tile in its column is shut (0).
        """
        bottom_visible = [max(0, val) for val in self.board[Row.BOTTOM]]
        top_visible = [
            top_val if top_val > 0 and bot_val == 0 else 0
            for bot_val, top_val in zip(self.board[Row.BOTTOM], self.board[Row.TOP])
        ]
        return [bottom_visible, top_visible]

    def _visible_sum(self) -> int:
        """Return the sum of all currently visible tiles."""
        return sum(sum(row) for row in self._get_visible_board())

    def _calculate_score(self) -> int:
        """Concatenate remaining visible tile values left-to-right into an integer."""
        visible = self._get_visible_board()
        digits = "".join(
            str(bot + top)
            for bot, top in zip(visible[Row.BOTTOM], visible[Row.TOP])
            if bot or top
        )
        return int(digits) if digits else 0

    def _get_move_options(self) -> dict[str, list[TileMove]]:
        """Find all valid tile combinations matching the current roll."""
        combinations = self._find_combinations(
            self._get_visible_board(), self.current_roll
        )
        return {
            str([move.label for move in combo]): combo
            for combo in combinations
        }

    def __str__(self) -> str:
        visible = self._get_visible_board()
        return (
            f"\nTurn {self.turn_count}:\n\n"
            f"\tTop {visible[Row.TOP]}\n"
            f"\tBot {visible[Row.BOTTOM]}\n\n"
        )

    @staticmethod
    def _find_combinations(
        board: list[list[int]], target: int
    ) -> list[list[TileMove]]:
        """Find all combinations of visible tiles that sum to the target roll."""
        results: list[list[TileMove]] = []

        available_tiles = [
            TileMove(row=Row(row_idx), index=col_idx, value=val)
            for row_idx, row in enumerate(board)
            for col_idx, val in enumerate(row)
            if val > 0
        ]
        available_tiles.sort(key=lambda tile: tile.value)

        def backtrack(
            start_index: int, current_combo: list[TileMove], remaining: int
        ) -> None:
            if remaining == 0:
                results.append(list(current_combo))
                return

            for i in range(start_index, len(available_tiles)):
                tile = available_tiles[i]
                if tile.value > remaining:
                    break

                current_combo.append(tile)
                backtrack(i + 1, current_combo, remaining - tile.value)
                current_combo.pop()

        backtrack(0, [], target)
        return results


if __name__ == "__main__":
    game = DoubleShutter()
    game.run()
