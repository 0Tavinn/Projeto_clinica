ALTER TABLE clinical_evolutions
    ADD COLUMN IF NOT EXISTS duration_minutes INTEGER;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'ck_clinical_evolutions_duration'
          AND conrelid = 'clinical_evolutions'::regclass
    ) THEN
        ALTER TABLE clinical_evolutions
            ADD CONSTRAINT ck_clinical_evolutions_duration
            CHECK (duration_minutes IS NULL OR duration_minutes > 0);
    END IF;
END;
$$;
