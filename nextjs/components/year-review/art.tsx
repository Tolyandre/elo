// Illustrations of the «Итоги года» cards (ADR-40). Hand-built inline SVG in
// the manner of rank-icon and the calculator tokens: flat shapes, a palette
// of its own (these are illustrations, not UI chrome), a 240×140 frame the
// card scales to its art area. Every piece is decorative — the card carries
// the meaning in text — so the root is aria-hidden.

import type { ReactNode } from "react";
import type { YearReviewArt } from "./cards";

type ArtProps = { className?: string };

const INK = "#17172e";
const NIGHT = "#2f2f5c";
const CORAL = "#ff6b7a";
const MINT = "#4ecdc4";
const SUN = "#ffd166";
const SKY = "#6ab6ff";
const LILAC = "#b39dff";
const GOLD = "#ffc93c";
const GOLD_DARK = "#d99a14";
const CREAM = "#fff4d6";
const MARS = "#e5533d";
const MARS_DARK = "#c43d2b";
const GREEN = "#4cc26e";
const GREEN_DARK = "#2e8f4a";

type Point = [number, number];

function Art({ className, children }: ArtProps & { children: ReactNode }) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 240 140"
            className={className}
            aria-hidden="true"
            focusable="false"
        >
            {children}
        </svg>
    );
}

// A wooden meeple in a 24×20 box, drawn around its centre so it can be placed
// like a token.
function Meeple({ x, y, scale = 1, rotate = 0, color }: { x: number; y: number; scale?: number; rotate?: number; color: string }) {
    return (
        <path
            transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale}) translate(-12 -10)`}
            d="M12 1.4a3.6 3.6 0 0 1 3.6 3.6c0 1.3-.7 2.5-1.8 3.1 3 .9 5.2 3.3 5.8 6.3l.6 3.2c.1.7-.4 1.4-1.1 1.4h-4.4l-1.1-4.5-.6 4.5h-.4l-.6-4.5-1.1 4.5H4.9c-.7 0-1.2-.7-1.1-1.4l.6-3.2c.6-3 2.8-5.4 5.8-6.3A3.6 3.6 0 0 1 8.4 5 3.6 3.6 0 0 1 12 1.4z"
            fill={color}
        />
    );
}

function Spark({ x, y, size = 1, color = CREAM, opacity = 1 }: { x: number; y: number; size?: number; color?: string; opacity?: number }) {
    return (
        <path
            transform={`translate(${x} ${y}) scale(${size})`}
            d="M0-6L1.5-1.5L6 0L1.5 1.5L0 6L-1.5 1.5L-6 0L-1.5-1.5Z"
            fill={color}
            opacity={opacity}
        />
    );
}

// A five-point (or n-point) star path around a centre.
function star(cx: number, cy: number, outer: number, inner: number, points = 5): string {
    const step = Math.PI / points;
    let d = "";
    for (let i = 0; i < points * 2; i++) {
        const r = i % 2 === 0 ? outer : inner;
        const a = -Math.PI / 2 + i * step;
        d += `${i === 0 ? "M" : "L"}${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
    }
    return d + "Z";
}

// A quadratic Bézier point, for hanging things on a curve.
function quad(p0: Point, p1: Point, p2: Point, t: number): Point {
    const u = 1 - t;
    return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]];
}

