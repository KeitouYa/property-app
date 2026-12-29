-- One table, one row: proves the app reads a real database.
CREATE TABLE IF NOT EXISTS app_status (
  id integer PRIMARY KEY CHECK (id = 1),
  message text NOT NULL
);

-- Never overwrites a value that is already there.
INSERT INTO app_status (id, message)
VALUES (1, 'Hello from Postgres')
ON CONFLICT (id) DO NOTHING;
