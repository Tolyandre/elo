"use client"
import type { Base58ID } from "@/lib/id";

import { useMe } from "@/app/meContext"
import { PageHeader } from "@/app/pageHeaderContext"
import { PageContainer } from "@/components/page-container"
import { ModeToggle } from "@/components/mode-toggle"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { PlayerCombobox } from "@/components/player-combobox"
import { usePlayers } from "@/app/players/PlayersContext"
import { patchMePromise } from "@/app/api"
import { LoginLink } from "@/components/login-link"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { AlertCircleIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useUrlQuery, setUrlQuery } from "@/lib/url-state"

export default function SettingsPage() {
    const { roundToInteger, setRoundToInteger, geologistMode, setGeologistMode, isAuthenticated, authType, playerId, invalidate } = useMe()
    const { players, playerDisplayName } = usePlayers()
    const params = useUrlQuery();
    const suggestLinkPlayer = isAuthenticated && authType !== "delegated" && params.get("link-player") === "1"
    const myPlayer = players.find((p) => p.id === playerId)

    async function handlePlayerChange(id?: Base58ID) {
        try {
            await patchMePromise({ player_id: id ?? null })
            invalidate()
        } catch {
            // toast shown by API helper
        }
    }

    return (
        <PageContainer width="narrow">
            <PageHeader title="Мои настройки" />

            <div className="space-y-6">
                {suggestLinkPlayer && (
                    <Alert>
                        <AlertCircleIcon />
                        <AlertTitle>Осталось привязать игрока</AlertTitle>
                        <AlertDescription className="flex flex-col items-start gap-2">
                            <span>
                                Выберите своего игрока ниже — он понадобится для записи на турниры и ставок.
                            </span>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setUrlQuery((params) => params.delete("link-player"))}
                            >
                                Понятно
                            </Button>
                        </AlertDescription>
                    </Alert>
                )}

                <div className="flex items-center justify-between">
                    <Label>Тема оформления</Label>
                    <ModeToggle />
                </div>

                <div className="flex items-center justify-between">
                    <Label htmlFor="round-to-integer">Округлять до целого</Label>
                    <Switch
                        id="round-to-integer"
                        checked={roundToInteger}
                        onCheckedChange={setRoundToInteger}
                    />
                </div>

                <div className="flex items-center justify-between">
                    <Label htmlFor="geologist-mode">Режим Геолога</Label>
                    <Switch
                        id="geologist-mode"
                        checked={geologistMode}
                        onCheckedChange={setGeologistMode}
                    />
                </div>

                {isAuthenticated && authType === "delegated" ? (
                    // The player of a delegated account is the one its QR code
                    // was issued for; only whoever issued the code can change it
                    // (ADR-43).
                    <div className="flex flex-col gap-2">
                        <Label>Мой игрок</Label>
                        <p className="text-sm">
                            {myPlayer ? playerDisplayName(myPlayer) : "—"}
                        </p>
                        <p className="text-sm text-muted-foreground">
                            Игрок назначен по доверенности. Вход по QR-коду не позволяет менять игрока и записывать партии;
                            чтобы войти снова после выхода, попросите новый QR-код у того, кто выдал доступ.
                        </p>
                    </div>
                ) : isAuthenticated ? (
                    <div className="flex flex-col gap-2">
                        <Label>Мой игрок</Label>
                        <PlayerCombobox value={playerId} onChange={handlePlayerChange} allowClear />
                    </div>
                ) : (
                    <div className="flex flex-col items-start gap-2">
                        <p className="text-sm text-muted-foreground">После входа будут доступны дополнительные настройки.</p>
                        <LoginLink />
                    </div>
                )}
            </div>
        </PageContainer>
    )
}
