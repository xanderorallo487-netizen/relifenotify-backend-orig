ALTER TABLE beneficiaries
    ADD COLUMN IF NOT EXISTS resident_id INTEGER
        REFERENCES residents(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS beneficiaries_resident_id_unique
    ON beneficiaries (resident_id)
    WHERE resident_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS beneficiary_qr_tokens (
    id BIGSERIAL PRIMARY KEY,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    beneficiary_id INTEGER NOT NULL
        REFERENCES beneficiaries(id) ON DELETE CASCADE,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    redeemed_at TIMESTAMPTZ,
    redeemed_by_user_id INTEGER
        REFERENCES users(id) ON DELETE SET NULL,
    CHECK (expires_at > issued_at)
);

CREATE INDEX IF NOT EXISTS beneficiary_qr_tokens_beneficiary_idx
    ON beneficiary_qr_tokens (beneficiary_id, expires_at);

CREATE TABLE IF NOT EXISTS beneficiary_dispatch_audit (
    id BIGSERIAL PRIMARY KEY,
    beneficiary_id INTEGER
        REFERENCES beneficiaries(id) ON DELETE SET NULL,
    resident_id INTEGER
        REFERENCES residents(id) ON DELETE SET NULL,
    staff_user_id INTEGER
        REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(32) NOT NULL
        CHECK (action IN ('identity_linked', 'handoff_completed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
