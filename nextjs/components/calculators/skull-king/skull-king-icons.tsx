// The corner emblems of the Skull King bonus cards, drawn for the bonus
// buttons (bonus-buttons.tsx). Each is a gold coin carrying the mark the card
// prints in its corners: the suit colour under a «14», a character or the
// loot. Flat fills on purpose — they are read at button size (24–32 px),
// where gradients and fine hatching turn to mud.
//
// The icons take `className` like a lucide icon. The app's Button forces every
// svg without a `size-*` class down to 16 px, so size them with one.

import type { SVGProps } from "react";

export type IconProps = Omit<SVGProps<SVGSVGElement>, "children">;

const GOLD = "#f3c74b"; // the coin rim; the crown, the bones and the hilts
const GOLD_EDGE = "#8f630f"; // the rim's outline and the seams between coins
const STEEL = "#edf0f4"; // a blade
const BONE = "#f6efdd"; // the skull
const SOCKET = "#2a1f35"; // the skull's sockets; the coin behind them

type Pt = readonly [number, number];

/** A point at `radius` and `deg` from `center` (0° is right, 90° is down). */
function polar(center: Pt, radius: number, deg: number): Pt {
    return [
        center[0] + radius * Math.cos((deg * Math.PI) / 180),
        center[1] + radius * Math.sin((deg * Math.PI) / 180),
    ];
}