const PIPS: Record<number, Point[]> = {
    1: [[0, 0]],
    2: [[-1, -1], [1, 1]],
    3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

function Die({ x, y, value, rotate = 0, size = 30, color = CREAM }: { x: number; y: number; value: number; rotate?: number; size?: number; color?: string }) {
    const half = size / 2;
    return (
        <g transform={`translate(${x} ${y}) rotate(${rotate})`}>
            <rect x={-half} y={-half} width={size} height={size} rx={size * 0.22} fill={color} />
            {PIPS[value].map(([px, py], i) => (
                <circle key={i} cx={px * size * 0.26} cy={py * size * 0.26} r={size * 0.085} fill={INK} />
            ))}
        </g>
    );
}

const CONFETTI: Point[] = [[62, 74], [176, 80], [100, 62], [142, 58], [206, 70], [34, 104]];
const CONFETTI_COLORS = [CORAL, SKY, LILAC, MINT, CORAL, SUN];

function Ground({ y = 120, rx = 84 }: { y?: number; rx?: number }) {
    return <ellipse cx={120} cy={y} rx={rx} ry={8} fill={NIGHT} />;
}

/** The cover: a table with meeples and dice under a pennant garland. */
export function CoverArt({ className }: ArtProps) {
    const curve: [Point, Point, Point] = [[8, 16], [120, 52], [232, 16]];
    const flags = [CORAL, SUN, MINT, SKY, LILAC, CORAL, SUN, MINT];
    return (
        <Art className={className}>
            <path d="M8 16Q120 52 232 16" stroke={CREAM} strokeWidth="1.5" fill="none" opacity="0.5" />
            {flags.map((color, i) => {
                const [x, y] = quad(curve[0], curve[1], curve[2], (i + 0.5) / flags.length);
                return <path key={i} d={`M${x - 6} ${y}h12l-6 11z`} fill={color} />;
            })}
            {CONFETTI.map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r={3} fill={CONFETTI_COLORS[i]} />
            ))}
            <Spark x={52} y={60} size={1.2} />
            <Spark x={190} y={64} color={SUN} />
            <Spark x={216} y={98} size={0.8} color={MINT} />
            <Spark x={26} y={86} size={0.9} color={LILAC} />
            <Ground y={124} rx={96} />
            <Meeple x={84} y={102} scale={1.25} color={CORAL} />
            <Meeple x={120} y={96} scale={1.5} color={SUN} />
            <Meeple x={156} y={102} scale={1.25} color={MINT} />
            <Die x={42} y={110} value={5} rotate={-14} />
            <Die x={200} y={112} value={3} rotate={18} />
        </Art>
    );
}

/** Games played: dice tumbling. */
export function TotalArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            <Ground />
            <path d="M40 72h22M34 86h16M48 58h14" stroke={CREAM} strokeWidth="3" strokeLinecap="round" opacity="0.55" />
            <Die x={84} y={94} value={5} size={44} rotate={-10} />
            <Die x={140} y={82} value={3} size={36} rotate={16} color={SUN} />
            <Die x={178} y={104} value={6} size={28} rotate={-24} color={MINT} />
            <Spark x={198} y={54} color={SUN} />
            <Spark x={62} y={42} size={0.8} color={LILAC} />
            <Spark x={176} y={34} size={0.7} color={MINT} />
        </Art>
    );
}

/** A game of the year without box art in the catalog: a board, a card, a meeple. */
export function GameArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            <Ground />
            <Meeple x={152} y={54} scale={1.2} color={SUN} />
            <polygon points="62,106 170,106 196,64 88,64" fill={LILAC} />
            <path d="M94 106l20-42M122 106l10-42M150 106v-42M74 85h112" stroke={NIGHT} strokeWidth="2" opacity="0.6" />
            <circle cx="116" cy="86" r="7" fill={SUN} />
            <rect x="136" y="78" width="14" height="14" rx="3" fill={CORAL} transform="rotate(-12 143 85)" />
            <polygon points="98,78 106,92 90,92" fill={MINT} />
            <g transform="rotate(-12 55 87)">
                <rect x="40" y="66" width="30" height="42" rx="4" fill={CREAM} />
                <rect x="45" y="72" width="20" height="20" rx="2" fill={SKY} />
            </g>
            <Spark x={208} y={52} color={CREAM} />
            <Spark x={34} y={44} size={0.8} color={SUN} />
        </Art>
    );
}

