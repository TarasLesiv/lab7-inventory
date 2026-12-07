CREATE TABLE IF NOT EXISTS inventory_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(200) NOT NULL CHECK (char_length(btrim(name)) > 0),
  description TEXT NOT NULL DEFAULT '',
  photo_filename VARCHAR(255),
  photo_mime_type VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT photo_metadata_pair CHECK (
    (photo_filename IS NULL AND photo_mime_type IS NULL)
    OR (photo_filename IS NOT NULL AND photo_mime_type IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS inventory_items_created_at_idx
  ON inventory_items (created_at DESC);
