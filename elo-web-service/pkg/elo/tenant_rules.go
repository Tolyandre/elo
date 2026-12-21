package elo

import (
	"context"
	"fmt"

	"github.com/tolyandre/elo-web-service/pkg/db"
	"github.com/tolyandre/elo-web-service/pkg/id"
)

// The tenant rules other contexts evaluate inside their own transactions.
// They are part of pkg/elo rather than pkg/tenant because match and table
// writes apply them, and those write paths must not depend on the tenant
// service (pkg/tenant itself depends on the arenas).

// CheckTenantParticipantRule enforces the openness rule for a participant
// set (ADR-36 phase 7): under members_only every participant must be a
// current member of any club of the tenant — a guest in the roster is
// rejected (errMembersOnly); under any_member at least one current member
// anchors the entity to the community (errNoMember); under all («Все
// партии») any roster is accepted — the settle predicate
// (TenantContainsPlayers) and the tenant feed take every match under all,
// so a member-less one neither disappears nor distorts the rating. The
// caller picks the errors: matches and tables word their rejections
// differently. Checked inside the caller's write transaction, so a
// concurrent membership change cannot slip past it.
func CheckTenantParticipantRule(ctx context.Context, q *db.Queries, tenant db.Tenant, playerIDs []id.ID, errMembersOnly, errNoMember error) error {
	if len(playerIDs) == 0 || tenant.ArenaMembershipMode == ArenaMembershipAll {
		return nil
	}
	if tenant.ArenaMembershipMode == ArenaMembershipMembersOnly {
		// One batched read for the whole roster — the per-player probe paid a
		// query per participant inside every match write.
		members, err := q.TenantCurrentMembersAmong(ctx, db.TenantCurrentMembersAmongParams{
			TenantID:  tenant.ID,
			PlayerIds: playerIDs,
		})
		if err != nil {
			return fmt.Errorf("check tenant membership: %w", err)
		}
		isMember := make(map[id.ID]bool, len(members))
		for _, m := range members {
			isMember[m] = true
		}
		for _, pid := range playerIDs {
			if !isMember[pid] {
				return errMembersOnly
			}
		}
		return nil
	}
	hasMember, err := q.TenantHasActiveMemberAmong(ctx, db.TenantHasActiveMemberAmongParams{
		TenantID:  tenant.ID,
		PlayerIds: playerIDs,
	})
	if err != nil {
		return fmt.Errorf("check tenant membership: %w", err)
	}
	if !hasMember {
		return errNoMember
	}
	return nil
}