/** The best win rate: a cup. */
export function TrophyArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            <Ground y={124} rx={58} />
            <path d="M84 44H66c-4 22 8 34 26 36" stroke={GOLD} strokeWidth="7" fill="none" strokeLinecap="round" />
            <path d="M156 44h18c4 22-8 34-26 36" stroke={GOLD} strokeWidth="7" fill="none" strokeLinecap="round" />
            <path d="M82 34h76v18c0 26-17 44-38 44s-38-18-38-44z" fill={GOLD} />
            <path d="M120 34h38v18c0 26-17 44-38 44z" fill={GOLD_DARK} opacity="0.55" />
            <path d={star(120, 62, 13, 5.5)} fill={CREAM} />
            <rect x="112" y="94" width="16" height="14" fill={GOLD_DARK} />
            <rect x="92" y="106" width="56" height="12" rx="4" fill={GOLD} />
            <rect x="100" y="118" width="40" height="6" rx="2" fill={GOLD_DARK} />
            <Spark x={70} y={30} color={CREAM} size={1.1} />
            <Spark x={172} y={22} color={SUN} />
            <Spark x={188} y={64} size={0.8} color={MINT} />
        </Art>
    );
}

/** The worst win rate: a meeple that did not make it. */
export function FallenArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            <Ground y={116} />
            <Meeple x={110} y={102} scale={1.7} rotate={84} color={CORAL} />
            <circle cx="70" cy="74" r="7" fill={CREAM} opacity="0.45" />
            <circle cx="58" cy="82" r="5" fill={CREAM} opacity="0.3" />
            <Spark x={146} y={62} size={1.2} color={SUN} />
            <Spark x={166} y={44} color={CREAM} />
            <Spark x={184} y={66} size={0.8} color={MINT} />
            <rect x="30" y="66" width="26" height="36" rx="3" fill={CREAM} transform="rotate(-16 43 84)" />
            <Spark x={30} y={40} size={0.8} color={LILAC} />
        </Art>
    );
}

/** The favourite opponent: two meeples and a heart. */
export function RivalArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            <Ground />
            <Meeple x={82} y={98} scale={1.5} rotate={-6} color={SUN} />
            <Meeple x={158} y={98} scale={1.5} rotate={6} color={MINT} />
            <path d={star(120, 76, 16, 6.5, 8)} fill={CORAL} />
            <path d="M120 100c-9-9-18-2-13 7 2 4 13 11 13 11s11-7 13-11c5-9-4-16-13-7z" fill={CREAM} />
            <Spark x={54} y={54} color={CREAM} />
            <Spark x={188} y={48} color={SUN} />
            <Spark x={120} y={36} size={0.8} color={LILAC} />
        </Art>
    );
}

/** The nemesis: a storm over a small meeple. */
export function NemesisArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            <Ground y={122} rx={76} />
            <g fill={LILAC}>
                <circle cx="96" cy="44" r="22" />
                <circle cx="124" cy="34" r="26" />
                <circle cx="152" cy="48" r="20" />
                <rect x="84" y="44" width="84" height="22" rx="11" />
            </g>
            <path d="M84 74l-6 14M102 78l-6 14M176 74l-6 14" stroke={SKY} strokeWidth="3" strokeLinecap="round" />
            <path d="M134 64l-18 26h12l-6 20 24-30h-13l9-16z" fill={SUN} />
            <Meeple x={96} y={106} scale={1.1} color={CORAL} />
            <Spark x={42} y={56} size={0.9} color={CREAM} />
            <Spark x={204} y={40} size={0.8} color={SUN} />
        </Art>
    );
}

