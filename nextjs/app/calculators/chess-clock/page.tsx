"use client"

import React, { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { useLocalStorage } from "@/hooks/useLocalStorage"
import { useWakeLock } from "@/hooks/useWakeLock"
import { Button } from "@/components/ui/button"
import { Pause } from "lucide-react"
import { PageHeader } from "@/app/pageHeaderContext"
import {
    type ChessClockState,
    type PlayerConfig,
    type TimerMode,
    LS_KEY,
    INITIAL_STATE,
    getTimerMs,
    getTotalMs,
} from "./types"
import { TimerLayout, PauseMenu, SetupScreen } from "./components"

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function ChessClockPage() {
    const [state, setState] = useLocalStorage<ChessClockState>(LS_KEY, INITIAL_STATE)
    const [nowMs, setNowMs] = useState(() => Date.now())
    const wakeLock = useWakeLock()
    const router = useRouter()

    // Tick interval for display
    useEffect(() => {
        if (state.phase !== "playing") return
        const id = setInterval(() => setNowMs(Date.now()), 100)
        return () => clearInterval(id)
    }, [state.phase])

    // The screen stays awake for the whole game (playing and paused); the
    // lock is only released when returning to setup or leaving the page.
    const { acquire, release } = wakeLock;
    useEffect(() => {
        if (state.phase === "setup") {
            release()
        } else {
            acquire()
        }
    }, [state.phase, acquire, release])

    function handleStart(
        players: PlayerConfig[],
        mode: TimerMode,
        initialMs: number,
        incrementMs: number
    ) {
        const now = Date.now()
        setState({
            phase: "playing",
            players,
            mode,
            initialTimeMs: initialMs,
            incrementMs,
            activePlayerIndex: 0,
            baseTimersMs: players.map(() => (mode === "countdown" ? initialMs : 0)),
            turnsPlayed: players.map(() => 0),
            activeSince: now,
            totalBaseMs: 0,
            totalSince: now,
        })
    }

    // Tapping a sector passes the turn to that player. Tapping the active
    // player's own sector moves the turn to the next one in order.
    function handlePassTurn(target: number) {
        if (state.phase !== "playing") return
        const now = Date.now()
        const N = state.players.length
        if (N === 0) return
        const current = state.activePlayerIndex
        const next = target === current ? (current + 1) % N : target
        const newBaseTimers = [...state.baseTimersMs]
        newBaseTimers[current] = getTimerMs(state, current, now)
        const newTurnsPlayed = [...state.turnsPlayed]
        newTurnsPlayed[current] += 1
        if (state.mode === "countdown" && newTurnsPlayed[next] > 0) {
            newBaseTimers[next] += state.incrementMs
        }
        setState({
            ...state,
            baseTimersMs: newBaseTimers,
            turnsPlayed: newTurnsPlayed,
            activePlayerIndex: next,
            activeSince: now,
        })
    }

    function handlePause() {
        const now = Date.now()
        const newBaseTimers = [...state.baseTimersMs]
        newBaseTimers[state.activePlayerIndex] = getTimerMs(
            state,
            state.activePlayerIndex,
            now
        )
        setState({
            ...state,
            phase: "paused",
            baseTimersMs: newBaseTimers,
            activeSince: null,
            totalBaseMs: getTotalMs(state, now),
            totalSince: null,
        })
    }

    function handleResume() {
        const now = Date.now()
        setState({ ...state, phase: "playing", activeSince: now, totalSince: now })
    }

    function handleRestart() {
        setState(INITIAL_STATE)
    }

    function handleAdjustTimer(i: number, deltaMs: number) {
        const newBaseTimers = [...state.baseTimersMs]
        newBaseTimers[i] = (newBaseTimers[i] ?? 0) + deltaMs
        setState({ ...state, baseTimersMs: newBaseTimers })
    }

    function handleSetActive(i: number) {
        setState({ ...state, activePlayerIndex: i })
    }

    if (state.phase === "setup") {
        return (
            <>
                <PageHeader title="Шахматные часы" />
                <SetupScreen state={state} onStart={handleStart} />
            </>
        )
    }

    return (
        <>
            <div
                className="fixed inset-0 z-50 bg-background overflow-hidden"
            >
                <div className="h-full relative">
                    <TimerLayout
                        state={state}
                        nowMs={nowMs}
                        onPassTurn={handlePassTurn}
                    />

                    {/* Center pause button — the only control on the clock face */}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <Button
                            variant="outline"
                            size="icon"
                            aria-label="Пауза"
                            className="pointer-events-auto w-14 h-14 rounded-full shadow-lg bg-background/90 backdrop-blur-sm border-2"
                            disabled={state.phase === "paused"}
                            onClick={(e) => {
                                e.stopPropagation()
                                handlePause()
                            }}
                        >
                            <Pause className="h-6 w-6" />
                        </Button>
                    </div>
                </div>
            </div>

            <PauseMenu
                open={state.phase === "paused"}
                state={state}
                onResume={handleResume}
                onRestart={handleRestart}
                onQuit={() => router.push("/calculators")}
                onAdjustTimer={handleAdjustTimer}
                onSetActive={handleSetActive}
            />
        </>
    )
}
