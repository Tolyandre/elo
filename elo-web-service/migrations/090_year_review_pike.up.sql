-- Year review (ADR-40, "A change of the payload's shape bumps the counter
-- once"): the «Щука» card joined the payload, and «Славный охотник» came to
-- count wins instead of matches. A stored review of the old payload would
-- still decode — with that card empty and the old hunt tally — so it is
-- retired, as migration 089 retired the shape before it.
UPDATE year_review_cache_state
SET version = version + 1
WHERE id;
