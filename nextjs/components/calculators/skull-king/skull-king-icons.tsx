// The corner emblems of the Skull King bonus cards, drawn for the bonus
// buttons (bonus-buttons.tsx). Each is a gold coin carrying the mark the card
// prints in its corners: a suit card shows its value over the bonus it earns,
// the rest a character, a beast or the loot. Flat fills on purpose — they are
// read at button size (24–32 px), where gradients and fine hatching turn to mud.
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

/** A curve from t = 0 to 1: where it is and which way it is heading. */
type Curve = (t: number) => { at: Pt; dir: Pt };

/** The quadratic curve from `from` to `to` whose middle is pushed aside by `bow`. */
function arc(from: Pt, to: Pt, bow: Pt): Curve {
    const control: Pt = [
        (from[0] + to[0]) / 2 + 2 * bow[0],
        (from[1] + to[1]) / 2 + 2 * bow[1],
    ];
    return (t) => ({
        at: [
            (1 - t) ** 2 * from[0] + 2 * (1 - t) * t * control[0] + t * t * to[0],
            (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * control[1] + t * t * to[1],
        ],
        dir: [
            2 * ((1 - t) * (control[0] - from[0]) + t * (to[0] - control[0])),
            2 * ((1 - t) * (control[1] - from[1]) + t * (to[1] - control[1])),
        ],
    });
}

/** The cubic Bézier from `from` to `to`, leaving along `leave` and arriving along `enter`. */
function bezier(from: Pt, leave: Pt, enter: Pt, to: Pt): Curve {
    return (t) => {
        const u = 1 - t;
        return {
            at: [
                u ** 3 * from[0] + 3 * u * u * t * leave[0] + 3 * u * t * t * enter[0] + t ** 3 * to[0],
                u ** 3 * from[1] + 3 * u * u * t * leave[1] + 3 * u * t * t * enter[1] + t ** 3 * to[1],
            ],
            dir: [
                3 * u * u * (leave[0] - from[0]) + 6 * u * t * (enter[0] - leave[0]) + 3 * t * t * (to[0] - enter[0]),
                3 * u * u * (leave[1] - from[1]) + 6 * u * t * (enter[1] - leave[1]) + 3 * t * t * (to[1] - enter[1]),
            ],
        };
    };
}

/** Outline of a band that follows `curve`, `halfWidth(t)` wide on each side of it. */
function ribbon(curve: Curve, halfWidth: (t: number) => number, steps = 8): string {
    const side = (sign: 1 | -1) =>
        Array.from({ length: steps + 1 }, (_, i) => {
            const { at, dir } = curve(i / steps);
            const half = (sign * halfWidth(i / steps)) / Math.hypot(dir[0], dir[1]);
            return [at[0] + half * dir[1], at[1] - half * dir[0]] as Pt;
        });
    return `M${[...side(1), ...side(-1).reverse()].map(fmt).join("L")}Z`;
}

/**
 * Outline of a cutlass blade. Its axis is the quadratic curve from `hilt` to
 * `tip` whose middle is pushed aside by `bow`; the width tapers from `width`
 * at the hilt to the point.
 */
function blade(hilt: Pt, tip: Pt, bow: Pt, width: number): string {
    return ribbon(arc(hilt, tip, bow), (t) => (width * (1 - t) ** 0.8) / 2);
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
            <path d="M4.6 9.4A13.15 13.15 0 0 1 17.1 2.9" fill="none" stroke="#fbeba6" strokeWidth="1.2" strokeLinecap="round" />
            {children}
        </svg>
    );
}

/**
 * The characters the suit coins print — the digits they need and the signs —
 * as strokes, each in a box 8 tall and `w` wide that stands on the baseline.
 * Drawn, not <text>: fonts differ in weight and metrics, and it has to read
 * at 16 px.
 */
const GLYPHS: Record<string, { d: string; w: number }> = {
    "0": { w: 5.3, d: "M2.65 0A2.65 2.65 0 0 0 2.65 8A2.65 2.65 0 0 0 2.65 0Z" },
    "1": { w: 3.7, d: "M0 2 1.8 0V8" },
    "2": { w: 5.3, d: "M0.5 2.1A2.15 2.15 0 0 1 4.8 2.1C4.8 4.4 1.6 5.6 0.5 7.7H4.9" },
    "4": { w: 6.1, d: "M6.1 5.6H0L4.35 0V8" },
    "5": { w: 5.3, d: "M4.9 0.35H1.35L1.05 3.45C1.9 3 2.6 2.9 3.3 3.15A2.3 2.3 0 1 1 0.55 6.5" },
    "7": { w: 5.3, d: "M0.3 0.35H4.95L2.35 7.75" },
    "8": {
        w: 5.3,
        d: "M2.65 3.8C1.1 3.35 0.55 2.75 0.55 1.95A2.1 2.1 0 0 1 4.75 1.95C4.75 2.75 4.2 3.35 2.65 3.8C0.6 4.4 0.3 5.1 0.3 5.85A2.35 2.35 0 0 0 5 5.85C5 5.1 4.7 4.4 2.65 3.8Z",
    },
    "+": { w: 5, d: "M2.5 1.3V6.7M0 4H5" },
    "-": { w: 5, d: "M0 4H5" },
};

