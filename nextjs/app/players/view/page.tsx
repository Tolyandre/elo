'use client'

import { Suspense, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Dices, Sparkles } from 'lucide-react'
import { toBase58ID, type Base58ID } from '@/lib/id'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { RatingChart } from '@/components/rating-chart'
import { findExtremes } from '@/lib/rating-chart'
import { getPlayerStatsPromise, type PlayerStats, type GameEloStat, type GameMatchStat } from '@/app/api'
import { useMe } from '@/app/meContext'
import { useGames } from '@/app/gamesContext'
import { useTenantScope } from '@/app/tenantScopeContext'
import { useOffline } from '@/app/offline/OfflineContext'
import { PendingChangesCard } from '@/components/offline/pending-changes-card'
import { PageHeader } from '@/app/pageHeaderContext'
import { PageContainer } from '@/components/page-container'
import { ErrorAlert } from '@/components/error-alert'
import { TenantChooser } from '@/components/tenant-chooser'
import { RankIcon } from '@/components/rank-icon'
import { GameImage } from '@/components/game-image'
import { formatDate } from '@/lib/datetime'
import { useAsyncResource } from '@/hooks/useAsyncResource'
import { BackButton } from '@/components/back-button'
import { CollectionSection } from './collection-section'

function formatElo(value: number, roundToInteger: boolean) {
    if (roundToInteger) {
        const rounded = Math.round(value)
        return rounded >= 0 ? `+${rounded}` : `${rounded}`
    }
    const fixed = value.toFixed(1)
    return value >= 0 ? `+${fixed}` : fixed
}

// The «Игра» cell shared by the profile's stat tables: box-art thumbnail from
// the catalog (a muted die when BGG enrichment has fetched none), then the
// name. The fixed-size box keeps rows aligned with and without art.
function GameCell({ gameId, gameName }: { gameId: Base58ID; gameName: string }) {
    const { games } = useGames()
    const thumb = games.find((g) => g.id === gameId)?.image_thumb_url ?? null
    return (
        <div className="flex items-center gap-2">
            {thumb ? (
                <GameImage src={thumb} alt="" className="size-7 shrink-0 rounded" />
            ) : (
                <span className="flex size-7 shrink-0 items-center justify-center rounded bg-muted">
                    <Dices className="size-4 text-muted-foreground" />
                </span>
            )}
            <span className="min-w-0">{gameName}</span>
        </div>
    )
}

