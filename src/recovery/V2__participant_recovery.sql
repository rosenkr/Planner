CREATE UNIQUE INDEX participant_recovery_lookup
    ON participants (meeting_id, recovery_code_verifier)
    WHERE recovery_code_verifier IS NOT NULL;

CREATE TABLE recovery_attempts (
    meeting_id uuid PRIMARY KEY REFERENCES meetings (id) ON DELETE CASCADE,
    window_start timestamptz NOT NULL,
    attempts integer NOT NULL CHECK (attempts > 0)
);
