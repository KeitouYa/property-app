-- Safe to run again: it only adds what is missing.
BEGIN;

-- One table, one row: proves the app reads a real database.
CREATE TABLE IF NOT EXISTS app_status (
  id integer PRIMARY KEY CHECK (id = 1),
  message text NOT NULL
);

-- Never overwrites a value that is already there.
INSERT INTO app_status (id, message)
VALUES (1, 'Hello from Postgres')
ON CONFLICT (id) DO NOTHING;

-- Uploaded files
CREATE TABLE IF NOT EXISTS imports (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  file_name            text NOT NULL,
  file_hash            text NOT NULL,                    -- fingerprint of the file
  status               text NOT NULL CHECK (status IN ('done', 'failed', 'undone')),
  error                text,                             -- why it failed
  row_count            integer NOT NULL DEFAULT 0,
  missing_columns      text[] NOT NULL DEFAULT '{}',
  unrecognized_columns text[] NOT NULL DEFAULT '{}',
  app_version          text,                             -- which version of the rules ran
  imported_at          timestamptz NOT NULL DEFAULT now()
);
-- The same file can only be imported once, but a failed or undone one can be tried again.
CREATE UNIQUE INDEX IF NOT EXISTS one_import_per_file ON imports (file_hash) WHERE status = 'done';

-- Uploaded rows, never changed after they are saved
CREATE TABLE IF NOT EXISTS source_rows (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_id  bigint NOT NULL REFERENCES imports,
  row_number integer NOT NULL,
  raw        jsonb NOT NULL,                             -- as it arrived
  clean      jsonb NOT NULL,                             -- after the rules
  outcome    text NOT NULL CHECK (outcome IN ('ok', 'flag', 'person', 'reject')),
  UNIQUE (import_id, row_number)
);

