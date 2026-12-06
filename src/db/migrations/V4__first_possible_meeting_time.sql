ALTER TABLE meetings
    DROP CONSTRAINT meetings_check3,
    ADD COLUMN first_start_minute smallint NOT NULL DEFAULT 0
        CHECK (first_start_minute BETWEEN 0 AND 1425 AND first_start_minute % 15 = 0),
    ADD CONSTRAINT meetings_voting_deadline_check CHECK (response_deadline + interval '15 minutes' <=
        ((first_date + first_start_minute * interval '1 minute') AT TIME ZONE time_zone));