/** The Terraforming Mars ratio: the planet, a dome, a rocket. */
export function MarsArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            <Spark x={34} y={30} size={0.9} />
            <Spark x={206} y={24} color={SUN} />
            <Spark x={222} y={66} size={0.7} color={MINT} />
            <Spark x={20} y={80} size={0.7} color={LILAC} />
            <path d="M62 86c-10-14 10-30 56-30s66 16 56 30" stroke={CREAM} strokeWidth="2.5" fill="none" opacity="0.35" />
            <circle cx="118" cy="74" r="44" fill={MARS} />
            <path d="M118 30a44 44 0 0 1 0 88z" fill={MARS_DARK} />
            <circle cx="100" cy="62" r="8" fill={MARS_DARK} />
            <circle cx="134" cy="90" r="11" fill={MARS_DARK} />
            <circle cx="138" cy="50" r="5" fill={MARS_DARK} />
            <circle cx="92" cy="94" r="5" fill={MARS_DARK} />
            <path d="M62 86c-10 14 10 30 56 30s66-16 56-30" stroke={CREAM} strokeWidth="2.5" fill="none" opacity="0.75" />
            <path d="M104 58a14 14 0 0 1 28 0z" fill={SKY} />
            <rect x="102" y="57" width="32" height="4" rx="2" fill={CREAM} />
            <g transform="translate(190 94) rotate(24)">
                <path d="M0-20c6 6 8 14 8 22h-16c0-8 2-16 8-22z" fill={CREAM} />
                <path d="M-8 2l-6 10 8-3zM8 2l6 10-8-3z" fill={CORAL} />
                <circle cx="0" cy="-4" r="3.4" fill={SKY} />
                <path d="M-3 3h6l-3 9z" fill={SUN} />
            </g>
        </Art>
    );
}

/** «Европеец»: a top hat and a bow tie under a ring of stars. */
export function EuroArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            {Array.from({ length: 9 }, (_, i) => {
                const a = (200 + (140 * i) / 8) * (Math.PI / 180);
                return <path key={i} d={star(120 + 80 * Math.cos(a), 104 + 80 * Math.sin(a), 5, 2.1)} fill={GOLD} />;
            })}
            <Ground y={122} rx={64} />
            <ellipse cx="120" cy="96" rx="54" ry="11" fill={INK} stroke={CREAM} strokeOpacity="0.2" strokeWidth="1.5" />
            <path d="M86 96V50c0-10 68-10 68 0v46z" fill={INK} stroke={CREAM} strokeOpacity="0.2" strokeWidth="1.5" />
            <rect x="86" y="80" width="68" height="12" fill={CORAL} />
            <path d="M104 108l14 6v-12zM136 108l-14 6v-12z" fill={SUN} />
            <circle cx="120" cy="114" r="3.5" fill={SUN} />
        </Art>
    );
}

/** «Взяточник»: an envelope and a stack of coins — the bribe is the pun, «взятки» being the tricks of the genre. */
export function TricksArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            <Ground />
            <g transform="rotate(-8 118 84)">
                <rect x="78" y="58" width="80" height="52" rx="6" fill={CREAM} />
                <path d="M78 62l40 30 40-30" stroke={SUN} strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </g>
            <ellipse cx="178" cy="110" rx="17" ry="6" fill={GOLD_DARK} />
            <rect x="161" y="98" width="34" height="12" fill={GOLD_DARK} />
            <ellipse cx="178" cy="98" rx="17" ry="6" fill={GOLD} />
            <ellipse cx="178" cy="92" rx="17" ry="6" fill={GOLD_DARK} />
            <rect x="161" y="84" width="34" height="8" fill={GOLD_DARK} />
            <ellipse cx="178" cy="84" rx="17" ry="6" fill={GOLD} />
            <path d={star(178, 84, 6, 2.6)} fill={GOLD_DARK} />
            <circle cx="108" cy="38" r="13" fill={GOLD} />
            <text x="108" y="43" textAnchor="middle" fontSize="14" fontWeight="800" fill={GOLD_DARK} fontFamily="inherit">₽</text>
            <Spark x={58} y={48} color={SUN} />
            <Spark x={206} y={52} size={0.8} color={MINT} />
        </Art>
    );
}

