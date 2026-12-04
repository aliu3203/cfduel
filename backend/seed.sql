-- [GenAI Use] Andrew Prompt: "Generate an SQL migration based on the current SQL migrations that inserts
-- 3 sample users for development testing, they should have a username, email, and password"
-- [GenAI Use] LLM Response Start

-- Sample data for LOCAL DEVELOPMENT ONLY. Never run this against a production or shared database:
-- it creates accounts whose password is published in the README.
--
-- Dev accounts (all use the password: password123)
--   alice, bob, carol
--
-- Re-running resets the dev accounts' passwords and inserts any missing sample duels.

BEGIN;

-- The hash is bcrypt('password123'). Re-running fixes accounts made by an older seed with a fake hash.
INSERT INTO users (username, email, password_hash, cf_handle, rating) VALUES
    ('alice', 'alice@example.com', '$2b$12$MDBy2YrbASAkCf5qWVsYkOKndbJNR5Fr2DJ0D0XSHn1pehY.yDDv2', 'aliu3203', 1030),
    ('bob',   'bob@example.com',   '$2b$12$MDBy2YrbASAkCf5qWVsYkOKndbJNR5Fr2DJ0D0XSHn1pehY.yDDv2', 'lattermatter', 985),
    ('carol', 'carol@example.com', '$2b$12$MDBy2YrbASAkCf5qWVsYkOKndbJNR5Fr2DJ0D0XSHn1pehY.yDDv2', 'jzye', 1000)
ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash;

-- Check each finished fixture independently so existing duels do not block other fixtures.
/* ai-assisted implementation by Shau-Heng Hsu
Prompt: update the seed.sql so that a fresh local machine does not have missing sample duels that lead to the failure of the e2e tests.
Reflection: before I created the playwright e2e tests, I injected past duel on my local machine, and that’s why the e2e tests does the check.
Now, I want to update the seed.sql so that the same set of tests can pass in another machine by injecting the missing sample tests.
AI does an incredible job with this and my teammates reported that the e2e tests now work on their machines as well.
*/
WITH samples (
    player1_username, player2_username, result,
    player1_old_elo, player2_old_elo, player1_rating_delta, player2_rating_delta,
    problem_id, started_at, ended_at
) AS (
    VALUES
        -- alice beats bob
        ('alice'::citext, 'bob'::citext, 'player1', 1000, 1000, 15, -15, '1850A',
            now() - interval '3 days 1 hour', now() - interval '3 days'),
        -- carol beats alice
        ('carol', 'alice', 'player1', 990, 1015, 16, -16, '1851B',
            now() - interval '2 days 1 hour', now() - interval '2 days'),
        -- alice and bob draw
        ('bob', 'alice', 'draw', 985, 999, 0, 0, '1852C',
            now() - interval '1 day 1 hour', now() - interval '1 day')
)
INSERT INTO duels (
    player1_username, player2_username, status, result,
    player1_old_elo, player2_old_elo, player1_rating_delta, player2_rating_delta,
    problem_id, started_at, ended_at
)
SELECT
    sample.player1_username, sample.player2_username, 'finished', sample.result,
    sample.player1_old_elo, sample.player2_old_elo,
    sample.player1_rating_delta, sample.player2_rating_delta,
    sample.problem_id, sample.started_at, sample.ended_at
FROM samples AS sample
WHERE NOT EXISTS (
    SELECT 1 FROM duels AS existing
    WHERE existing.player1_username = sample.player1_username
      AND existing.player2_username = sample.player2_username
      AND existing.status = 'finished'
      AND existing.problem_id = sample.problem_id
      AND existing.result = sample.result
);

COMMIT;

-- [GenAI Use] LLM Response End
-- [GenAI Use] Reflection: The LLM generated a working set of dev accounts with username, emails, and password
-- and sample duels that can be searched with the duel search feature.
