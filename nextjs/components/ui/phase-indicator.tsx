import * as React from "react"
import { Check } from "lucide-react"

import { cn } from "@/lib/utils"

type Phase = {
  /** The flow's own phase value. */
  id: string
  label: React.ReactNode
}

/**
 * The ordered phases of a flow with the current one highlighted: an `<ol>`,
 * so the order and the position survive without the styling. Each phase
 * carries `data-state="done" | "current" | "pending"`, the current one also
 * `aria-current="step"`.
 *
 * Phones get a vertical timeline (the names stay full-size); from `sm` up it
 * is a horizontal strip. `description` — the current phase's instruction —
 * sits under the current phase's name on the timeline and below the strip
 * when horizontal, where the strip already names the phase.
 */
function PhaseIndicator({
  phases,
  current,
  description,
  label,
  className,
}: {
  /** The phases in order. */
  phases: Phase[]
  /** The current phase's id: the phases before it are done, the rest pending. */
  current: string
  /** The current phase's instruction. */
  description?: React.ReactNode
  /** Spoken name of the list. */
  label: string
  className?: string
}) {
  const currentIndex = phases.findIndex((phase) => phase.id === current)
  const isKnown = currentIndex >= 0

  return (
    <div
      data-slot="phase-indicator"
      className={cn("sm:space-y-2", className)}
    >
      <ol aria-label={label} className="flex flex-col gap-2 sm:flex-row sm:gap-0">
        {phases.map((phase, index) => {
          const state =
            index < currentIndex ? "done" : index === currentIndex ? "current" : "pending"
          const isCurrent = state === "current"
          const isLast = index === phases.length - 1

          return (
            <li
              key={phase.id}
              data-slot="phase"
              data-state={state}
              aria-current={isCurrent ? "step" : undefined}
              className="relative flex min-w-0 gap-2 sm:flex-1 sm:flex-col sm:items-center sm:gap-1 sm:text-center"
            >
              {/* Connectors run node centre to node centre under the opaque
                  nodes: down the timeline on phones, between the nodes from
                  sm up. */}
              {!isLast && (
                <span
                  aria-hidden
                  data-slot="phase-connector"
                  className={cn(
                    "absolute top-2.5 -bottom-4.5 left-[9px] w-0.5 sm:hidden",
                    index < currentIndex ? "bg-success" : "bg-muted-foreground/40"
                  )}
                />
              )}
              {index > 0 && (
                <span
                  aria-hidden
                  data-slot="phase-connector"
                  className={cn(
                    "absolute top-3 right-1/2 -left-1/2 hidden h-0.5 -translate-y-1/2 sm:block",
                    index <= currentIndex ? "bg-success" : "bg-muted-foreground/40"
                  )}
                />
              )}
              <span
                data-slot="phase-node"
                className={cn(
                  "relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full border-2 bg-card sm:size-6",
                  state === "done" && "border-success text-success",
                  state === "current" &&
                    "border-primary bg-primary text-primary-foreground ring-4 ring-primary/20",
                  state === "pending" && "border-muted-foreground/40 text-muted-foreground"
                )}
              >
                {state === "done" && <Check className="size-3 sm:size-3.5" />}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5 sm:items-center">
                <span
                  data-slot="phase-label"
                  className={cn(
                    "text-sm leading-5",
                    isCurrent ? "font-semibold" : "font-normal",
                    state === "pending" && "text-muted-foreground"
                  )}
                >
                  {phase.label}
                </span>
                {isCurrent && description && (
                  <span className="text-sm leading-5 sm:hidden">{description}</span>
                )}
              </span>
            </li>
          )
        })}
      </ol>
      {/* Horizontal layout: the strip above already names the current phase,
          so only its instruction goes here. */}
      {isKnown && description && (
        <p
          data-slot="phase-description"
          className="hidden text-sm leading-5 sm:block"
        >
          {description}
        </p>
      )}
    </div>
  )
}

export { PhaseIndicator }
