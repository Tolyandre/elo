"use client";

import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type {
    BracketPlanEntry,
    BracketPlanFairness,
    BracketPlanFilters,
    PlanRound,
    Tournament,
    TournamentPlan,
} from "@/app/api";
import {
    getTournamentBracketPlansPromise,
    startTournamentPromise,
} from "@/app/api";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import {
    eliminationShortLabel,
    fairnessLabel,
    participantsLabel,
    planEntryLabel,
    planPreview,
    roundLabel,
    seatOddsRows,
} from "../labels";
import { PlanBracketPreview } from "../plan-bracket-preview";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { HelpHint } from "@/components/help-hint";
import { cn } from "@/lib/utils";

/**
 * The bracket shape picker (ADR-44; ADR-26 §UI). The plans are a pure
 * function of (participant count, pool) — fetched from the SAVED tournament
 * state, so the list refreshes right after a config save.
 *
 * The picker lists every plan, the fairest first, up to the server's cap.
 * «Сетка» and «Преобладающий размер стола» narrow it on the server: the cap
 * keeps the fairest plans of the whole list, so a filter applied here would
 * only see those. The facets describe the plans before the two filters, so
 * every chip stays on offer. The chosen plan's fairness stands under its
 * preview.
 * Starting is blocked while the registration editor holds unsaved changes —
 * plans describe the saved configuration, so a start would drop the draft.
 */

type Family = "single" | "double";

