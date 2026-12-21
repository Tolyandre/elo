-- Year review (ADR-40): retire every stored review of the previous payload.
--
-- The review's payload changed shape: the «математик» cards name a game
-- instead of counting matches, the rival and the nemesis are pairwise
-- records (outscored / common matches) instead of tallies of wins and
-- losses, and the coop share and the peak rating were added. A stored
-- review of the old shape still decodes into the new one — with the new
-- fields empty — so it would be served as a half-empty deck until some later
-- write happened to invalidate it. The counter moves once instead:
-- GetYearReviewCache serves no row older than that, and the next read of
-- each review recomputes it. A rule for every future change of the shape.
UPDATE year_review_cache_state
SET version = version + 1
WHERE id;