const fmt = ([x, y]: Pt) => `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;

/**
 * Outline of a cutlass blade. Its axis is the quadratic curve from `hilt` to
 * `tip` whose middle is pushed aside by `bow`; the width tapers from `width`
 * at the hilt to the point.
 */
function blade(hilt: Pt, tip: Pt, bow: Pt, width: number, steps = 8): string {
    const control: Pt = [
        (hilt[0] + tip[0]) / 2 + 2 * bow[0],
        (hilt[1] + tip[1]) / 2 + 2 * bow[1],
    ];
    const edge = (side: 1 | -1) =>
        Array.from({ length: steps + 1 }, (_, i) => {
            const t = i / steps;
            const x = (1 - t) ** 2 * hilt[0] + 2 * (1 - t) * t * control[0] + t * t * tip[0];
            const y = (1 - t) ** 2 * hilt[1] + 2 * (1 - t) * t * control[1] + t * t * tip[1];
            const dx = 2 * ((1 - t) * (control[0] - hilt[0]) + t * (tip[0] - control[0]));
            const dy = 2 * ((1 - t) * (control[1] - hilt[1]) + t * (tip[1] - control[1]));
            const half = (side * width * (1 - t) ** 0.8) / 2;
            return [x + (half * dy) / Math.hypot(dx, dy), y - (half * dx) / Math.hypot(dx, dy)] as Pt;
        });
    return `M${[...edge(1), ...edge(-1).reverse()].map(fmt).join("L")}Z`;
}

/**
 * A scallop shell seen from the front: a fan hinged at `hinge`, its rim cut
 * into `bumps` rounded flutes across `spread` degrees, closing on a narrow
 * rounded base.
 */
function scallop(hinge: Pt, radius: number, bumps: number, spread: number): string {
    const from = 270 - spread / 2;
    const step = spread / bumps;
    const flutes = Array.from({ length: bumps }, (_, i) =>
        `Q${fmt(polar(hinge, radius * 1.2, from + step * (i + 0.5)))} ${fmt(polar(hinge, radius, from + step * (i + 1)))}`,
    );
    const base = radius * 0.17;
    return [
        `M${fmt(polar(hinge, radius, from))}`,
        ...flutes,
        `L${fmt([hinge[0] + base, hinge[1]])}`,
        `Q${fmt(hinge)} ${fmt([hinge[0] - base, hinge[1]])}`,
        "Z",
    ].join("");
}

/** A stack of `coins` gold coins `width` wide, its left edge at `x`, standing on `y`. */
function coinStack(x: number, y: number, width: number, coins: number) {
    const thickness = 1.9;
    return Array.from({ length: coins }, (_, i) => (
        <rect
            key={i}
            x={x}
            y={y - thickness - i * 1.5}
            width={width}
            height={thickness}
            rx={0.95}
            fill={i === coins - 1 ? "#f9dc7a" : GOLD}
            stroke={GOLD_EDGE}
            strokeWidth="0.4"
        />
    ));
}

/** The coin every emblem sits on. */
function Coin({ field, children, ...props }: SVGProps<SVGSVGElement> & { field: string }) {
    return (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width={24} height={24} {...props}>
            <circle cx="16" cy="16" r="15.5" fill={GOLD_EDGE} />
            <circle cx="16" cy="16" r="14.6" fill={GOLD} />
            <circle cx="16" cy="16" r="11.7" fill={field} />
            <circle cx="16" cy="16" r="11.7" fill="none" stroke={GOLD_EDGE} strokeWidth="0.5" opacity="0.55" />
            <path d="M4.6 9.4A13.15 13.15 0 0 1 17.1 2.9" stroke="#fbeba6" strokeWidth="1.2" strokeLinecap="round" />
            {children}
        </svg>
    );
}

/** «14» drawn in strokes, not <text>: fonts differ in weight and metrics, and it has to read at 16 px. */
function Fourteen({ ink }: { ink: string }) {
    return (
        <g fill="none" stroke={ink} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8.6 13.1 11.2 10.3v11.4" />
            <path d="M20.7 21.7V10.3l-6.2 8h8.7" />
        </g>
    );
}

/** One cutlass, hilt at the lower left, point at the upper right; the pair is this and its mirror. */
function Cutlass() {
    return (
        <>
            <path d={blade([11.5, 20.5], [23.5, 8.5], [-0.4, -0.4], 2.4)} fill={STEEL} />
            <path d="M9.54 19.34 12.66 22.46" stroke={GOLD} strokeWidth="1.6" strokeLinecap="round" />
            <path d="M11.1 20.9 9.6 22.4" stroke={GOLD} strokeWidth="1.9" strokeLinecap="round" />
            <circle cx="9" cy="23" r="1.15" fill={GOLD} />
        </>
    );
}

const CROSSBONE = (
    <>
        <path d="M8.8 9.8 23.2 22.2" stroke={GOLD} strokeWidth="1.9" strokeLinecap="round" />
        <circle cx="8.16" cy="10.57" r="1.4" fill={GOLD} />
        <circle cx="9.44" cy="9.03" r="1.4" fill={GOLD} />
        <circle cx="22.56" cy="22.97" r="1.4" fill={GOLD} />
        <circle cx="23.84" cy="21.43" r="1.4" fill={GOLD} />
    </>
);

/** Mirrors its children across the coin's vertical axis. */
const MIRROR = "matrix(-1 0 0 1 32 0)";

/** The yellow 14 — the loot chest. */
export function YellowFourteenIcon(props: IconProps) {
    return (
        <Coin field="#f6c948" role="img" aria-label="Жёлтая 14" {...props}>
            <Fourteen ink="#3a2605" />
        </Coin>
    );
}

/** The green 14 — the parrot. */
export function GreenFourteenIcon(props: IconProps) {
    return (
        <Coin field="#7cc244" role="img" aria-label="Зелёная 14" {...props}>
            <Fourteen ink="#143d10" />
        </Coin>
    );
}

/** The purple 14 — the treasure map. */
export function PurpleFourteenIcon(props: IconProps) {
    return (
        <Coin field="#a879cc" role="img" aria-label="Фиолетовая 14" {...props}>
            <Fourteen ink="#2b1046" />
        </Coin>
    );
}

/** The black 14 — the Jolly Roger. */
export function JollyRogerIcon(props: IconProps) {
    return (
        <Coin field="#1c1c22" role="img" aria-label="Чёрная 14 — Весёлый Роджер" {...props}>
            <Fourteen ink="#f6f1e6" />
        </Coin>
    );
}

/** A mermaid: a shell with its pearl. */
export function MermaidIcon(props: IconProps) {
    const hinge: Pt = [16, 22];
    const radius = 10.6, bumps = 6, spread = 124;
    // A rib where every two flutes meet.
    const ribs = Array.from({ length: bumps - 1 }, (_, i) => {
        const deg = 270 - spread / 2 + (spread / bumps) * (i + 1);
        return `M${fmt(polar(hinge, 2.9, deg))}L${fmt(polar(hinge, radius * 0.9, deg))}`;
    });
    return (
        <Coin field="#17867a" role="img" aria-label="Русалка" {...props}>
            <path d={scallop(hinge, radius, bumps, spread)} fill="#f7a88e" />
            {ribs.map((d) => (
                <path key={d} d={d} stroke="#e0836c" strokeWidth="0.6" strokeLinecap="round" />
            ))}
            <circle cx="16" cy="21.3" r="2.7" fill="#fbf7ef" />
            <circle cx="15.1" cy="20.4" r="0.7" fill="#fff" />
        </Coin>
    );
}

/** The loot: stacks of gold coins, with a few lying loose in front of them. */
export function LootIcon(props: IconProps) {
    return (
        <Coin field="#2a2420" role="img" aria-label="Добыча" {...props}>
            {coinStack(8.4, 22.4, 4.4, 5)}
            {coinStack(13.6, 22.4, 5.2, 7)}
            {coinStack(19.6, 22.4, 4, 4)}
            {[
                [10.6, 23.1, 3.4, 1.5],
                [20.4, 23.4, 3.1, 1.4],
            ].map(([cx, cy, rx, ry]) => (
                <g key={cx}>
                    <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={GOLD} stroke={GOLD_EDGE} strokeWidth="0.4" />
                    <ellipse cx={cx} cy={cy} rx={rx - 0.9} ry={ry - 0.55} fill="none" stroke="#f9dc7a" strokeWidth="0.5" />
                </g>
            ))}
        </Coin>
    );
}

/** A pirate: two crossed cutlasses. */
export function PirateIcon(props: IconProps) {
    return (
        <Coin field="#cf3a2c" role="img" aria-label="Пират" {...props}>
            <Cutlass />
            <g transform={MIRROR}>
                <Cutlass />
            </g>
        </Coin>
    );
}

/** The Skull King: a crowned skull over crossed bones. */
export function SkullKingIcon(props: IconProps) {
    return (
        <Coin field={SOCKET} role="img" aria-label="Король Черепов" {...props}>
            {CROSSBONE}
            <g transform={MIRROR}>{CROSSBONE}</g>
            <rect x="12.5" y="19.7" width="7" height="3.4" rx="1.3" fill={BONE} />
            <path d="M14.9 20.3v2.2M17.1 20.3v2.2" stroke={SOCKET} strokeWidth="0.55" strokeLinecap="round" />
            <path
                d="M10.6 15a5.4 5.4 0 1 1 10.8 0v2.5a1.6 1.6 0 0 1-1.6 1.6h-7.6a1.6 1.6 0 0 1-1.6-1.6Z"
                fill={BONE}
            />
            <ellipse cx="13.6" cy="15.2" rx="1.7" ry="1.95" fill={SOCKET} />
            <ellipse cx="18.4" cy="15.2" rx="1.7" ry="1.95" fill={SOCKET} />
            {/* the gem over the eye patch */}
            <circle cx="18.4" cy="15.2" r="0.85" fill="#e0402f" />
            <path d="M16 16.8 17 18.7h-2Z" fill={SOCKET} />
            <path d="M12.3 11.2V8.4l2 1.2L16 5.9l1.7 3.7 2-1.2v2.8Z" fill={GOLD} />
        </Coin>
    );
}
