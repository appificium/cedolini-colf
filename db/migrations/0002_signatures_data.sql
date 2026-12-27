-- Firme salvate come data URL PNG nel DB (uso familiare, volumi minimi):
-- evita un volume file separato da proteggere e backuppare sulla VPS.
ALTER TABLE signatures ALTER COLUMN file_path DROP NOT NULL;
ALTER TABLE signatures ADD COLUMN IF NOT EXISTS data_url text;
