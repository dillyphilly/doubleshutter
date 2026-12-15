"""
Double Shutter game engine - pure logic, no I/O.

@author Dylan Phillips
"""

import random
from dataclasses import dataclass
from enum import IntEnum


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
    """Two rows of tiles; a top tile is revealed once the bottom tile below it is shut."""

    BOARD_SIZE = 9
    SINGLE_DIE_THRESHOLD = 6

    def __init__(self) -> None:
        # Row 0 (Bottom): 1..9 | Row 1 (Top): 9..1
        self.board: list[list[int]] = [
            list(range(1, self.BOARD_SIZE + 1)),
            list(range(self.BOARD_SIZE, 0, -1)),
        ]
        self.turn_count: int = 0
        self.dice: list[int] = []
        self.final_score: int | None = None

    # ------------------------------------------------------------------ state

    @property
    def current_roll(self) -> int:
        return sum(self.dice)

    @property
    def awaiting_move(self) -> bool:
        """True once dice are rolled and a legal move is still to be made."""
        return bool(self.dice) and self.final_score is None

    @property
    def is_over(self) -> bool:
        return self.final_score is not None

    @property
    def won(self) -> bool:
        return self.final_score == 0

    @property
    def dice_to_roll(self) -> int:
        return 2 if self.visible_sum() > self.SINGLE_DIE_THRESHOLD else 1

    # ---------------------------------------------------------------- actions

    def roll(self) -> list[int]:
        """Roll the dice. Ends the game if no combination matches the roll."""
        if self.is_over or self.dice:
            raise RuntimeError("Cannot roll right now.")
        self.turn_count += 1
        self.dice = [random.randint(1, 6) for _ in range(self.dice_to_roll)]
        if not self.move_options():
            self.final_score = self.score()
        return self.dice

    def shut(self, tiles: list[TileMove]) -> None:
        """Shut the given tiles; they must be a valid combination for the current roll."""
        if not self.awaiting_move:
            raise RuntimeError("No move is pending.")
        chosen = {(t.row, t.index) for t in tiles}
        if not any({(t.row, t.index) for t in c} == chosen for c in self.move_options()):
            raise ValueError("Tiles are not a valid combination for this roll.")
        for t in tiles:
            self.board[t.row][t.index] = 0
        self.dice = []
        if self.score() == 0:
            self.final_score = 0

    # ---------------------------------------------------------------- queries

    def visible_board(self) -> list[list[int]]:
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

    def visible_sum(self) -> int:
        return sum(sum(row) for row in self.visible_board())

    def score(self) -> int:
        """Concatenate remaining visible tile values left-to-right into an integer."""
        visible = self.visible_board()
        digits = "".join(
            str(bot + top)
            for bot, top in zip(visible[Row.BOTTOM], visible[Row.TOP])
            if bot or top
        )
        return int(digits) if digits else 0

    def move_options(self) -> list[list[TileMove]]:
        """All valid tile combinations matching the current roll."""
        return self._find_combinations(self.visible_board(), self.current_roll)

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