function EloTable({ rows, title }: { rows: GameEloStat[]; title: string }) {
    const { roundToInteger } = useMe()
    return (
        <Card>
            <CardHeader>
                <CardTitle>{title}</CardTitle>
            </CardHeader>
            <CardContent>
                {rows.length === 0 ? (
                    <p className="text-muted-foreground text-sm">Нет данных</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b">
                                    <th className="text-left py-2 pr-4 font-medium">Игра</th>
                                    <th className="text-right py-2 font-medium">Изменение Эло</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map(row => (
                                    <tr key={row.game_id} className="border-b last:border-0">
                                        <td className="py-2 pr-4"><GameCell gameId={row.game_id} gameName={row.game_name} /></td>
                                        <td className={`py-2 text-right font-mono ${row.elo_earned >= 0 ? 'text-success' : 'text-destructive'}`}>
                                            {formatElo(row.elo_earned, roundToInteger)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </CardContent>
        </Card>
    )
}

function MatchesTable({ rows }: { rows: GameMatchStat[] }) {
    return (
        <Card>
            <CardHeader>
                <CardTitle>Частые игры</CardTitle>
            </CardHeader>
            <CardContent>
                {rows.length === 0 ? (
                    <p className="text-muted-foreground text-sm">Нет данных</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b">
                                    <th className="text-left py-2 pr-4 font-medium">Игра</th>
                                    <th className="text-right py-2 pr-4 font-medium">Партии</th>
                                    <th className="py-2 px-1"><div className="flex justify-center"><RankIcon rank={1} /></div></th>
                                    <th className="py-2 px-1"><div className="flex justify-center"><RankIcon rank={2} /></div></th>
                                    <th className="py-2 px-1"><div className="flex justify-center"><RankIcon rank={3} /></div></th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map(row => (
                                    <tr key={row.game_id} className="border-b last:border-0">
                                        <td className="py-2 pr-4"><GameCell gameId={row.game_id} gameName={row.game_name} /></td>
                                        <td className="py-2 pr-4 text-right">{row.matches_count}</td>
                                        <td className="py-2 px-1 text-center">{row.gold_count}</td>
                                        <td className="py-2 px-1 text-center">{row.silver_count}</td>
                                        <td className="py-2 px-1 text-center">{row.bronze_count}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </CardContent>
        </Card>
    )
}

function LoadingSkeleton() {
    return (
        <PageContainer width="wide">
            <Skeleton className="h-9 w-48" />
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-48 w-full" />
        </PageContainer>
    )
}

function PlayerProfileContent({ playerId, stats, tenantId, tenantName }: { playerId: Base58ID; stats: PlayerStats; tenantId: Base58ID | null; tenantName?: string }) {
    const history = stats.rating_history
    const current = history.length > 0 ? history[history.length - 1] : null
    const extremes = useMemo(() => findExtremes(history), [history])
    // A queued rename (ADR-37): the header shows the user's latest intent,
    // and the page lists what is not on the server yet.
    const { ops } = useOffline()
    const renameOp = useMemo(
        () => (ops ?? []).find((o) => o.kind === 'player' && o.entityId === playerId && o.op === 'update') ?? null,
        [ops, playerId],
    )
    const displayName = renameOp ? String(renameOp.patch?.name ?? '') || stats.player_name : stats.player_name

    return (
        <PageContainer width="wide">
            <BackButton href="/" />
            {/* The «Итоги года» deck (ADR-40) is tenant-scoped like the rest of the page; without a community the chooser shows instead of this view. Its link names the current year from the start — the review page keeps whatever year it shows in the address. */}
            <PageHeader
                title={displayName}
                action={tenantId ? (
                    <Button asChild size="sm" variant="outline">
                        <Link href={`/players/year-review?id=${playerId}&tenant=${tenantId}&year=${new Date().getUTCFullYear()}`}>
                            <Sparkles /> Итоги года
                        </Link>
                    </Button>
                ) : undefined}
            />
            {renameOp && <PendingChangesCard op={renameOp} />}

            <Card>
                <CardHeader className="pb-2">
                    <div className="flex items-end justify-between gap-4">
                        <div>
                            <CardTitle className="text-sm font-medium text-muted-foreground mb-1">Рейтинг</CardTitle>
                            {current && <p className="text-4xl font-bold leading-none">{Math.round(current.rating)}</p>}
                        </div>
                        {current && (
                            <div className="text-right text-sm text-muted-foreground mb-0.5">
                                <span>эло </span>
                                <span className="font-medium text-foreground">{Math.round(current.elo)}</span>
                            </div>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-1 pt-2 text-xs">
                        {tenantName && (
                            <Badge variant="secondary" title="Рейтинг и игры этой страницы считаются в основном арене сообщества">
                                Рейтинг сообщества «{tenantName}»
                            </Badge>
                        )}
                        {extremes && (
                            <>
                                <Badge variant="secondary">эло макс {extremes.eloMax.value} · {formatDate(extremes.eloMax.date)}</Badge>
                                <Badge variant="secondary">эло мин {extremes.eloMin.value} · {formatDate(extremes.eloMin.date)}</Badge>
                            </>
                        )}
                    </div>
                </CardHeader>
                <CardContent>
                    <RatingChart history={history} />
                </CardContent>
            </Card>

            <CollectionSection playerId={playerId} />

            <MatchesTable rows={stats.top_games_by_matches} />
            <EloTable rows={stats.top_games_by_elo_earned} title="Успешные игры" />
            <EloTable rows={stats.worst_games_by_elo_earned} title="&quot;Я понял как играть&quot;" />
        </PageContainer>
    )
}

function PlayerPageContent() {
    const searchParams = useSearchParams()
    const id = toBase58ID(searchParams.get('id') ?? '')
    const { ready, tenantId, tenant } = useTenantScope()

    if (!id) return <div className="p-6 text-muted-foreground">Игрок не указан</div>
    // The tenant scope settles within the first ticks (a deep link carries
    // ?tenant=; otherwise the stored choice applies) — hold the skeleton
    // rather than flash numbers of the wrong arena.
    if (!ready) return <LoadingSkeleton />
    // The stats are tenant-scoped: with no community chosen the chooser
    // substitutes the content — the page never defaults to one (ADR-36
    // phase 7).
    if (!tenantId) {
        return (
            <PageContainer width="narrow">
                <div className="py-8">
                    <TenantChooser />
                </div>
            </PageContainer>
        )
    }

    return <PlayerStatsView id={id} tenantId={tenantId} tenantName={tenant?.name} />
}

function PlayerStatsView({ id, tenantId, tenantName }: { id: Base58ID; tenantId: Base58ID | null; tenantName?: string }) {
    // The stats read is tenant-required (ADR-36 phase 5); hold loading while
    // unresolved (the scope's prompt covers the rare no-tenant case).
    const { data: stats, loading, error } = useAsyncResource(
        () => (tenantId ? getPlayerStatsPromise(id, { tenant: tenantId }) : new Promise<PlayerStats>(() => {})),
        [id, tenantId],
    )

    if (loading) return <LoadingSkeleton />
    if (error) return <div className="p-6"><ErrorAlert message={error} /></div>
    if (!stats) return <div className="p-6"><ErrorAlert message="Данные игрока не найдены" /></div>

    return <PlayerProfileContent playerId={id} stats={stats} tenantId={tenantId} tenantName={tenantName} />
}

export default function PlayerPage() {
    return (
        <Suspense fallback={<LoadingSkeleton />}>
            <PlayerPageContent />
        </Suspense>
    )
}
