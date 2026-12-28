CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT UNIQUE, -- Google's permanent id for the person; their email can change
  email TEXT NOT NULL,
  created INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, -- SHA-256, so the database alone can't sign anyone in
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_by_user ON sessions(user_id);
CREATE INDEX sessions_by_expiry ON sessions(expires);

CREATE TABLE games (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, -- always grows, so a device can ask for what it hasn't seen
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  training INTEGER NOT NULL,
  data TEXT NOT NULL, -- the saved game, as described in docs/stats.js
  UNIQUE (user_id, game_id)
);
CREATE INDEX games_to_sync ON games(user_id, seq);