function toggleIn<T>(list: T[], v: T): T[] {
    return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export function ShapePicker({
    tournament: t,
    unsavedChanges,
    onStarted,
}: {
    tournament: Tournament;
    /** True while the registration editor has a draft differing from the saved tournament. */
    unsavedChanges?: boolean;
    onStarted: () => void;
}) {
    const participants = t.participant_ids ?? [];
    const eligible = t.games.length > 0 && participants.length >= 2;
    // The saved pool + participant count determine the plans.
    const poolKey = useMemo(() => JSON.stringify(t.games), [t.games]);

    const [families, setFamilies] = useState<Family[]>([]);
    const [sizes, setSizes] = useState<number[]>([]);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [starting, setStarting] = useState(false);
    const [error2, setError2] = useState("");
    const [selectedCanon, setSelectedCanon] = useState<string | null>(null);

    const filters: BracketPlanFilters = useMemo(
        () => ({
            grouped: false,
            elimination: families.length > 0 ? families : undefined,
            dominant_sizes: sizes.length > 0 ? sizes : undefined,
        }),
        [families, sizes],
    );
    const filtersKey = JSON.stringify(filters);

    const { data, loading, error } = useAsyncResource(async () => {
        if (!eligible) return null;
        return getTournamentBracketPlansPromise(t.id, filters);
    }, [t.id, poolKey, participants.length, eligible, filtersKey]);

    // A fresh pool or participant list invalidates the chips — reset them
    // during render, the moment the new configuration is first seen.
    const [configFor, setConfigFor] = useState(`${poolKey}|${participants.length}`);
    if (eligible && `${poolKey}|${participants.length}` !== configFor) {
        setConfigFor(`${poolKey}|${participants.length}`);
        setFamilies([]);
        setSizes([]);
        setSelectedCanon(null);
    }

    // The selection survives refetches by identity: a plan still offered
    // under the filters stays picked.
    const listed = data?.plans ?? [];
    const selected: BracketPlanEntry | undefined =
        listed.find((e) => JSON.stringify(e.plan) === selectedCanon);
    const plan: TournamentPlan | null = selected?.plan ?? null;

    const start = async () => {
        if (!plan) return;
        setStarting(true);
        setError2("");
        try {
            await startTournamentPromise(t.id, plan);
            setConfirmOpen(false);
            onStarted();
        } catch (err) {
            setError2(err instanceof Error ? err.message : String(err));
        } finally {
            setStarting(false);
        }
    };

    if (!eligible) {
        return (
            <div className="pt-4 border-t space-y-1">
                <h2 className="font-semibold">Форма сетки</h2>
                <p className="text-sm text-muted-foreground">
                    Сохраните пул игр и минимум двух участников — появятся допустимые формы сетки.
                </p>
            </div>
        );
    }

    const facets = data?.facets;
    const filterActive = families.length > 0 || sizes.length > 0;
    // A selected size stays clickable even when the filtered families have
    // no plan of that size.
    const sizeChips = [...new Set([...(facets?.table_sizes ?? []), ...sizes])].sort((a, b) => a - b);
    const hasFair = listed.some((e) => e.fairness.equal);

    return (
        <div className="pt-4 border-t space-y-3">
            <h2 className="font-semibold">Форма сетки</h2>
            <p className="text-xs text-muted-foreground">
                Варианты сеток зависят от числа участников и количества мест в каждой игре.
            </p>
            {loading && <Skeleton className="h-24 w-full rounded-xl" />}
            {error && (
                <p className="text-sm text-muted-foreground">
                    Не удалось перечислить формы сетки — проверьте пул и участников.
                </p>
            )}
            {data && facets && (
                <>
                    {/* The family row stays visible while a family filter is
                        active: with one family requested the facets describe
                        it alone, so the other family's chip must not look to
                        them for its offer — it stays clickable to switch. */}
                    {(families.length > 0 || facets.eliminations.length > 1) && (
                        <FilterRow label="Сетка">
                            <FilterChip
                                active={families.includes("single")}
                                onClick={() => setFamilies(toggleIn(families, "single"))}
                            >
                                Одиночное выбывание
                            </FilterChip>
                            <FilterChip
                                active={families.includes("double")}
                                onClick={() => setFamilies(toggleIn(families, "double"))}
                            >
                                Двойное выбывание
                            </FilterChip>
                        </FilterRow>
                    )}
                    {(sizes.length > 0 || facets.table_sizes.length > 1) && (
                        <FilterRow
                            label="Преобладающий размер стола"
                            hint="Размер, за которым играется больше всего столов формы. Отдельные столы — чаще всего финал — могут быть больше или меньше."
                        >
                            {sizeChips.map((s) => (
                                <FilterChip
                                    key={s}
                                    active={sizes.includes(s)}
                                    onClick={() => setSizes(toggleIn(sizes, s))}
                                >
                                    По {s}
                                </FilterChip>
                            ))}
                        </FilterRow>
                    )}
                    {listed.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                            {filterActive
                                ? "Под выбранные фильтры не подходит ни одна форма — снимите часть фильтров."
                                : "Для этого пула игр и числа участников форм сетки нет — измените пул (добавьте игры с другой вместимостью) или список участников."}
                        </p>
                    ) : (
                        <>
                            {!hasFair && (
                                <p className="text-sm text-muted-foreground">
                                    {filterActive
                                        ? "С такими фильтрами равных шансов нет — в начале списка самые близкие формы."
                                        : `Для ${participantsLabel(participants.length)} с такими играми равных шансов добиться нельзя — в начале списка самые близкие формы.`}
                                </p>
                            )}
                            <Select
                                // Controlled with "" as the no-selection value: the
                                // config reset (fresh pool/participants after a
                                // save) must clear the displayed choice — leaving
                                // value undefined would let Radix keep its stale
                                // internal selection as an uncontrolled widget.
                                value={selectedCanon ?? ""}
                                onValueChange={(v) => setSelectedCanon(v)}
                            >
                                {/* The value node must stay mounted: Radix's
                                    item-aligned positioning anchors on it and
                                    silently skips placement without it. Its
                                    children are the plan's chips, so the trigger's
                                    single-line clamp is defeated with an explicit
                                    block display (the clamp needs -webkit-box). */}
                                <SelectTrigger className="w-full data-[size=default]:h-auto min-h-9 py-2 [&>[data-slot=select-value]]:block!">
                                    <SelectValue placeholder="Выберите форму сетки">
                                        {selected && <PlanOption entry={selected} details={false} />}
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {listed.map((e) => {
                                        const canon = JSON.stringify(e.plan);
                                        return (
                                            <SelectItem
                                                key={canon}
                                                value={canon}
                                                // The chips are not plain text — keep
                                                // typeahead working off the text form.
                                                textValue={`${planPreview(e.plan)}, ${planEntryLabel(e.shape)}, ${fairnessLabel(e.fairness)}`}
                                            >
                                                <PlanOption entry={e} />
                                            </SelectItem>
                                        );
                                    })}
                                </SelectContent>
                            </Select>
                        </>
                    )}
                    {data.truncated && (
                        <p className="text-xs text-muted-foreground">
                            {`Показаны первые ${data.plans.length} вариантов (лимит ${data.cap}) — всего больше.`}
                        </p>
                    )}
                    {plan && selected && (
                        <div className="space-y-3 rounded-xl border p-3">
                            <h3 className="text-sm font-semibold">Предпросмотр выбранной формы</h3>
                            <PlanBracketPreview plan={plan} />
                            <div className="space-y-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                    {/* w-32 lines the label up with the rows above. */}
                                    <span className="inline-flex w-32 shrink-0 items-center gap-1 text-xs text-muted-foreground">
                                        Справедливость
                                        <HelpHint label="Что значит «справедливость»?">
                                            Насколько форма выравнивает шансы на победу. При равной силе
                                            игроков у каждого места в первом раунде одинаковые шансы стать
                                            чемпионом. «Несправедливо до ×1,33» значит, что у самого удачного
                                            места шансы в 1,33 раза выше, чем у самого неудачного — ниже
                                            эти шансы перечислены по столам первого раунда. Список форм
                                            выстроен от самых справедливых.
                                        </HelpHint>
                                    </span>
                                    <FairnessBadge fairness={selected.fairness} />
                                </div>
                                <SeatOddsList entry={selected} />
                            </div>
                        </div>
                    )}
                    {error2 && <div className="text-destructive text-sm">{error2}</div>}
                    {unsavedChanges && (
                        <p className="text-sm text-warning">
                            Есть несохранённые изменения конфигурации — сохраните их, прежде чем начинать турнир.
                        </p>
                    )}
                    <Button
                        size="sm"
                        disabled={plan == null || unsavedChanges}
                        onClick={() => setConfirmOpen(true)}
                    >
                        Начать турнир
                    </Button>
                    <ConfirmDialog
                        open={confirmOpen}
                        onOpenChange={setConfirmOpen}
                        title="Начать турнир?"
                        description={
                            plan && selected
                                ? `Сетка: ${eliminationShortLabel(plan.elimination)} — ${planPreview(plan)} — ${planEntryLabel(selected.shape)}, ${fairnessLabel(selected.fairness)}. Регистрация закроется, места первого раунда разыграются случайно — изменить форму будет нельзя.`
                                : undefined
                        }
                        confirmText="Начать"
                        loading={starting}
                        onConfirm={start}
                    />
                </>
            )}
        </div>
    );
}

function FilterRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
    return (
        <div className="flex items-center gap-2 flex-wrap">
            {/* w-32 wraps «Преобладающий размер стола» onto two lines and
                keeps the hint icon off the chips. */}
            <span className="inline-flex w-32 shrink-0 items-center gap-1 text-xs text-muted-foreground">
                {label}
                {hint && <HelpHint label={`Что значит «${label}»?`}>{hint}</HelpHint>}
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">{children}</div>
        </div>
    );
}

function FilterChip({
    active,
    onClick,
    children,
}: {
    active: boolean;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            aria-pressed={active}
            onClick={onClick}
            className={cn(
                "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none",
                active
                    ? "border-transparent bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
            )}
        >
            {children}
        </button>
    );
}

/**
 * The fairness badge of a listed plan (ADR-44): «равные шансы», or how much
 * likelier the best-off starting seat is to win — a warning from twice the
 * odds (×2).
 */
function FairnessBadge({ fairness }: { fairness: Pick<BracketPlanFairness, "equal" | "spread"> }) {
    if (fairness.equal) {
        return <Badge className="bg-success/10 text-success hover:bg-success/10">равные шансы</Badge>;
    }
    if (fairness.spread >= 2) {
        return (
            <Badge className="bg-warning/10 text-warning hover:bg-warning/10">{fairnessLabel(fairness)}</Badge>
        );
    }
    return <Badge variant="outline">{fairnessLabel(fairness)}</Badge>;
}

