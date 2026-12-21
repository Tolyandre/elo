"use client"

import { useEffect, useState } from "react";
import { QrCode, RefreshCw } from "lucide-react";
import type { Base58ID } from "@/lib/id";
import { createInvitePromise, getInvitePromise, type LoginInvite } from "@/app/api";
import { useMe } from "@/app/meContext";
import { usePlayers } from "@/app/players/PlayersContext";
import { useTenantScope } from "@/app/tenantScopeContext";
import { PlayerCombobox } from "@/components/player-combobox";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { QrCodeImage } from "@/components/ui/qr-code";
import { Spinner } from "@/components/ui/spinner";
import { qrLoginUrl } from "@/lib/login-url";
import { cn } from "@/lib/utils";

// How often the dialog asks whether the code was scanned.
const POLL_MS = 2000;

function mmss(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Issues a QR code that signs a player in without an account (ADR-43). The
 * granter — an editor — picks the player, shows the code, and the player scans
 * it with the phone camera. The account that admits is "player по
 * доверенности granter": it controls the player and never edits. The dialog
 * learns of the scan by polling the invite, and the code carries the granter's
 * current community, so the newcomer skips the tenant chooser.
 */
export function DelegationInviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const { name: myName } = useMe();
    const { players, playerDisplayName } = usePlayers();
    const { tenant, tenantId, ready: tenantReady } = useTenantScope();

    const [playerId, setPlayerId] = useState<Base58ID | undefined>();
    const [invite, setInvite] = useState<LoginInvite | null>(null);
    const [status, setStatus] = useState<LoginInvite["status"]>("pending");
    const [issuing, setIssuing] = useState(false);
    const [secondsLeft, setSecondsLeft] = useState(0);

    const player = players.find((p) => p.id === playerId);
    const delegatedName = player ? `${playerDisplayName(player)} по доверенности ${myName}` : "";

    function reset() {
        setInvite(null);
        setStatus("pending");
        setSecondsLeft(0);
    }

    async function issue() {
        if (!playerId) return;
        setIssuing(true);
        try {
            const created = await createInvitePromise({ player_id: playerId, tenant_id: tenantId ?? null });
            setInvite(created);
            setStatus(created.status);
            setSecondsLeft(Math.max(0, Math.floor((new Date(created.expires_at).getTime() - Date.now()) / 1000)));
        } catch {
            // toasted by the API layer
        } finally {
            setIssuing(false);
        }
    }

    // While a code is on screen it counts down and is polled for the scan.
    useEffect(() => {
        if (!open || !invite || status !== "pending") return;
        const ticker = setInterval(() => {
            setSecondsLeft((s) => {
                if (s <= 1) {
                    setStatus("expired");
                    return 0;
                }
                return s - 1;
            });
        }, 1000);
        const poll = setInterval(() => {
            getInvitePromise(invite.id)
                .then((fresh) => setStatus(fresh.status))
                .catch(() => {
                    // the next tick retries
                });
        }, POLL_MS);
        return () => {
            clearInterval(ticker);
            clearInterval(poll);
        };
    }, [open, invite, status]);

    // The scan is the granter's cue: close shortly after it.
    useEffect(() => {
        if (status !== "used") return;
        const timer = setTimeout(() => onOpenChange(false), 2500);
        return () => clearTimeout(timer);
    }, [status, onOpenChange]);

    const tenantNote = !tenantReady
        ? null
        : tenant
          ? <>Игрок сразу попадёт в сообщество «{tenant.name}».</>
          : "Сообщество не выбрано — после входа игроку предложат выбрать его самому. Выберите сообщество в шапке, чтобы он попал сразу в нужное.";

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) reset();
                onOpenChange(next);
            }}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Вход по QR-коду</DialogTitle>
                    <DialogDescription>
                        Игрок отсканирует код камерой телефона и войдёт
                        {delegatedName ? <> как «{delegatedName}»</> : " без Google-аккаунта"}. Такой вход не даёт
                        прав редактирования; после выхода понадобится новый код.
                    </DialogDescription>
                </DialogHeader>

                {invite ? (
                    <div className="flex flex-col items-center gap-3">
                        {status === "used" && (
                            <p className="font-medium text-success" role="status">
                                Готово — вход выполнен.
                            </p>
                        )}
                        {status === "expired" && (
                            <p className="font-medium text-destructive" role="status">
                                Код больше не действует.
                            </p>
                        )}
                        {status === "pending" && (
                            <>
                                <QrCodeImage
                                    value={qrLoginUrl(invite.token ?? "")}
                                    title={`QR-код для входа как ${delegatedName}`}
                                    className={cn("transition-opacity", secondsLeft <= 60 && "opacity-70")}
                                />
                                <p className="text-sm text-muted-foreground" role="status">
                                    Код действует ещё {mmss(secondsLeft)} и годен один раз.
                                </p>
                            </>
                        )}
                        <Button variant="outline" onClick={issue} disabled={issuing}>
                            {issuing ? <Spinner /> : <RefreshCw />}
                            {status === "used" ? "Выдать новый код" : "Обновить код"}
                        </Button>
                    </div>
                ) : (
                    <div className="flex flex-col gap-3">
                        <div className="flex flex-col gap-2">
                            <Label>Игрок</Label>
                            <PlayerCombobox value={playerId} onChange={setPlayerId} />
                        </div>
                        {tenantNote && <p className="text-sm text-muted-foreground">{tenantNote}</p>}
                        <DialogFooter>
                            <Button onClick={issue} disabled={!playerId || issuing}>
                                {issuing ? <Spinner /> : <QrCode />}
                                Показать QR-код
                            </Button>
                        </DialogFooter>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
