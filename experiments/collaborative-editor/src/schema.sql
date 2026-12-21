CREATE TABLE documents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- The whole text at one version. A document has one, and it only moves forward.
CREATE TABLE snapshots (
  document_id bigint PRIMARY KEY REFERENCES documents,
  version int NOT NULL,
  text text NOT NULL,
  -- The region that has the document now, or null while it is here.
  moved_to text
);

-- The key refuses a second edit with one version, so a server that wakes up late cannot write.
CREATE TABLE edits (
  document_id bigint NOT NULL,
  version int NOT NULL,
  session uuid NOT NULL,
  -- JSON, as it goes to the editors.
  change text NOT NULL,
  -- Of the text after the edit, so that a server can check edits without the text.
  length int NOT NULL,
  stored_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, version)
);
