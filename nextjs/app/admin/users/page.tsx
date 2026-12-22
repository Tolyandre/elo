"use client"
import type { Base58ID } from "@/lib/id";
import React, { useMemo, useState } from "react";
import { QrCode } from "lucide-react";
import { toast } from "sonner";
import { listUsersPromise, patchUserPromise, revokeUserSessionsPromise, User } from "../../api";
import { PageHeader } from "@/app/pageHeaderContext";
import { useMe } from "@/app/meContext";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DelegationInviteDialog } from "@/components/delegation-invite-dialog";
import { UserName } from "@/components/user-name";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { usePlayers } from "@/app/players/PlayersContext";
import { BackButton } from "@/components/back-button";
import { PageContainer } from "@/components/page-container";
import { LoadingRows } from "@/components/loading-rows";
import { EmptyState } from "@/components/empty-state";
import { AdminPageTabs } from "@/components/admin/admin-page-tabs";
import type { AuditNameResolver } from "@/lib/audit-display";

export default function AdminUsersPage() {
  const { id: currentUserId, canEdit } = useMe();
  const { players, playerDisplayName } = usePlayers();
  const { data: users, loading, error, invalidate } = useAsyncResource(listUsersPromise);
  const [savingIds, setSavingIds] = useState<Record<string, boolean>>({});
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [selfRevokeTarget, setSelfRevokeTarget] = useState<User | null>(null);
  const [query, setQuery] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<User | null>(null);
  const [revoking, setRevoking] = useState(false);

  // Player display name for every user with a bound player account.
  const playerNameById = useMemo(
    () => new Map(players.map((p) => [p.id, playerDisplayName(p)])),
    [players, playerDisplayName],
  );

  // Accounts have no app-wide list, so the journal takes their names from the
  // list this page already holds. The auth type rides along: the journal
  // marks a name with its account type like every user name (ADR-43).
  const resolveJournalName = useMemo<AuditNameResolver>(() => {
    const byId = new Map((users ?? []).map((u) => [String(u.id), u]));
    return (entityType, entityId) => {
      if (entityType !== "user") return undefined;
      const user = byId.get(entityId);
      return user && { name: user.name, authType: user.auth_type };
    };
  }, [users]);

  // Search by account or by the linked player's name; the page already holds
  // the whole list, so the filter is local.
  const needle = query.trim().toLowerCase();
  const visible = useMemo(
    () => (users ?? []).filter((u) => {
      if (needle === "") return true;
      if (u.name.toLowerCase().includes(needle)) return true;
      const playerName = u.player_id ? playerNameById.get(u.player_id) : undefined;
      return !!playerName && playerName.toLowerCase().includes(needle);
    }),
    [users, needle, playerNameById],
  );

  async function applyToggle(userId: Base58ID, newValue: boolean) {
    setSavingIds((p) => ({ ...p, [userId]: true }));
    setToggleError(null);
    try {
      await patchUserPromise(userId, { can_edit: newValue });
      invalidate();
    } catch (e) {
      console.error(e);
      setToggleError(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingIds((p) => ({ ...p, [userId]: false }));
    }
  }

  function handleToggle(user: User, newValue: boolean) {
    if (!newValue && user.id === currentUserId) {
      setSelfRevokeTarget(user);
      return;
    }
    applyToggle(user.id, newValue);
  }

  function confirmSelfRevoke() {
    if (!selfRevokeTarget) return;
    applyToggle(selfRevokeTarget.id, false);
    setSelfRevokeTarget(null);
  }

  // Ends every session of a delegated account (ADR-43): the account row and
  // its audit trail stay, and only a new QR code lets it back in.
  async function confirmRevoke() {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await revokeUserSessionsPromise(revokeTarget.id);
      toast.success(`Сеансы «${revokeTarget.name}» завершены`);
      setRevokeTarget(null);
      // The account row stays (ADR-43); the refetched `has_sessions` is what
      // turns its row into "доступ завершён".
      invalidate();
    } catch {
      // toasted by the API layer; the dialog stays open for a retry
    } finally {
      setRevoking(false);
    }
  }

  return (
    <PageContainer width="wide">
      <PageHeader
        title="Управление пользователями"
        action={
          canEdit ? (
            // Icon-only on phones: the header's mobile row is capped at
            // `max-w-sm`, and the full label next to the long title overflows
            // into a horizontal scroll.
            <Button size="sm" onClick={() => setInviteOpen(true)} aria-label="Выдать доступ по QR-коду">
              <QrCode />
              <span className="hidden sm:inline">Выдать доступ по QR</span>
            </Button>
          ) : undefined
        }
      />
      <BackButton href="/admin" />

      <AdminPageTabs entityType="user" mainLabel="Пользователи" resolveName={resolveJournalName}>
        {loading && <LoadingRows />}

        {error && (
          <p className="text-sm text-destructive mb-4">{error}</p>
        )}

        {toggleError && (
          <p className="text-sm text-destructive mb-4">{toggleError}</p>
        )}

        {!loading && users && users.length > 0 && (
          <Input
            className="mb-4"
            placeholder="Поиск по пользователю или игроку"
            aria-label="Поиск по пользователю или игроку"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}

        {!loading && users && users.length === 0 && <EmptyState title="Нет пользователей" />}
        {!loading && users && users.length > 0 && visible.length === 0 && (
          <EmptyState title="Ничего не найдено" />
        )}

        {!loading && visible.length > 0 && (
          <div className="space-y-1">
            {visible.map((u) => (
              <div key={u.id} className="flex items-center justify-between gap-4 py-3 border-b last:border-0">
                <Label htmlFor={u.auth_type === "delegated" ? undefined : `switch-${u.id}`} className="min-w-0 text-sm font-normal cursor-pointer">
                  <UserName name={u.name} authType={u.auth_type} />
                  {u.player_id && playerNameById.get(u.player_id) && (
                    <span className="block text-xs text-muted-foreground">
                      игрок: {playerNameById.get(u.player_id)}
                    </span>
                  )}
                </Label>
                {u.auth_type === "delegated" ? (
                  // A delegated account can never hold the edit permission
                  // (ADR-43): no switch, only the way to end its access. The
                  // row outlives the access — without a live session the
                  // access is over and there is nothing left to end.
                  !u.has_sessions ? (
                    <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">доступ завершён</span>
                  ) : (
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="whitespace-nowrap text-xs text-muted-foreground">по доверенности</span>
                      {canEdit && (
                        <Button variant="outline" size="sm" onClick={() => setRevokeTarget(u)}>
                          Завершить доступ
                        </Button>
                      )}
                    </div>
                  )
                ) : (
                  <Switch
                    id={`switch-${u.id}`}
                    checked={u.can_edit}
                    disabled={!!savingIds[u.id]}
                    onCheckedChange={(checked) => handleToggle(u, checked)}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </AdminPageTabs>

      {/* A scanned code creates (or re-admits) a delegated account: the list
          behind the dialog must show it without a manual refresh. */}
      {canEdit && <DelegationInviteDialog open={inviteOpen} onOpenChange={setInviteOpen} onRedeemed={invalidate} />}

      <Dialog open={!!selfRevokeTarget} onOpenChange={(open) => { if (!open) setSelfRevokeTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Отозвать права редактирования у себя?</DialogTitle>
            <DialogDescription>
              Вы собираетесь снять с себя право редактирования. После этого вы не сможете
              самостоятельно вернуть его — потребуется помощь другого администратора.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelfRevokeTarget(null)}>
              Отмена
            </Button>
            <Button variant="destructive" onClick={confirmSelfRevoke}>
              Отозвать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!revokeTarget}
        onOpenChange={(open) => { if (!open) setRevokeTarget(null); }}
        title="Завершить доступ?"
        description={
          <>
            Все открытые сеансы
            {revokeTarget ? <> «{revokeTarget.name}»</> : null} будут завершены. Снова войти можно будет по новому QR-коду.
          </>
        }
        confirmText="Завершить доступ"
        loading={revoking}
        onConfirm={confirmRevoke}
      />
    </PageContainer>
  );
}
