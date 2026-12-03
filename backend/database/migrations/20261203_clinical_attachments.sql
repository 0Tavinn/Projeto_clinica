CREATE TABLE IF NOT EXISTS clinical_attachments (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    medical_record_id INTEGER NOT NULL
        REFERENCES medical_records (id) ON UPDATE CASCADE ON DELETE RESTRICT,
    uploaded_by_dentist_id INTEGER NOT NULL
        REFERENCES dentists (id) ON UPDATE CASCADE ON DELETE RESTRICT,
    original_filename VARCHAR(255) NOT NULL,
    content_type VARCHAR(127) NOT NULL,
    size_bytes INTEGER NOT NULL
        CHECK (size_bytes > 0 AND size_bytes <= 10485760),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_clinical_attachments_record_id
    ON clinical_attachments (medical_record_id);