/** «Осуждающий математик»: a calculator showing 67. */
export function M67Art({ className }: ArtProps) {
    const keys: Point[] = [
        [97, 76], [120, 76], [143, 76],
        [97, 92], [120, 92], [143, 92],
        [97, 108], [120, 108], [143, 108],
    ];
    return (
        <Art className={className}>
            <g transform="rotate(-6 120 74)">
                <rect x="84" y="26" width="72" height="98" rx="10" fill={CREAM} />
                <rect x="94" y="36" width="52" height="24" rx="4" fill={MINT} />
                <text x="120" y="54" textAnchor="middle" fontSize="18" fontWeight="800" fill={INK} fontFamily="inherit">67</text>
                {keys.map(([x, y], i) => (
                    <rect key={i} x={x - 9} y={y - 5.5} width="18" height="11" rx="3" fill={i === 2 ? CORAL : SKY} />
                ))}
            </g>
            <text x="54" y="70" fontSize="15" fontWeight="700" fill={SUN} fontFamily="inherit" transform="rotate(-14 54 70)">67</text>
            <text x="176" y="92" fontSize="15" fontWeight="700" fill={CORAL} fontFamily="inherit" transform="rotate(12 176 92)">67</text>
            <Spark x={60} y={110} color={LILAC} />
            <Spark x={196} y={34} color={CREAM} />
        </Art>
    );
}

/** «Добрый математик»: the towel every hitchhiker carries. */
export function M42Art({ className }: ArtProps) {
    return (
        <Art className={className}>
            <rect x="44" y="26" width="152" height="6" rx="3" fill={CREAM} opacity="0.8" />
            <path d="M80 32h80v68c-13 8-27-8-40 0s-27-8-40 0z" fill={MINT} />
            <rect x="80" y="42" width="80" height="6" fill={SUN} />
            <rect x="80" y="52" width="80" height="3" fill={INK} opacity="0.35" />
            <text x="120" y="90" textAnchor="middle" fontSize="30" fontWeight="800" fill={INK} fontFamily="inherit">42</text>
            <Spark x={58} y={64} color={SUN} />
            <Spark x={184} y={60} color={CREAM} />
            <Spark x={176} y={100} size={0.8} color={LILAC} />
        </Art>
    );
}

/** «Вышел в ноль»: a big zero with a meeple inside. */
export function ZeroArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            <Ground y={122} rx={70} />
            <path
                fillRule="evenodd"
                d="M120 20c-30 0-46 22-46 50s16 50 46 50 46-22 46-50-16-50-46-50zm0 20c17 0 25 14 25 30s-8 30-25 30-25-14-25-30 8-30 25-30z"
                fill={CREAM}
            />
            <path d="M96 38c-8 6-13 16-14 26" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" opacity="0.6" />
            <Meeple x={120} y={70} scale={0.95} color={CORAL} />
            <Spark x={56} y={40} color={SUN} />
            <Spark x={186} y={52} color={MINT} />
        </Art>
    );
}

/** «Славный охотник»: the snake of «Охота на змей» under a shamrock, caught at 20. */
export function HunterArt({ className }: ArtProps) {
    // A shamrock leaf: a heart with its tip at the centre, turned per leaf.
    const leaf = (angle: number) => (
        <path
            key={angle}
            d="M0 0C-13 -8 -15 -24 -5 -23C-1 -23 0 -20 0 -18C0 -20 1 -23 5 -23C15 -24 13 -8 0 0Z"
            fill={GREEN}
            transform={`translate(52 40) rotate(${angle})`}
        />
    );
    return (
        <Art className={className}>
            <Ground y={122} rx={88} />
            <Spark x={24} y={86} color={CREAM} />
            <Spark x={216} y={106} size={0.8} color={LILAC} />
            <path d="M52 42l-4 20" stroke={GREEN_DARK} strokeWidth="3.5" strokeLinecap="round" />
            {[0, 120, 240].map(leaf)}
            <text x={206} y={44} textAnchor="middle" fontSize="22" fontWeight="800" fill={CREAM} fontFamily="inherit" transform="rotate(8 206 44)">20</text>
            {/* The snake: one stroke for the body, the head and the tongue at its end. */}
            <path d="M30 108C50 68 90 62 108 94C124 122 160 120 176 92" stroke={SUN} strokeWidth="13" fill="none" strokeLinecap="round" />
            <ellipse cx="182" cy="82" rx="13" ry="9.5" transform="rotate(-60 182 82)" fill={SUN} />
            <circle cx="184" cy="77.5" r="2.2" fill={INK} />
            <path d="M188.5 70.5l8.5 -6.5M188.5 70.5l9.5 2.2" stroke={CORAL} strokeWidth="2.2" strokeLinecap="round" />
        </Art>
    );
}