/** `text` in the stroke glyphs: `height` tall, hanging from `top`, centred on `cx`, stroked `weight` wide. */
function Strokes({
    text,
    ink,
    top,
    height,
    weight,
    cx = 16,
}: {
    text: string;
    ink: string;
    top: number;
    height: number;
    weight: number;
    cx?: number;
}) {
    const scale = height / 8;
    const gap = 0.6 * scale;
    const chars = [...text];
    const widths = chars.map((ch) => GLYPHS[ch].w * scale);
    let x = cx - (widths.reduce((sum, w) => sum + w, 0) + gap * (chars.length - 1)) / 2;
    return (
        <g fill="none" stroke={ink} strokeLinecap="round" strokeLinejoin="round">
            {chars.map((ch, i) => {
                const at = x;
                x += widths[i] + gap;
                // The glyph is scaled by its transform, which would scale the stroke with it.
                return (
                    <path
                        key={i}
                        d={GLYPHS[ch].d}
                        strokeWidth={weight / scale}
                        transform={`translate(${fmt([at, top])}) scale(${Math.round(scale * 1000) / 1000})`}
                    />
                );
            })}
        </g>
    );
}

/**
 * The four suits: what the coin is called, the colour of its field and of the
 * lighter foot the bonus is written in, and the inks. The bonus's ink is the
 * value's unless the suit says otherwise.
 */
type Suit = { name: string; field: string; foot: string; ink: string; bonusInk?: string };

const SUITS: Record<"yellow" | "green" | "purple" | "black", Suit> = {
    yellow: { name: "Жёлтая", field: "#f6c948", foot: "#fdeaa6", ink: "#3a2605" },
    green: { name: "Зелёная", field: "#7cc244", foot: "#c9e9a4", ink: "#143d10" },
    purple: { name: "Фиолетовая", field: "#a879cc", foot: "#d9c2ea", ink: "#2b1046" },
    black: { name: "Чёрная", field: "#1c1c22", foot: "#d9d5c9", ink: "#f6f1e6", bonusInk: "#2b2722" },
};

/**
 * The foot of a coin's field, below the chord at y = 18.5 (bowing up in the
 * middle) and out to the field's rim, as Coin draws it.
 */
function Foot({ fill }: { fill: string }) {
    const y = 18.5;
    const half = Math.sqrt(11.7 ** 2 - (y - 16) ** 2);
    const chord = `M${fmt([16 - half, y])}Q16 ${y - 2.6} ${fmt([16 + half, y])}`;
    return (
        <>
            <path d={`${chord}A11.7 11.7 0 0 1 ${fmt([16 - half, y])}Z`} fill={fill} />
            <path d={chord} fill="none" stroke={GOLD_EDGE} strokeWidth="0.45" opacity="0.5" />
        </>
    );
}

/**
 * A suit card's coin, as the card prints its corner: the value in the suit's
 * colour, and below it the bonus the card earns in a lighter foot of the
 * field. An 8 and a 14 earn, a 7 costs.
 */
function SuitCoin({ suit, value, bonus, ...props }: IconProps & { suit: Suit; value: string; bonus: string }) {
    return (
        <Coin field={suit.field} role="img" aria-label={`${suit.name} ${value}`} {...props}>
            <Foot fill={suit.foot} />
            <Strokes text={value} ink={suit.ink} top={6.6} height={9} weight={2.3} />
            <Strokes text={bonus} ink={suit.bonusInk ?? suit.ink} top={19.4} height={5.2} weight={1.2} />
        </Coin>
    );
}

/** The icon of the card of `value` in `suit`, which earns `bonus`. */
const suitIcon =
    (suit: Suit, value: string, bonus: string) =>
    function SuitIcon(props: IconProps) {
        return <SuitCoin suit={suit} value={value} bonus={bonus} {...props} />;
    };

/** The yellow 14 — the loot chest. */
export const YellowFourteenIcon = suitIcon(SUITS.yellow, "14", "+10");
/** The green 14 — the parrot. */
export const GreenFourteenIcon = suitIcon(SUITS.green, "14", "+10");
/** The purple 14 — the treasure map. */
export const PurpleFourteenIcon = suitIcon(SUITS.purple, "14", "+10");
/** The black 14 — the Jolly Roger. */
export const JollyRogerFourteenIcon = suitIcon(SUITS.black, "14", "+20");

