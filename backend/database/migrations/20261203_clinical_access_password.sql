ALTER TABLE dentists
    ADD COLUMN IF NOT EXISTS clinical_access_password_hash VARCHAR(255);

ALTER TABLE dentists
    ADD COLUMN IF NOT EXISTS clinical_access_version INTEGER NOT NULL DEFAULT 0;