-- Houses
CREATE TABLE IF NOT EXISTS houses (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_key  text,                                       -- address|unit|city|state, null if incomplete
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS houses_match_key ON houses (match_key);

-- Which rows make up a house. A row is in one house at a time.
CREATE TABLE IF NOT EXISTS house_rows (
  row_id   bigint PRIMARY KEY REFERENCES source_rows,
  house_id bigint NOT NULL REFERENCES houses,
  UNIQUE (house_id, row_id)
);

-- One line per house and field, pointing to the row whose value we use
CREATE TABLE IF NOT EXISTS house_values (
  house_id      bigint NOT NULL REFERENCES houses,
  field         text NOT NULL,
  status        text NOT NULL CHECK (status IN ('agreed', 'filled', 'updated', 'questioned', 'disagree', 'empty', 'person')),
  row_id        bigint,                                  -- the row we picked
  entered_value jsonb,                                   -- only if a person typed a value
  reason        text NOT NULL,
  unused        jsonb NOT NULL DEFAULT '{}',             -- row id -> why we didn't use it
  PRIMARY KEY (house_id, field),
  CHECK (row_id IS NULL OR entered_value IS NULL),
  -- The picked row must belong to this house.
  FOREIGN KEY (house_id, row_id) REFERENCES house_rows (house_id, row_id) DEFERRABLE INITIALLY DEFERRED
);

-- Questions for a person
CREATE TABLE IF NOT EXISTS questions (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_id   bigint NOT NULL REFERENCES imports,        -- the import (or its undo) that raised it
  kind        text NOT NULL CHECK (kind IN ('value', 'missing-unit', 'zip-conflict', 'look-alike')),
  field       text,                                      -- only for a value question
  about       text NOT NULL,                             -- same question = same text, so it isn't asked twice
  reason      text NOT NULL,
  hint        jsonb,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'closed')),
  answer      text CHECK (answer IN ('approve', 'reject', 'edit')),
  answered_by text,
  answered_at timestamptz,
  note        text,
  CHECK ((kind = 'value') = (field IS NOT NULL)),
  CHECK (status <> 'answered' OR (answer IS NOT NULL AND answered_by IS NOT NULL AND answered_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_question ON questions (about) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS question_houses (
  question_id bigint NOT NULL REFERENCES questions,
  house_id    bigint NOT NULL REFERENCES houses,
  PRIMARY KEY (question_id, house_id)
);

-- Change history, only ever added to
CREATE TABLE IF NOT EXISTS changes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  actor_type  text NOT NULL CHECK (actor_type IN ('rule', 'person')),
  actor       text NOT NULL,                             -- the rule, or the person's name
  action      text NOT NULL,                             -- import, fix, flag, merge, filled, updated, undo...
  import_id   bigint REFERENCES imports,
  row_id      bigint REFERENCES source_rows,
  house_id    bigint REFERENCES houses,
  question_id bigint REFERENCES questions,
  field       text,
  old_value   jsonb,
  new_value   jsonb,
  inferred    boolean NOT NULL DEFAULT false,
  reason      text NOT NULL,
  CHECK (row_id IS NOT NULL OR house_id IS NOT NULL OR import_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS changes_import_id ON changes (import_id);
CREATE INDEX IF NOT EXISTS changes_row_id ON changes (row_id);
CREATE INDEX IF NOT EXISTS changes_house_id ON changes (house_id);

-- The database itself refuses to change uploaded rows or history.
CREATE OR REPLACE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is never changed or deleted', TG_TABLE_NAME;
END $$;
CREATE OR REPLACE TRIGGER keep_source_rows BEFORE UPDATE OR DELETE ON source_rows
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE OR REPLACE TRIGGER keep_changes BEFORE UPDATE OR DELETE ON changes
  FOR EACH ROW EXECUTE FUNCTION refuse_change();

-- How many houses were ready to use after each import. This can't be worked out later.
ALTER TABLE imports ADD COLUMN IF NOT EXISTS ready_houses integer;
ALTER TABLE imports ADD COLUMN IF NOT EXISTS total_houses integer;

CREATE INDEX IF NOT EXISTS question_houses_house_id ON question_houses (house_id);
CREATE INDEX IF NOT EXISTS changes_question_id ON changes (question_id) WHERE question_id IS NOT NULL;

-- One line per house. A house is ready to use when nothing is missing and nothing is waiting.
CREATE OR REPLACE VIEW house_readiness AS
SELECT
  h.house_id,
  -- A field has no value, and nobody has been asked about it
  EXISTS (
    SELECT FROM house_values v
    WHERE v.house_id = h.house_id AND v.status = 'empty' AND NOT EXISTS (
      SELECT FROM question_houses qh JOIN questions q ON q.id = qh.question_id
      WHERE qh.house_id = v.house_id AND q.field = v.field AND q.status = 'open'
    )
  ) AS missing,
  -- A person still has to decide something. Look-alikes are counted separately
  EXISTS (
    SELECT FROM question_houses qh JOIN questions q ON q.id = qh.question_id
    WHERE qh.house_id = h.house_id AND q.status = 'open' AND q.kind <> 'look-alike'
  ) AS waiting
FROM (SELECT DISTINCT house_id FROM house_rows) h;

-- Fills in the number for the last import from before we saved it. Does nothing after that.
UPDATE imports
SET (ready_houses, total_houses) =
  (SELECT count(*) FILTER (WHERE NOT missing AND NOT waiting), count(*) FROM house_readiness)
WHERE ready_houses IS NULL AND id = (SELECT max(id) FROM imports WHERE status = 'done');

-- Answers from a person. Empty for everything from before the review queue.
ALTER TABLE questions ADD COLUMN IF NOT EXISTS answer_value jsonb;  -- the value, or which houses were merged
ALTER TABLE questions ADD COLUMN IF NOT EXISTS seen jsonb;          -- what the person could see. Anything else is asked again
-- Merging houses moves no data that can't be moved back.
ALTER TABLE houses ADD COLUMN IF NOT EXISTS merged_into bigint REFERENCES houses;     -- a person said it's the same house
ALTER TABLE house_rows ADD COLUMN IF NOT EXISTS merged_from bigint REFERENCES houses; -- the house the row had before that

COMMIT;