/** The 8s of the four suits. */
export const YellowEightIcon = suitIcon(SUITS.yellow, "8", "+5");
export const GreenEightIcon = suitIcon(SUITS.green, "8", "+5");
export const PurpleEightIcon = suitIcon(SUITS.purple, "8", "+5");
export const JollyRogerEightIcon = suitIcon(SUITS.black, "8", "+5");

/** The 7s of the four suits — the only cards that cost points. */
export const YellowSevenIcon = suitIcon(SUITS.yellow, "7", "-5");
export const GreenSevenIcon = suitIcon(SUITS.green, "7", "-5");
export const PurpleSevenIcon = suitIcon(SUITS.purple, "7", "-5");
export const JollyRogerSevenIcon = suitIcon(SUITS.black, "7", "-5");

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

/** Bubbles rising through the field of a card that plays underwater. */
function Bubbles({ at }: { at: readonly Pt[] }) {
    return (
        <>
            {at.map(([cx, cy], i) => (
                <circle key={i} cx={cx} cy={cy} r={i % 2 ? 0.7 : 1.05} fill="#cfeafb" opacity="0.75" />
            ))}
        </>
    );
}

/** The sea's surface along the foot of the field: a line of wave crests closed by the field's own arc. */
const CREST = "M7.86 24.4Q10 22.6 12.6 24.4T17.4 24.4T22.2 24.4H24.14";
const WATERLINE = `${CREST}A11.7 11.7 0 0 1 7.86 24.4Z`;

/**
 * A tentacle: a band `base` wide at the root that follows `spine` and narrows
 * to its point, with a row of suckers down one side — the left of the way it
 * travels, or the right.
 */
function Tentacle({ spine, base, side, suckers }: { spine: Curve; base: number; side: 1 | -1; suckers: readonly number[] }) {
    const half = (t: number) => ((base / 2) * (1 - t) ** 0.75);
    return (
        <>
            <path d={ribbon(spine, half, 12)} fill="#d9402c" />
            {suckers.map((t, i) => {
                const { at, dir } = spine(t);
                const reach = (side * half(t) * 0.45) / Math.hypot(dir[0], dir[1]);
                return (
                    <circle
                        key={i}
                        cx={at[0] + reach * dir[1]}
                        cy={at[1] - reach * dir[0]}
                        r={Math.max(0.45, half(t) * 0.5)}
                        fill="#ffe6bf"
                    />
                );
            })}
        </>
    );
}

/**
 * The kraken: a squid the size of a ship rising through a dark sea — a
 * pointed mantle, eyes set under slanted lids, and a fan of tentacles feeling
 * below, each curling its own way.
 */
export function KrakenIcon(props: IconProps) {
    return (
        <Coin field="#173f66" role="img" aria-label="Кракен" {...props}>
            <path
                d="M8.2 5.6 10.8 8.6 9.4 9.4 11.8 12.2"
                fill="none"
                stroke="#9cc0e6"
                strokeWidth="0.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.8"
            />
            <Bubbles at={[[24.6, 9.6], [25, 13.2]]} />
            {/* From the left: one hooks along the bottom, one lower, the middle one reaches deepest, the next lifts its tip, the last curls back down. */}
            <Tentacle spine={bezier([11.8, 17.6], [8.6, 19.6], [9, 24], [11.8, 24.8])} base={2.6} side={1} suckers={[0.22, 0.45, 0.66]} />
            <Tentacle spine={bezier([13.4, 18.2], [11.6, 21.6], [11.8, 25.8], [14.6, 26.4])} base={2.8} side={1} suckers={[0.22, 0.45, 0.66]} />
            <Tentacle spine={bezier([15.3, 18.6], [14.9, 22.2], [15.4, 26.4], [17.8, 27])} base={3} side={1} suckers={[0.24, 0.48, 0.7]} />
            <Tentacle spine={bezier([16.8, 18.6], [18.2, 21.4], [21, 23.6], [23.2, 21.6])} base={2.8} side={1} suckers={[0.22, 0.45, 0.66]} />
            <Tentacle spine={bezier([18.4, 17.6], [21.8, 19.4], [23, 22.6], [21.2, 25])} base={2.6} side={-1} suckers={[0.22, 0.45, 0.66]} />
            {/* the mantle, then the fins swept back along its upper sides, and the beak */}
            <path
                d="M16 5.2C12.6 8.2 10.4 12.6 10.4 17.2Q10.4 19.6 12.8 19.6H19.2Q21.6 19.6 21.6 17.2C21.6 12.6 19.4 8.2 16 5.2Z"
                fill="#d9402c"
            />
            <path d="M15.4 6.2 10.3 11.2 12.6 12.9ZM16.6 6.2 21.7 11.2 19.4 12.9Z" fill="#b12d1d" />
            <path d="M15 17.2 16 18 17 17.2" fill="none" stroke="#2b1010" strokeWidth="0.5" strokeLinecap="round" strokeLinejoin="round" />
            {/* an eye is a half disc — the lid is its flat edge, tilted so it falls toward the beak */}
            {([-1, 1] as const).map((side) => {
                const cx = 16 + side * 2.4;
                return (
                    <g key={side} transform={`rotate(${-side * 22} ${cx} 14.9) translate(${cx} 14.9)`}>
                        <path d="M-2.1 0A2.1 2.1 0 0 0 2.1 0Z" fill="#ffe6bf" />
                        <circle cx={-side * 0.4} cy="0.85" r="0.78" fill="#2b1010" />
                    </g>
                );
            })}
        </Coin>
    );
}

