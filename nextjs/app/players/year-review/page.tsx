'use client'

import { Suspense, useCallback, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Link2, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { toBase58ID, type Base58ID } from '@/lib/id'
import { setUrlQuery } from '@/lib/url-state'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorAlert } from '@/components/error-alert'
import { EmptyState } from '@/components/empty-state'
import { PageContainer } from '@/components/page-container'
import { TenantChooser } from '@/components/tenant-chooser'
import { PageHeader } from '@/app/pageHeaderContext'
import { getPlayerYearReviewPromise, type YearReview } from '@/app/api'
import { useTenantScope } from '@/app/tenantScopeContext'
import { useGames } from '@/app/gamesContext'
import { useNameResolver } from '@/hooks/useNameResolver'
import { useAsyncResource } from '@/hooks/useAsyncResource'
import { buildYearReviewCards, resolveYearReviewYear, type YearReviewCard } from '@/components/year-review/cards'
import { YearReviewDeck } from '@/components/year-review/deck'
import { YearReviewCardView } from '@/components/year-review/card'

// The «Итоги года» page (ADR-40): /players/year-review?id=<player>&tenant=<tenant>&year=<year>.
// The player and the community come from the URL like the profile's. The year
// is resolved from the URL — the current one when it names none — and written
// straight back, so the URL always names it: a copied link opens the same
// year for whoever follows it. The header's switcher changes it.

function YearSwitcher({ years, year, onChange }: { years: number[]; year: number; onChange: (year: string) => void }) {
    return (
        <Select value={String(year)} onValueChange={onChange}>
            <SelectTrigger className="w-24" aria-label="Год итогов">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {years.map((y) => (
                    <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                ))}
            </SelectContent>
        </Select>
    )
}

function LoadingCard({ year }: { year: number }) {
    return (
        <PageContainer width="form">
            <PageHeader title={`Итоги ${year} года`} icon={<Sparkles className="size-5" />} />
            <Skeleton className="mx-auto aspect-[3/4] w-full max-w-sm rounded-3xl" />
            <Skeleton className="mx-auto h-8 w-44" />
        </PageContainer>
    )
}

function YearReviewPageContent() {
    const searchParams = useSearchParams()
    const id = toBase58ID(searchParams.get('id') ?? '')
    const year = resolveYearReviewYear(searchParams.get('year'))
    // A year the URL lacks or cannot read is written back in place —
    // replaced, not pushed: nothing was navigated to.
    const yearInURL = searchParams.get('year')
    useEffect(() => {
        if (yearInURL === String(year)) return
        setUrlQuery((params) => params.set('year', String(year)), 'replace')
    }, [yearInURL, year])
    const { ready, tenantId, tenant, playerHref } = useTenantScope()
    const { resolvePlayer, resolveGame } = useNameResolver()
    const { games } = useGames()
    const { data: fetched, loading, error } = useAsyncResource<YearReview>(
        () => (id && tenantId ? getPlayerYearReviewPromise(id, { tenant: tenantId, year }) : new Promise<YearReview>(() => {})),
        [id, tenantId, year],
    )
    // A refetch keeps the previous data on screen (useAsyncResource); a review
    // of another year is not that, so it is dropped until the new one lands.
    const review = fetched && fetched.year === year ? fetched : null

    const gameImage = useCallback(
        (gameId: Base58ID) => games.find((g) => g.id === gameId)?.image_url ?? null,
        [games],
    )
    const cards = useMemo(() => (review ? buildYearReviewCards(review, {
        playerName: resolvePlayer(review.player_id),
        tenantName: tenant?.name ?? null,
        referenceName: resolvePlayer(review.terraforming_mars?.reference_player_id ?? ''),
        opponentName: (playerId) => resolvePlayer(playerId),
        gameName: (gameId) => resolveGame(gameId),
        gameImage,
    }) : []), [review, tenant?.name, resolvePlayer, resolveGame, gameImage])

    const years = useMemo(() => review?.available_years ?? [year], [review?.available_years, year])
    const switchYear = useCallback(
        (value: string) => setUrlQuery((params) => params.set('year', value), 'push'),
        [],
    )
    const headerAction = useMemo(
        () => <YearSwitcher years={years} year={year} onChange={switchYear} />,
        [years, year, switchYear],
    )
    // Whose year it is joins the title once the review is in: the cover card
    // says it too, but only while it is the card on screen.
    const title = review ? `Итоги ${year} года — ${resolvePlayer(review.player_id)}` : `Итоги ${year} года`
    const header = <PageHeader title={title} icon={<Sparkles className="size-5" />} action={headerAction} />
    const profileHref = playerHref(id ?? '')

    if (!id) {
        return (
            <PageContainer width="narrow">
                {header}
                <EmptyState icon={Sparkles} title="Игрок не указан" />
            </PageContainer>
        )
    }
    // The tenant scope settles within the first ticks; hold the skeleton
    // rather than flash another community's numbers (as the profile does).
    if (!ready) return <LoadingCard year={year} />
    // With no community chosen the chooser substitutes the content (ADR-36
    // phase 7) — the review is tenant-scoped and never defaults to one. This
    // comes before the loading check: without a tenant nothing is fetched,
    // so the read would stay pending for good.
    if (!tenantId) {
        return (
            <PageContainer width="narrow">
                {header}
                <div className="py-8">
                    <TenantChooser />
                </div>
            </PageContainer>
        )
    }
    if (loading) return <LoadingCard year={year} />
    if (error) {
        return (
            <PageContainer width="narrow">
                {header}
                <ErrorAlert message={error} />
            </PageContainer>
        )
    }

    const copyLink = async () => {
        try {
            await navigator.clipboard.writeText(window.location.href)
            toast.success('Ссылка скопирована')
        } catch {
            toast.error('Не удалось скопировать ссылку')
        }
    }
    // Below the controls, per card: the reading hint, which the finale yields
    // to its actions.
    const renderFooter = (card: YearReviewCard) => (
        card.id === 'finale' ? (
            <div className="flex flex-wrap justify-center gap-2">
                <Button asChild size="sm">
                    <Link href={profileHref}>К профилю</Link>
                </Button>
                <Button size="sm" variant="outline" onClick={copyLink}>
                    <Link2 /> Скопировать ссылку
                </Button>
            </div>
        ) : (
            <p className="text-center text-xs text-muted-foreground">
                Листайте свайпом, стрелками или клавишами ← →
            </p>
        )
    )

    if (cards.length === 0) {
        const otherYears = (review?.available_years ?? []).filter((y) => y !== year)
        return (
            <PageContainer width="narrow">
                {header}
                <EmptyState
                    icon={Sparkles}
                    title={`В ${year} году партий не было`}
                    action={(
                        <Button asChild size="sm" variant="outline">
                            <Link href={profileHref}>К профилю</Link>
                        </Button>
                    )}
                >
                    {otherYears.length > 0 ? <>Есть итоги за {otherYears.join(', ')}</> : undefined}
                </EmptyState>
            </PageContainer>
        )
    }

    return (
        <PageContainer width="form">
            {header}
            <YearReviewDeck
                key={year}
                cards={cards}
                renderCard={(card) => <YearReviewCardView card={card} />}
                renderFooter={renderFooter}
            />
        </PageContainer>
    )
}

export default function PlayerYearReviewPage() {
    return (
        <Suspense fallback={<LoadingCard year={resolveYearReviewYear(null)} />}>
            <YearReviewPageContent />
        </Suspense>
    )
}
