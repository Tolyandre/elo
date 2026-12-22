-- A user's live sessions ride with the read model (ADR-43): ending the
-- sessions of a delegated account keeps its row, so this is what tells the
-- admin list that the access is over.
CREATE OR REPLACE VIEW user_accounts AS
SELECT
    u.id,
    u.allow_editing,
    u.auth_type,
    u.auth_subject,
    u.name,
    u.player_id,
    u.legacy_int_id,
    u.delegated_by_user_id,
    CASE
        WHEN u.auth_type = 'delegated' AND p.id IS NOT NULL AND g.id IS NOT NULL
            THEN p.name || ' по доверенности ' || g.name
        ELSE u.name
    END::text AS display_name,
    EXISTS (SELECT 1 FROM auth_sessions s WHERE s.user_id = u.id) AS has_sessions
FROM users u
LEFT JOIN players p ON p.id = u.player_id
LEFT JOIN users g ON g.id = u.delegated_by_user_id;