/** The white whale: its tail fluke spread wide as it dives, the stock already under the water. */
export function WhiteWhaleIcon(props: IconProps) {
    return (
        <Coin field="#7cc4ea" role="img" aria-label="Белый кит" {...props}>
            <Bubbles at={[[9, 21.2], [23.2, 18.4]]} />
            <path
                d="M16 11.9C18.6 9.2 21.4 8.5 24 8.6C23.7 10.6 23.2 11.9 22 13.1C20.4 14.9 18.6 16.4 17.1 18.4C17.2 20.7 17.3 23.2 17.4 25.4H14.6C14.7 23.2 14.8 20.7 14.9 18.4C13.4 16.4 11.6 14.9 10 13.1C8.8 11.9 8.3 10.6 8 8.6C10.6 8.5 13.4 9.2 16 11.9Z"
                fill="#fbfdfe"
                stroke="#2f7fab"
                strokeWidth="0.7"
                strokeLinejoin="round"
            />
            <path d={WATERLINE} fill="#78bfe3" />
        </Coin>
    );
}

/** The spotted stingray from above: wide wings, white spots, a whip of a tail. */
export function SpottedStingrayIcon(props: IconProps) {
    const spots: readonly Pt[] = [[12.6, 13.2], [19.6, 13.6], [14.4, 14.6], [17.6, 15.2], [15.6, 17.2]];
    return (
        <Coin field="#3fb0c9" role="img" aria-label="Пятнистый скат" {...props}>
            <Bubbles at={[[8.2, 10.2], [24, 22.2], [8.6, 23.4]]} />
            <path
                d="M16 20.2C15.6 22.4 16.5 24.6 16.1 27.2"
                fill="none"
                stroke="#1f2730"
                strokeWidth="0.8"
                strokeLinecap="round"
            />
            <path
                d="M16 9.6C19.2 10.2 22.4 11.2 25.2 12.8C24.6 13.6 24.2 14.6 23.6 15.2C21.4 15.8 18.6 17.2 16 20.2C13.4 17.2 10.6 15.8 8.4 15.2C7.8 14.6 7.4 13.6 6.8 12.8C9.6 11.2 12.8 10.2 16 9.6Z"
                fill="#1f2730"
                strokeLinejoin="round"
            />
            {spots.map(([cx, cy], i) => (
                <circle key={i} cx={cx} cy={cy} r={i % 2 ? 0.8 : 0.65} fill="#e9f5f9" />
            ))}
        </Coin>
    );
}

/** The first mate: the four-spiked knuckle-duster in place of the hand, over the storm the card prints behind it. */
export function FirstMateIcon(props: IconProps) {
    // Four finger holes under four spikes, on a bar — drawn level, then tilted as the card tilts it.
    const field = "#b23a50";
    return (
        <Coin field={field} role="img" aria-label="Первый помощник" {...props}>
            <path
                d="M6.6 6.2 10.8 10.4 8.4 11.6 12.2 15.4M25.2 17.2 22.4 19.8 24.6 20.8 21.6 24.2"
                fill="none"
                stroke="#efd9f3"
                strokeWidth="0.55"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.85"
            />
            <g transform="translate(16 16.4) rotate(-14)">
                <path
                    d="M-7.6 5H7.6Q9.2 5 9.2 3.4V0.9L6 -4.8 4 -1.9 2 -4.8 0 -1.9 -2 -4.8 -4 -1.9 -6 -4.8 -9.2 0.9V3.4Q-9.2 5 -7.6 5Z"
                    fill="#2b2530"
                    stroke="#2b2530"
                    strokeWidth="0.7"
                    strokeLinejoin="round"
                />
                {[-6, -2, 2, 6].map((x) => (
                    <circle key={x} cx={x} cy="0.9" r="1.6" fill={field} />
                ))}
            </g>
        </Coin>
    );
}
