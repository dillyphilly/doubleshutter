ALTER TABLE users ADD COLUMN name TEXT; -- what friends see; chosen by the player, never taken from Google
ALTER TABLE users ADD COLUMN stats TEXT; -- totals friends can compare, as `pack` in docs/stats.js makes them

-- Each friendship is two rows, one from either side.
CREATE TABLE friends (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);
CREATE INDEX friends_by_friend ON friends(friend_id);

CREATE TABLE invites (
  token_hash TEXT PRIMARY KEY, -- SHA-256 of the token in the link
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX invites_by_user ON invites(user_id, expires);