/**
 * A listed entry: its round chips, then what tells the plans apart — «3
 * матча · 2 раунда · столы по 4» — with the fairness badge. The trigger shows
 * the chips alone.
 */
function PlanOption({ entry, details = true }: { entry: BracketPlanEntry; details?: boolean }) {
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <PlanChips plan={entry.plan} />
            {details && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-xs text-muted-foreground">{planEntryLabel(entry.shape)}</span>
                    <FairnessBadge fairness={entry.fairness} />
                </div>
            )}
        </div>
    );
}

/**
 * What the fairness badge means in chances: the title chance of every
 * starting seat of the chosen plan, one line per first-round table — «Стол
 * 1 · 4 места: по 25%» — and one per bye.
 */
function SeatOddsList({ entry }: { entry: BracketPlanEntry }) {
    const rows = seatOddsRows(entry.plan, entry.fairness.odds);
    return (
        <div className="space-y-1 text-xs">
            <p className="text-muted-foreground">Шанс стать чемпионом:</p>
            <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
                {rows.map((row) => (
                    <div key={row.key} className="contents">
                        <span className="text-muted-foreground">{row.label}</span>
                        <span>{row.shared ? `по ${row.chance}` : row.chance}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

/**
 * A plan as round chips — «Раунд 1: 3+3 → 2» — one chip per round. Single
 * elimination is a single row; double elimination lays the winners chips on
 * the top row with the losers chip of the same round directly beneath, and
 * the final sits in its own column after them, centered between the two
 * rows. The grid shrinks (chips ellipsize) where the narrow trigger cannot
 * fit it; the dropdown item offers its full width.
 */
function PlanChips({ plan }: { plan: TournamentPlan }) {
    if (plan.elimination !== "double") {
        return (
            <div className="flex min-w-0 flex-wrap gap-1">
                {plan.rounds.map((round) => (
                    <RoundChip
                        key={`${round.track}-${round.index}`}
                        round={round}
                        elimination={plan.elimination}
                    />
                ))}
            </div>
        );
    }
    const winners = plan.rounds.filter((r) => r.track === "winners");
    const losers = plan.rounds.filter((r) => r.track === "losers");
    const finals = plan.rounds.filter((r) => r.track === "final");
    const trackColumns = Math.max(winners.length, losers.length);
    return (
        <div
            className="grid min-w-0 gap-1"
            style={{ gridTemplateColumns: `repeat(${trackColumns + finals.length}, minmax(0, max-content))` }}
        >
            {winners.map((round) => (
                <RoundChip
                    key={`winners-${round.index}`}
                    round={round}
                    elimination="double"
                    style={{ gridColumn: round.index, gridRow: 1 }}
                />
            ))}
            {losers.map((round) => (
                <RoundChip
                    key={`losers-${round.index}`}
                    round={round}
                    elimination="double"
                    style={{ gridColumn: round.index, gridRow: 2 }}
                />
            ))}
            {finals.map((round, i) => (
                <RoundChip
                    key={`final-${round.index}`}
                    round={round}
                    elimination="double"
                    style={{
                        gridColumn: trackColumns + 1 + i,
                        gridRow: "1 / span 2",
                        alignSelf: "center",
                    }}
                />
            ))}
        </div>
    );
}

function RoundChip({
    round,
    elimination,
    style,
}: {
    round: PlanRound;
    elimination: TournamentPlan["elimination"];
    style?: CSSProperties;
}) {
    return (
        <span
            style={style}
            className="min-w-0 truncate rounded-full border bg-muted px-2 py-0.5 text-xs"
        >
            {roundLabel(round, elimination)}
        </span>
    );
}
