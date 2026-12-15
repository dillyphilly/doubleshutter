"""
Double Shutter - "Shut the Super Box!"  (Qt GUI)

Roll the dice, then click tiles that add up to your roll. Shutting a bottom tile
reveals the top tile in its column. Shut every tile to win; otherwise your score
is the remaining visible tiles read left-to-right as one number (lower is better).

@author Dylan Phillips
"""

import sys

from PySide6.QtCore import Qt
from PySide6.QtGui import QFont
from PySide6.QtWidgets import (
    QApplication,
    QGridLayout,
    QHBoxLayout,
    QLabel,
    QMessageBox,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

from game import DoubleShutter, Row, TileMove

DIE_FACES = "⚀⚁⚂⚃⚄⚅"

STYLE = """
QWidget { background: #1f2430; color: #e8e6e3; font-size: 14px; }
QLabel#title { font-size: 26px; font-weight: bold; color: #f2c14e; }
QLabel#status { font-size: 16px; }
QLabel#dice { font-size: 64px; }
QLabel#rowlabel { color: #8a93a6; font-weight: bold; }
QPushButton#tile { font-size: 26px; font-weight: bold; border-radius: 8px;
    min-width: 62px; min-height: 76px; background: #3b4a6b; color: white; }
QPushButton#tile:hover:enabled { background: #4d6091; }
QPushButton#tile[state="selected"] { background: #f2c14e; color: #1f2430; }
QPushButton#tile[state="blocked"] { background: #313a52; color: #6b7690; }
QPushButton#tile[state="shut"], QPushButton#tile[state="hidden"] {
    background: #181c26; color: #181c26; border: 1px dashed #2c3345; }
QPushButton#tile[state="hidden"] { border: none; background: transparent; }
QPushButton#action { font-size: 16px; font-weight: bold; padding: 10px 28px;
    border-radius: 8px; background: #2e8b57; color: white; }
QPushButton#action:disabled { background: #2a3040; color: #6b7690; }
QPushButton#newgame { padding: 6px 14px; border-radius: 6px; background: #3b4a6b; }
"""


class GameWindow(QWidget):
    def __init__(self) -> None:
        super().__init__()
        self.setWindowTitle("Double Shutter")
        self.game = DoubleShutter()
        self.selection: list[TileMove] = []
        self._build_ui()
        self._refresh()

    # --------------------------------------------------------------------- UI

    def _build_ui(self) -> None:
        root = QVBoxLayout(self)
        root.setContentsMargins(24, 18, 24, 18)
        root.setSpacing(12)

        title = QLabel("Double Shutter")
        title.setObjectName("title")
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        root.addWidget(title)

        self.status = QLabel()
        self.status.setObjectName("status")
        self.status.setAlignment(Qt.AlignmentFlag.AlignCenter)
        root.addWidget(self.status)

        grid = QGridLayout()
        grid.setSpacing(8)
        self.tiles: list[list[QPushButton]] = [[], []]
        for row in (Row.TOP, Row.BOTTOM):
            label = QLabel("TOP" if row == Row.TOP else "BOT")
            label.setObjectName("rowlabel")
            grid.addWidget(label, 0 if row == Row.TOP else 1, 0)
            for col in range(DoubleShutter.BOARD_SIZE):
                btn = QPushButton()
                btn.setObjectName("tile")
                btn.setCursor(Qt.CursorShape.PointingHandCursor)
                btn.clicked.connect(lambda _=False, r=row, c=col: self._on_tile(r, c))
                self.tiles[row].append(btn)
                grid.addWidget(btn, 0 if row == Row.TOP else 1, col + 1)
        root.addLayout(grid)

        self.dice_label = QLabel()
        self.dice_label.setObjectName("dice")
        self.dice_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.dice_label.setFont(QFont("Apple Symbols", 64))
        root.addWidget(self.dice_label)

        self.hint = QLabel()
        self.hint.setAlignment(Qt.AlignmentFlag.AlignCenter)
        root.addWidget(self.hint)

        buttons = QHBoxLayout()
        buttons.addStretch()
        self.roll_btn = QPushButton("Roll")
        self.roll_btn.setObjectName("action")
        self.roll_btn.clicked.connect(self._on_roll)
        buttons.addWidget(self.roll_btn)
        new_btn = QPushButton("New game")
        new_btn.setObjectName("newgame")
        new_btn.clicked.connect(self._new_game)
        buttons.addWidget(new_btn)
        buttons.addStretch()
        root.addLayout(buttons)

    # ---------------------------------------------------------------- actions

    def _new_game(self) -> None:
        self.game = DoubleShutter()
        self.selection = []
        self._refresh()

    def _on_roll(self) -> None:
        if self.game.is_over:
            return self._new_game()
        if self.game.dice:
            return
        self.selection = []
        self.game.roll()
        self._refresh()
        if self.game.is_over:
            self._announce_end()

    def _on_tile(self, row: Row, col: int) -> None:
        if not self.game.awaiting_move:
            return
        value = self.game.visible_board()[row][col]
        tile = TileMove(Row(row), col, value)
        if tile in self.selection:
            self.selection.remove(tile)
        elif self._can_extend(self.selection + [tile]):
            self.selection.append(tile)
        elif self._can_extend([tile]):  # start a fresh combination
            self.selection = [tile]
        else:
            return

        if self.game.current_roll == sum(t.value for t in self.selection):
            self.game.shut(self.selection)
            self.selection = []
            self._refresh()
            if self.game.is_over:
                self._announce_end()
            return
        self._refresh()

    def _can_extend(self, tiles: list[TileMove]) -> bool:
        """True if some valid combination for this roll contains all given tiles."""
        want = {(t.row, t.index) for t in tiles}
        return any(
            want <= {(t.row, t.index) for t in combo}
            for combo in self.game.move_options()
        )

    def _announce_end(self) -> None:
        if self.game.won:
            text = "🥇 YOU SHUT THE BOX!!"
        else:
            text = f"Game over — you scored {self.game.final_score:,}."
        QMessageBox.information(self, "Double Shutter", text)

    # ---------------------------------------------------------------- display

    def _refresh(self) -> None:
        g = self.game
        visible = g.visible_board()
        selected = {(t.row, t.index) for t in self.selection}

        for row in (Row.BOTTOM, Row.TOP):
            for col, btn in enumerate(self.tiles[row]):
                value = visible[row][col]
                if value:
                    btn.setText(str(value))
                    if (row, col) in selected:
                        state = "selected"
                    elif g.awaiting_move and not self._can_extend(
                        self.selection + [TileMove(Row(row), col, value)]
                    ) and not self._can_extend([TileMove(Row(row), col, value)]):
                        state = "blocked"
                    else:
                        state = "open"
                    btn.setEnabled(g.awaiting_move and state != "blocked")
                else:
                    btn.setText("")
                    btn.setEnabled(False)
                    shut = g.board[row][col] == 0 or row == Row.BOTTOM
                    # A top tile still hidden under its bottom tile is simply absent.
                    state = "shut" if shut else "hidden"
                btn.setProperty("state", state)
                btn.style().unpolish(btn)
                btn.style().polish(btn)

        if g.dice:
            self.dice_label.setText(" ".join(DIE_FACES[d - 1] for d in g.dice))
            picked = sum(t.value for t in self.selection)
            self.hint.setText(
                f"Rolled {g.current_roll} — pick tiles that add up to {g.current_roll}"
                + (f"  (selected {picked})" if picked else "")
            )
        else:
            self.dice_label.setText("")
            if g.is_over:
                self.hint.setText("Press “Play again” for a new game.")
            else:
                n = g.dice_to_roll
                self.hint.setText(f"Roll {n} {'dice' if n > 1 else 'die'}.")

        if g.is_over:
            self.status.setText(
                "🥇 You shut the box!" if g.won else f"Game over — score {g.final_score:,}"
            )
        else:
            self.status.setText(f"Turn {g.turn_count + (0 if g.dice else 1)}   ·   Score if stuck: {g.score():,}")

        self.roll_btn.setText("Play again" if g.is_over else "Roll")
        self.roll_btn.setEnabled(g.is_over or not g.dice)


def main() -> int:
    app = QApplication(sys.argv)
    app.setStyleSheet(STYLE)
    window = GameWindow()
    window.show()
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
