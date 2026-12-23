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
    matchesLabel,
    participantsLabel,
    planEntryLabel,
    planPreview,
    roundLabel,
    roundsLabel,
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
 * The bracket shape picker (ADR-44; ADR-26 §UI). The valid plans are a pure
 * function of (participant count, pool) — fetched from the SAVED tournament
 * state, so the list refreshes right after a config save.
 *
 * The default list is fairness-ranked with one plan per shape; «Сетка»,
 * «Столы» and «Матчи» narrow the returned representatives client-side, so the
 * request is refetched only when the pool or the participant list changes.
 * «Ещё фильтры» switches to the legacy list — every plan, with the six chip
 * rows that travel as query parameters, so the server's plan cap always
 * applies to the current condition.
 * Starting is blocked while the registration editor holds unsaved changes —
 * plans describe the saved configuration, so a start would drop the draft.
 */

type Family = "single" | "double";
type ByeFilter = "any" | "with" | "without";
type RematchFilter = "any" | "with" | "without";

function toggleIn<T>(list: T[], v: T): T[] {
    return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

/** Whether an entry passes the «Сетка», «Столы» and «Матчи» selections. */
function matchesGrouped(entry: BracketPlanEntry, families: Family[], sizes: number[], matches: number[]): boolean {
    if (families.length > 0 && !families.includes(entry.plan.elimination)) return false;
    if (sizes.length > 0 && !sizes.includes(entry.shape.dominant_size)) return false;
    if (matches.length > 0 && !matches.includes(entry.shape.tables)) return false;
    return true;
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
    // The saved pool + participant count determine the default list.
    const poolKey = useMemo(() => JSON.stringify(t.games), [t.games]);

    const [families, setFamilies] = useState<Family[]>([]);
    const [sizes, setSizes] = useState<number[]>([]);
    const [matches, setMatches] = useState<number[]>([]);
    const [legacyOpen, setLegacyOpen] = useState(false);
    const [roundsFilter, setRoundsFilter] = useState<number[]>([]);
    const [byeFilter, setByeFilter] = useState<ByeFilter>("any");
    const [shapeFilter, setShapeFilter] = useState<string[]>([]);
    const [advanceFilter, setAdvanceFilter] = useState<number[]>([]);
    const [rematchFilter, setRematchFilter] = useState<RematchFilter>("any");
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [starting, setStarting] = useState(false);
    const [error2, setError2] = useState("");

    const legacyFilters: BracketPlanFilters = useMemo(
        () => ({
            grouped: false,
            elimination: families.length > 0 ? families : undefined,
            rounds: roundsFilter.length > 0 ? roundsFilter : undefined,
            byes: byeFilter !== "any" ? byeFilter : undefined,
            first_shapes: shapeFilter.length > 0 ? shapeFilter : undefined,
            advances: advanceFilter.length > 0 ? advanceFilter : undefined,
            rematches: rematchFilter !== "any" ? rematchFilter : undefined,
        }),
        [families, roundsFilter, byeFilter, shapeFilter, advanceFilter, rematchFilter],
    );
    const legacyFiltersKey = JSON.stringify(legacyFilters);

    const { data, loading, error } = useAsyncResource(async () => {
        if (!eligible) return null;
        return legacyOpen
            ? getTournamentBracketPlansPromise(t.id, legacyFilters)
            : getTournamentBracketPlansPromise(t.id);
    }, [t.id, poolKey, participants.length, eligible, legacyOpen, legacyFiltersKey]);

    const [selectedCanon, setSelectedCanon] = useState<string | null>(null);
    // The selection survives refetches by identity: a plan still offered
    // under the narrowed filters stays picked.
    const listed = data?.plans ?? [];
    const entries = legacyOpen
        ? listed.filter((e) => families.length === 0 || families.includes(e.plan.elimination))
        : listed.filter((e) => matchesGrouped(e, families, sizes, matches));
    const selected: BracketPlanEntry | undefined =
        entries.find((e) => JSON.stringify(e.plan) === selectedCanon);
    const plan: TournamentPlan | null = selected?.plan ?? null;

    // A fresh pool or participant list invalidates the chips — reset them
    // during render, the moment the new configuration is first seen.
    const [configFor, setConfigFor] = useState(`${poolKey}|${participants.length}`);
    if (eligible && `${poolKey}|${participants.length}` !== configFor) {
        setConfigFor(`${poolKey}|${participants.length}`);
        setFamilies([]);
        setSizes([]);
        setMatches([]);
        setRoundsFilter([]);
        setByeFilter("any");
        setShapeFilter([]);
        setAdvanceFilter([]);
        setRematchFilter("any");
        setSelectedCanon(null);
    }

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
    // Every chip of a row stays on show; one goes dim while no representative
    // has its value under the other rows' selections, so no combination of
    // the three controls empties the list.
    const familyOnOffer = (f: Family): boolean => legacyOpen || families.includes(f)
        || listed.some((e) => e.plan.elimination === f && matchesGrouped(e, [], sizes, matches));
    const sizeOnOffer = (s: number): boolean => sizes.includes(s)
        || listed.some((e) => e.shape.dominant_size === s && matchesGrouped(e, families, [], matches));
    const matchOnOffer = (m: number): boolean => matches.includes(m)
        || listed.some((e) => e.shape.tables === m && matchesGrouped(e, families, sizes, []));
    // The badges the list carries, best to worst: the legend under the hint.
    const hasFair = entries.some((e) => e.fairness.equal);
    const worstSpread = entries.reduce(
        (worst, e) => (e.fairness.equal ? worst : Math.max(worst, e.fairness.spread)),
        1,
    );
    const legacyFilterActive = families.length > 0 || roundsFilter.length > 0 || byeFilter !== "any"
        || shapeFilter.length > 0 || advanceFilter.length > 0 || rematchFilter !== "any";
    const longest = listed.reduce((n, e) => Math.max(n, e.shape.tables), 0);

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
                        active: in the legacy list facets only describe the
                        explored families, so the selected family's facet alone
                        must not hide the chip that would unselect it. */}
                    {(families.length > 0 || facets.eliminations.length > 1) && (
                        <FilterRow label="Сетка">
                            <FilterChip
                                active={families.includes("single")}
                                disabled={!familyOnOffer("single")}
                                onClick={() => setFamilies(toggleIn(families, "single"))}
                            >
                                Одиночное выбывание
                            </FilterChip>
                            <FilterChip
                                active={families.includes("double")}
                                disabled={!familyOnOffer("double")}
                                onClick={() => setFamilies(toggleIn(families, "double"))}
                            >
                                Двойное выбывание
                            </FilterChip>
                        </FilterRow>
                    )}
                    {!legacyOpen && (facets.table_sizes.length > 1 || sizes.length > 0) && (
                        <FilterRow
                            label="Столы"
                            hint="Преобладающий размер столов формы. Отдельные столы — чаще всего финал — могут быть больше или меньше."
                        >
                            {facets.table_sizes.map((s) => (
                                <FilterChip
                                    key={s}
                                    active={sizes.includes(s)}
                                    disabled={!sizeOnOffer(s)}
                                    onClick={() => setSizes(toggleIn(sizes, s))}
                                >
                                    По {s}
                                </FilterChip>
                            ))}
                        </FilterRow>
                    )}
                    {!legacyOpen && (facets.match_counts.length > 1 || matches.length > 0) && (
                        <FilterRow
                            label="Матчи"
                            hint="Сколько столов будет сыграно за весь турнир. Меньше — турнир короче, больше — каждый сыграет больше партий."
                        >
                            {facets.match_counts.map((m) => (
                                <FilterChip
                                    key={m}
                                    active={matches.includes(m)}
                                    disabled={!matchOnOffer(m)}
                                    onClick={() => setMatches(toggleIn(matches, m))}
                                >
                                    {matchesLabel(m)}
                                </FilterChip>
                            ))}
                        </FilterRow>
                    )}
                    {legacyOpen && (
                        <>
                            {facets.round_counts.length > 1 && (
                                <FilterRow
                                    label="Раунды"
                                    hint="Сколько этапов займёт турнир по расписанию: раунды, которые играются одновременно (верхняя и нижняя сетка), считаются одним — как колонки в предпросмотре. Для одиночного выбывания это просто число раундов."
                                >
                                    {facets.round_counts.map((n) => (
                                        <FilterChip
                                            key={n}
                                            active={roundsFilter.includes(n)}
                                            onClick={() => setRoundsFilter(toggleIn(roundsFilter, n))}
                                        >
                                            {roundsLabel(n)}
                                        </FilterChip>
                                    ))}
                                </FilterRow>
                            )}
                            {facets.advances.length > 1 && (
                                <FilterRow
                                    label="Продвижение"
                                    hint="Сколько игроков выходит из каждого стола в следующий раунд — в превью это «→ N». Относится к каждому раунду, кроме финала: он всегда оставляет одного чемпиона."
                                >
                                    {facets.advances.map((n) => (
                                        <FilterChip
                                            key={n}
                                            active={advanceFilter.includes(n)}
                                            onClick={() => setAdvanceFilter(toggleIn(advanceFilter, n))}
                                        >
                                            По {n}
                                        </FilterChip>
                                    ))}
                                </FilterRow>
                            )}
                            {facets.has_byes && !facets.all_byes && (
                                <FilterRow
                                    label="Баи"
                                    hint="Бай — пропуск первого раунда без игры: когда участников нельзя расставить по полным столам так, чтобы сетка сошлась, первый раунд играют за меньшим числом столов, а остальные начинают сразу со второго. Пропустить больше одного раунда нельзя."
                                >
                                    <FilterChip
                                        active={byeFilter === "with"}
                                        onClick={() => setByeFilter(byeFilter === "with" ? "any" : "with")}
                                    >
                                        С баями
                                    </FilterChip>
                                    <FilterChip
                                        active={byeFilter === "without"}
                                        onClick={() => setByeFilter(byeFilter === "without" ? "any" : "without")}
                                    >
                                        Без баев
                                    </FilterChip>
                                </FilterRow>
                            )}
                            {facets.first_shapes.length > 1 && (
                                <FilterRow label="Первый раунд">
                                    {facets.first_shapes.map((s) => (
                                        <FilterChip
                                            key={s}
                                            active={shapeFilter.includes(s)}
                                            onClick={() => setShapeFilter(toggleIn(shapeFilter, s))}
                                        >
                                            {s}
                                        </FilterChip>
                                    ))}
                                </FilterRow>
                            )}
                            {facets.has_rematches && !facets.all_rematches && (
                                <FilterRow
                                    label="Повторы"
                                    hint="Без повторов: каждый новый стол собирается из игроков с разных столов прошлого раунда — те, кто играл вместе, сразу не встретятся. С повторами: возможен стол, где снова играют игроки одного стола прошлого раунда."
                                >
                                    <FilterChip
                                        active={rematchFilter === "without"}
                                        onClick={() => setRematchFilter(rematchFilter === "without" ? "any" : "without")}
                                    >
                                        Без повторов
                                    </FilterChip>
                                    <FilterChip
                                        active={rematchFilter === "with"}
                                        onClick={() => setRematchFilter(rematchFilter === "with" ? "any" : "with")}
                                    >
                                        С повторами
                                    </FilterChip>
                                </FilterRow>
                            )}
                        </>
                    )}
                    {/* The legacy list is a completeness aid over the same
                        plans: it has nothing to show when the pool yields none. */}
                    {listed.length > 0 && (
                        <div>
                            <FilterChip
                                active={legacyOpen}
                                onClick={() => setLegacyOpen(!legacyOpen)}
                            >
                                Ещё фильтры
                            </FilterChip>
                        </div>
                    )}
                    {listed.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                            {legacyFilterActive
                                ? "Под выбранные фильтры не подходит ни одна форма — снимите часть фильтров."
                                : "Для этого пула игр и числа участников форм сетки нет — измените пул (добавьте игры с другой вместимостью) или список участников."}
                        </p>
                    ) : entries.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                            Под выбранные фильтры не подходит ни одна форма — снимите часть фильтров.
                        </p>
                    ) : (
                        <>
                            {facets.fair_eliminations.length === 0 && (
                                <p className="text-sm text-muted-foreground">
                                    {`Для ${participantsLabel(participants.length)} с такими играми равных шансов добиться нельзя${legacyOpen ? "" : " — ниже самые близкие формы"}.`}
                                </p>
                            )}
                            <div className="flex items-center gap-2 flex-wrap">
                                {/* w-28 keeps the legend's labels in one column with the rows above. */}
                                <span className="inline-flex w-28 shrink-0 items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
                                    Шансы
                                    <HelpHint label="Что значит «равные шансы»?">
                                        При равной силе игроков у каждого места в первом раунде одинаковые
                                        шансы стать чемпионом. «×1,33» значит, что у самого удачного места
                                        шансы в 1,33 раза выше, чем у самого неудачного.
                                    </HelpHint>
                                </span>
                                {hasFair && <FairnessBadge fairness={{ equal: true, spread: 1 }} />}
                                {worstSpread > 1 && <FairnessBadge fairness={{ equal: false, spread: worstSpread }} />}
                            </div>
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
                                    {entries.map((e) => {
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
                            {legacyOpen
                                ? `Показаны первые ${data.plans.length} вариантов (лимит ${data.cap}) — всего больше.`
                                : longest > 0
                                    ? `Поиск остановлен на лимите — показаны формы до ${matchesLabel(longest)}.`
                                    : "Поиск остановлен на лимите — формы не найдены."}
                        </p>
                    )}
                    {plan && selected && (
                        <div className="rounded-xl border p-3">
                            <h3 className="mb-2 text-sm font-semibold">Предпросмотр выбранной формы</h3>
                            <PlanBracketPreview plan={plan} />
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
            {/* w-28 fits the longest label («Продвижение» + the hint icon);
                anything narrower lets the icon overflow onto the chips. */}
            <span className="inline-flex w-28 shrink-0 items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
                {label}
                {hint && <HelpHint label={`Что значит «${label}»?`}>{hint}</HelpHint>}
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">{children}</div>
        </div>
    );
}

function FilterChip({
    active,
    disabled,
    onClick,
    children,
}: {
    active: boolean;
    /** Off offer: no representative has this value under the other selections. */
    disabled?: boolean;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={onClick}
            className={cn(
                "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none",
                active
                    ? "border-transparent bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                "disabled:opacity-50 disabled:pointer-events-none",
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
 * A listed entry: its round chips, then what tells the shapes apart — «3
 * матча · 2 раунда · столы по 4» — with the fairness badge. The trigger shows
 * the chips alone.
 */
function PlanOption({ entry, details = true }: { entry: BracketPlanEntry; details?: boolean }) {
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <PlanChips plan={entry.plan} />
            {details && (
                <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">{planEntryLabel(entry.shape)}</span>
                    <FairnessBadge fairness={entry.fairness} />
                </div>
            )}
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