/** «Щука»: the pike, teeth bared, one point short of its prey. */
export function PikeArt({ className }: ArtProps) {
    const spots: Point[] = [[100, 70], [128, 78], [84, 82], [144, 70], [110, 90], [74, 70]];
    return (
        <Art className={className}>
            <Ground y={120} rx={100} />
            <circle cx={64} cy={38} r={3} fill={CREAM} opacity="0.45" />
            <circle cx={76} cy={26} r={2} fill={CREAM} opacity="0.35" />
            <circle cx={52} cy={24} r={1.6} fill={CREAM} opacity="0.3" />
            {/* The dorsal and the anal fin sit far back, as a pike's do; the body covers their roots. */}
            <path d="M90 61C86 50 70 50 54 74Z" fill={GREEN_DARK} />
            <path d="M56 90C68 112 86 112 92 102Z" fill={GREEN_DARK} />
            {/* The body, mouth open: the notch at the snout is the bite. */}
            <path d="M198 68C180 60 154 57 120 58C88 58 60 66 42 78L20 58Q34 82 18 106L42 90C62 98 94 102 128 100C158 99 180 96 196 86L174 78Z" fill={GREEN} />
            <path d="M150 90C146 100 132 102 126 94Z" fill={GREEN_DARK} />
            <path d="M162 62C154 72 154 84 162 94" stroke={GREEN_DARK} strokeWidth="2.5" fill="none" />
            {spots.map(([cx, cy]) => (
                <ellipse key={`${cx}-${cy}`} cx={cx} cy={cy} rx="7" ry="3.5" fill={CREAM} opacity="0.3" />
            ))}
            <circle cx="177" cy="68" r="4.5" fill={CREAM} />
            <circle cx="178" cy="68" r="2.2" fill={INK} />
            {/* The teeth, off the two jaws and into the bite. */}
            <path d="M179.4 75.8L183.1 74.2 183.1 79.6ZM187.1 72.6L190.8 71 190.8 76.4ZM193.8 69.8L197.5 68.2 197.5 73.6ZM182.2 81L186 82.4 185.8 77ZM189.3 83.5L193.1 84.9 192.9 79.5Z" fill={CREAM} />
            <text x="222" y="82" textAnchor="middle" fontSize="24" fontWeight="800" fill={SUN} fontFamily="inherit" transform="rotate(10 222 82)">1</text>
            <Spark x={150} y={28} size={0.8} color={LILAC} />
            <Spark x={214} y={36} color={CREAM} />
        </Art>
    );
}

/** «Пик рейтинга»: the summit of the year, a flag on top and the trail up to it. */
export function PeakArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            <Ground y={124} rx={96} />
            {/* The far slope, then the summit with its snow cap. */}
            <path d="M14 124L86 54l44 46 20-20 76 44z" fill={LILAC} />
            <path d="M58 124L150 30l72 94z" fill={SKY} />
            <path d="M150 30l17 22-8-7-7 8-7-7-8 7-8.5-1z" fill={CREAM} />
            {/* The flag on the summit. */}
            <path d="M150 30V8" stroke={CREAM} strokeWidth="2.5" strokeLinecap="round" />
            <path d="M150 8h24l-7 6 7 6h-24z" fill={CORAL} />
            {/* The trail: the rating's way up, dotted. */}
            <path d="M28 114C62 112 84 96 104 96S136 62 148 34" stroke={SUN} strokeWidth="3.5" fill="none" strokeDasharray="0.5 8" strokeLinecap="round" />
            <Spark x={44} y={40} color={CREAM} />
            <Spark x={208} y={44} color={SUN} />
            <Spark x={216} y={92} size={0.8} color={MINT} />
        </Art>
    );
}

