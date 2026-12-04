CREATE EXTENSION IF NOT EXISTS citext;

-- [GenAI Use] Prompt (Sanjay):
-- Initially we discussed with teammates about hwo to create a duels data. 
-- Here is our initial attempted database:
-- CREATE TABLE if NOT EXISTS duels (
--     id BIGSERIAL PRIMARY KEY,
--     username1 CITEXT NOT NULL UNIQUE CHECK (char_length(username) <= 30), -- we constraint usernames to be 30 characters
--     cf_handle1 CITEXT UNIQUE, -- can be empty if cf not synced
--     username2 CITEXT NOT NULL UNIQUE CHECK (char_length(username) <= 30), -- we constraint usernames to be 30 characters
--     cf_handle2 CITEXT UNIQUE, -- can be empty if cf not synced
--     completion_status INT, -- 0 if its not done, 1 for p1 wins, 2 for p2 wins, 3 for draw
--     problem_ID STRING,
--     player1_old_elo INT,
--     player2_old_elo INT,
--     player1_rating_delta INT,
--     player2_rating_delta INT,
--     duration INT,
--     start_time DATE,
--     submission_time DATE
-- );
-- 
-- Context: We are building a Codeforces dueling application using
-- Node.js and PostgreSQL. After discussing the requirements with my
-- teammates, we decided to use one duels table to store pending,
-- active, finished, and cancelled duels.
--
-- Player 1 is the challenger and player 2 is the opponent.
-- Usernames are case-insensitive and reference the users table.
-- We assume usernames and Codeforces handles are immutable.
--
-- The schema needs to store:
-- - Duel status and readiness of both players
-- - Selected Codeforces problem
-- - Winner or draw
-- - Previous Elo ratings and rating changes
-- - Match duration (default two hours)
-- - Creation, start, and end timestamps
-- - Submission timestamps for both players
-- 
-- KEY ASSUMPTIONS:
-- Store ALL active + completed duels
-- Usernames and their corresponding cf_handles are immutable, will never change
-- Player 1 is the challenger, player 2 is the player who accepts
--
-- Task: Translate these requirements into a PostgreSQL CREATE TABLE
-- statement, with appropriate data types, defaults, foreign keys,
-- and CHECK constraints to preserve database consistency. Use our old 
-- schema as a guide, and point out modifications.
-- [GenAI Use] LLM Response Start

CREATE TABLE IF NOT EXISTS duels (
    id BIGSERIAL PRIMARY KEY,

    -- Players (immutable usernames)
    player1_username CITEXT NOT NULL REFERENCES users(username),
    player2_username CITEXT NOT NULL REFERENCES users(username),

    -- Match lifecycle
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'finished', 'cancelled')),

    player1_ready BOOLEAN NOT NULL DEFAULT FALSE,
    player2_ready BOOLEAN NOT NULL DEFAULT FALSE,

    -- Codeforces problem
    problem_id TEXT,

    -- Outcome
    result TEXT
        CHECK (result IN ('player1', 'player2', 'draw')),

    -- Rating information
    player1_old_elo INT,
    player2_old_elo INT,
    player1_rating_delta INT,
    player2_rating_delta INT,

    -- Time information
    duration_seconds INT NOT NULL DEFAULT 7200
        CHECK (duration_seconds > 0),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,

    -- Accepted submission information
    player1_submission_at TIMESTAMPTZ,
    player2_submission_at TIMESTAMPTZ,

    -- Players must be different
    CHECK (player1_username <> player2_username),

    -- started_at must be present for an active duel
    CHECK (
        status NOT IN ('active', 'finished')
        OR started_at IS NOT NULL
    ),

    -- Finished duels must have a result
    CHECK (
        (status = 'finished' AND result IS NOT NULL)
        OR
        (status <> 'finished' AND result IS NULL)
    )
);

-- REFLECTION
-- This schema works well, discussed with teammates and we agree that adding extra checks to ensure consistency is a good idea.
-- Also, adding the extra submission times is useful; database size isnt as much of a concern with this project, so its better to 
-- have more information initially than not have enough when we actually need it. 