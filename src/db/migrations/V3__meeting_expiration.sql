-- Keep only a fingerprint so a deleted invite can still report expiration
-- and its URL can never be assigned to another meeting.
CREATE TABLE issued_invites (
    code_hash bytea PRIMARY KEY
);

CREATE FUNCTION reserve_invite_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO issued_invites (code_hash)
    VALUES (sha256(convert_to(NEW.invite_code, 'UTF8')))
    ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
        -- Meeting creation retries when INSERT ... RETURNING returns no row.
        RETURN NULL;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER reserve_invite_code BEFORE INSERT ON meetings
    FOR EACH ROW EXECUTE FUNCTION reserve_invite_code();

INSERT INTO issued_invites (code_hash)
SELECT sha256(convert_to(invite_code, 'UTF8')) FROM meetings;

CREATE INDEX meetings_expires_at_idx ON meetings (expires_at);