/** «Командный игрок»: three meeples shoulder to shoulder under a banner. */
export function TeamArt({ className }: ArtProps) {
    return (
        <Art className={className}>
            <Ground y={122} rx={92} />
            {/* The banner, its ends forked; one colour for the whole team. */}
            <path d="M46 30h148l-12 12 12 12H46l12-12z" fill={SUN} />
            <path d={star(120, 42, 9, 4)} fill={INK} />
            <Meeple x={86} y={102} scale={1.3} rotate={-8} color={CORAL} />
            <Meeple x={120} y={94} scale={1.6} color={CORAL} />
            <Meeple x={154} y={102} scale={1.3} rotate={8} color={CORAL} />
            <Spark x={30} y={84} color={CREAM} />
            <Spark x={212} y={86} size={0.8} color={LILAC} />
        </Art>
    );
}

/** The last card: fireworks. */
export function FinaleArt({ className }: ArtProps) {
    const bursts = [
        { x: 76, y: 58, color: SUN, r: 34, n: 12 },
        { x: 152, y: 44, color: CORAL, r: 28, n: 10 },
        { x: 186, y: 88, color: MINT, r: 20, n: 8 },
    ];
    return (
        <Art className={className}>
            {bursts.map((b, bi) => (
                <g key={bi}>
                    {Array.from({ length: b.n }, (_, i) => {
                        const a = (2 * Math.PI * i) / b.n;
                        return (
                            <line
                                key={i}
                                x1={b.x + b.r * 0.35 * Math.cos(a)}
                                y1={b.y + b.r * 0.35 * Math.sin(a)}
                                x2={b.x + b.r * Math.cos(a)}
                                y2={b.y + b.r * Math.sin(a)}
                                stroke={b.color}
                                strokeWidth="2.5"
                                strokeLinecap="round"
                            />
                        );
                    })}
                    {Array.from({ length: b.n }, (_, i) => {
                        const a = (2 * Math.PI * (i + 0.5)) / b.n;
                        return <circle key={`d${i}`} cx={b.x + b.r * 1.12 * Math.cos(a)} cy={b.y + b.r * 1.12 * Math.sin(a)} r={2} fill={b.color} opacity={0.7} />;
                    })}
                </g>
            ))}
            {CONFETTI.map(([x, y], i) => (
                <circle key={i} cx={x} cy={y + 30} r={3} fill={CONFETTI_COLORS[i]} />
            ))}
            <Spark x={40} y={32} color={CREAM} size={0.9} />
            <Spark x={122} y={104} color={LILAC} size={0.8} />
            <Spark x={212} y={40} size={0.7} color={SUN} />
        </Art>
    );
}

const ART: Record<YearReviewArt, (props: ArtProps) => ReactNode> = {
    cover: CoverArt,
    total: TotalArt,
    game: GameArt,
    trophy: TrophyArt,
    fallen: FallenArt,
    peak: PeakArt,
    rival: RivalArt,
    nemesis: NemesisArt,
    mars: MarsArt,
    euro: EuroArt,
    tricks: TricksArt,
    team: TeamArt,
    m67: M67Art,
    m42: M42Art,
    zero: ZeroArt,
    hunter: HunterArt,
    pike: PikeArt,
    finale: FinaleArt,
};

export function YearReviewArtView({ kind, className }: { kind: YearReviewArt; className?: string }) {
    const Component = ART[kind];
    return <Component className={className} />;
}
