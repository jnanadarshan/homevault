"use client";

import { cn } from "@/lib/utils";

interface ItemPlaceholderProps {
  /** Numeric seed (use item.id) — deterministically picks pattern + palette */
  seed: number;
  className?: string;
}

interface PatternProps {
  s1: string;
  s2: string;
  s3: string;
}

// ── Colour palettes ────────────────────────────────────────────────────────
const PALETTES = [
  { start: "#4f46e5", end: "#7c3aed", s1: "rgba(255,255,255,0.06)", s2: "rgba(255,255,255,0.10)", s3: "rgba(255,255,255,0.17)" },
  { start: "#f59e0b", end: "#ef4444", s1: "rgba(255,255,255,0.06)", s2: "rgba(255,255,255,0.10)", s3: "rgba(255,255,255,0.17)" },
  { start: "#0d9488", end: "#3b82f6", s1: "rgba(255,255,255,0.06)", s2: "rgba(255,255,255,0.10)", s3: "rgba(255,255,255,0.17)" },
  { start: "#059669", end: "#0891b2", s1: "rgba(255,255,255,0.06)", s2: "rgba(255,255,255,0.10)", s3: "rgba(255,255,255,0.17)" },
  { start: "#e11d48", end: "#f97316", s1: "rgba(255,255,255,0.06)", s2: "rgba(255,255,255,0.10)", s3: "rgba(255,255,255,0.17)" },
  { start: "#7c3aed", end: "#1e3a5f", s1: "rgba(255,255,255,0.06)", s2: "rgba(255,255,255,0.10)", s3: "rgba(255,255,255,0.17)" },
  { start: "#0ea5e9", end: "#4f46e5", s1: "rgba(255,255,255,0.06)", s2: "rgba(255,255,255,0.10)", s3: "rgba(255,255,255,0.17)" },
  { start: "#84cc16", end: "#0d9488", s1: "rgba(255,255,255,0.06)", s2: "rgba(255,255,255,0.10)", s3: "rgba(255,255,255,0.17)" },
  { start: "#f97316", end: "#a21caf", s1: "rgba(255,255,255,0.06)", s2: "rgba(255,255,255,0.10)", s3: "rgba(255,255,255,0.17)" },
  { start: "#0f172a", end: "#1e40af", s1: "rgba(255,255,255,0.06)", s2: "rgba(255,255,255,0.10)", s3: "rgba(255,255,255,0.17)" },
];

// ── Abstract SVG patterns ───────────────────────────────────────────────────
// All patterns use a 1000×400 viewBox rendered with xMidYMid slice

function Mountains({ s1, s2, s3 }: PatternProps) {
  return (
    <>
      <polygon points="0,260 150,100 320,180 500,60 680,140 820,50 1000,120 1000,400 0,400" fill={s1} />
      <polygon points="0,310 120,160 280,240 490,110 660,200 850,90 1000,180 1000,400 0,400" fill={s2} />
      <polygon points="0,370 160,220 340,300 520,160 700,260 900,160 1000,240 1000,400 0,400" fill={s3} />
      <circle cx="850" cy="70" r="52" fill={s1} />
      <circle cx="850" cy="70" r="30" fill={s2} />
    </>
  );
}

function Waves({ s1, s2, s3 }: PatternProps) {
  return (
    <>
      <path d="M0,200 C200,110 400,290 600,180 C800,70 900,200 1000,150 L1000,400 L0,400 Z" fill={s1} />
      <path d="M0,280 C150,190 350,350 600,250 C800,160 950,270 1000,230 L1000,400 L0,400 Z" fill={s2} />
      <path d="M0,360 C250,300 500,400 750,330 C900,280 950,340 1000,320 L1000,400 L0,400 Z" fill={s3} />
    </>
  );
}

function Diamonds({ s1, s2, s3 }: PatternProps) {
  return (
    <>
      <rect x="400" y="80" width="130" height="130" transform="rotate(45 465 145)" fill={s2} />
      <rect x="620" y="0" width="90" height="90" transform="rotate(45 665 45)" fill={s1} />
      <rect x="190" y="110" width="110" height="110" transform="rotate(45 245 165)" fill={s1} />
      <rect x="750" y="90" width="70" height="70" transform="rotate(45 785 125)" fill={s3} />
      <rect x="90" y="20" width="60" height="60" transform="rotate(45 120 50)" fill={s2} />
      <rect x="850" y="230" width="100" height="100" transform="rotate(45 900 280)" fill={s1} />
      <polygon points="0,310 1000,340 1000,400 0,400" fill={s3} />
    </>
  );
}

function Triangles({ s1, s2, s3 }: PatternProps) {
  return (
    <>
      <polygon points="0,0 520,400 0,400" fill={s1} />
      <polygon points="0,0 1000,280 1000,0" fill={s1} />
      <polygon points="0,230 420,0 720,400 0,400" fill={s2} />
      <polygon points="580,0 1000,220 1000,0" fill={s2} />
      <polygon points="320,400 720,140 1000,400" fill={s3} />
    </>
  );
}

function Arcs({ s1, s2, s3 }: PatternProps) {
  return (
    <>
      <path d="M0,0 A520,520 0 0,1 520,520" fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="65" />
      <path d="M0,0 A350,350 0 0,1 350,350" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="52" />
      <path d="M0,0 A200,200 0 0,1 200,200" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="38" />
      <path d="M1000,400 A620,620 0 0,1 380,0" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="42" />
      <polygon points="0,360 220,340 0,400" fill={s3} />
      <polygon points="780,0 1000,0 1000,220" fill={s2} />
      <polygon points="0,0 100,0 0,100" fill={s1} />
    </>
  );
}

function Sunburst({ s1, s2, s3 }: PatternProps) {
  const lines = Array.from({ length: 16 }, (_, i) => {
    const angle = (i * 22.5 * Math.PI) / 180;
    const cx = 500, cy = 400;
    const x = cx + Math.cos(angle) * 760;
    const y = cy - Math.sin(angle) * 760;
    return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(255,255,255,0.07)" strokeWidth="22" />;
  });
  return (
    <>
      {lines}
      <circle cx="500" cy="400" r="130" fill={s1} />
      <circle cx="500" cy="400" r="90" fill={s2} />
      <circle cx="500" cy="400" r="46" fill={s3} />
    </>
  );
}

function Crystalline({ s1, s2, s3 }: PatternProps) {
  return (
    <>
      <polygon points="500,10 790,210 690,400 310,400 210,210" fill={s1} />
      <polygon points="500,10 790,210 500,160" fill={s2} />
      <polygon points="500,160 790,210 690,400" fill={s1} />
      <polygon points="500,160 310,400 690,400" fill={s2} />
      <polygon points="210,210 500,160 310,400" fill={s1} />
      <polygon points="500,10 210,210 500,160" fill={s3} />
      <polygon points="0,360 210,310 0,400" fill={s3} />
      <polygon points="1000,340 790,290 1000,400" fill={s2} />
    </>
  );
}

function HexGrid({ s1, s2, s3 }: PatternProps) {
  const size = 72;
  const w = size * 2;
  const h = Math.sqrt(3) * size;
  const hexes: React.ReactElement[] = [];
  for (let row = -1; row < 5; row++) {
    for (let col = -1; col < 8; col++) {
      const x = col * w * 0.75 + (row % 2 !== 0 ? w * 0.375 : 0);
      const y = row * h;
      const pts = Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        return `${x + size * Math.cos(a)},${y + size * Math.sin(a)}`;
      }).join(" ");
      hexes.push(
        <polygon key={`${row}-${col}`} points={pts} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="2.5" />
      );
    }
  }
  return (
    <>
      {hexes}
      <polygon points="0,310 180,310 0,400" fill={s3} />
      <polygon points="820,0 1000,0 1000,210" fill={s2} />
      <polygon points="400,380 600,380 600,400 400,400" fill={s1} />
    </>
  );
}

function Chevrons({ s1, s2, s3 }: PatternProps) {
  return (
    <>
      <polyline points="-80,370 210,110 510,370 810,110 1080,370" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="88" strokeLinejoin="bevel" />
      <polyline points="-80,470 210,210 510,470 810,210 1080,470" fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="80" strokeLinejoin="bevel" />
      <polyline points="-80,270 210,10 510,270 810,10 1080,270" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="65" strokeLinejoin="bevel" />
      <polygon points="0,380 1000,380 1000,400 0,400" fill={s3} />
      <polygon points="0,395 400,395 400,400 0,400" fill={s2} />
      <polygon points="600,395 1000,395 1000,400 600,400" fill={s1} />
    </>
  );
}

function Dunes({ s1, s2, s3 }: PatternProps) {
  return (
    <>
      <path d="M0,190 Q260,50 500,190 Q740,330 1000,190 L1000,400 L0,400 Z" fill={s1} />
      <path d="M0,260 C200,140 500,260 800,380 C900,420 950,400 1000,380 L1000,400 L0,400 Z" fill={s2} />
      <path d="M0,340 Q300,230 600,350 Q800,440 1000,350 L1000,400 L0,400 Z" fill={s3} />
    </>
  );
}

function Lattice({ s1, s2, s3 }: PatternProps) {
  const lines: React.ReactElement[] = [];
  for (let i = 0; i <= 10; i++) {
    const x = i * 100;
    lines.push(<line key={`v${i}`} x1={x} y1={0} x2={x} y2={400} stroke="rgba(255,255,255,0.07)" strokeWidth="1.5" />);
  }
  for (let j = 0; j <= 4; j++) {
    const y = j * 100;
    lines.push(<line key={`h${j}`} x1={0} y1={y} x2={1000} y2={y} stroke="rgba(255,255,255,0.07)" strokeWidth="1.5" />);
  }
  return (
    <>
      {lines}
      <polygon points="0,0 1000,400 0,400" fill={s1} />
      <polygon points="0,200 1000,400 0,400" fill={s2} />
      <polygon points="0,330 500,400 0,400" fill={s3} />
    </>
  );
}

function Petals({ s1, s2, s3 }: PatternProps) {
  const petals = Array.from({ length: 8 }, (_, i) => {
    const angle = (i * 45 * Math.PI) / 180;
    const cx = 500, cy = 200;
    const ex = cx + Math.cos(angle) * 250;
    const ey = cy + Math.sin(angle) * 250;
    const cp1x = cx + Math.cos(angle - 0.4) * 180;
    const cp1y = cy + Math.sin(angle - 0.4) * 180;
    const cp2x = ex + Math.cos(angle + Math.PI + 0.4) * 180;
    const cp2y = ey + Math.sin(angle + Math.PI + 0.4) * 180;
    return (
      <path
        key={i}
        d={`M ${cx},${cy} C ${cp1x},${cp1y} ${cp2x},${cp2y} ${ex},${ey} C ${cp2x - 5},${cp2y + 5} ${cp1x + 5},${cp1y - 5} ${cx},${cy}`}
        fill={i % 2 === 0 ? s2 : s1}
      />
    );
  });
  return (
    <>
      {petals}
      <circle cx="500" cy="200" r="40" fill={s3} />
      <polygon points="0,360 1000,380 1000,400 0,400" fill={s3} />
    </>
  );
}

// ── Pattern registry ────────────────────────────────────────────────────────
type PatternComponent = (props: PatternProps) => React.ReactElement;

const PATTERNS: PatternComponent[] = [
  Mountains,
  Waves,
  Diamonds,
  Triangles,
  Arcs,
  Sunburst,
  Crystalline,
  HexGrid,
  Chevrons,
  Dunes,
  Lattice,
  Petals,
];

// ── Main component ──────────────────────────────────────────────────────────
export function ItemPlaceholder({ seed, className }: ItemPlaceholderProps) {
  const paletteIdx = seed % PALETTES.length;
  const patternIdx = Math.floor(seed / PALETTES.length) % PATTERNS.length;
  const { start, end, s1, s2, s3 } = PALETTES[paletteIdx];
  const Pattern = PATTERNS[patternIdx];

  return (
    <div
      className={cn("relative overflow-hidden", className)}
      style={{ background: `linear-gradient(135deg, ${start} 0%, ${end} 100%)` }}
    >
      <svg
        className="absolute inset-0 w-full h-full"
        viewBox="0 0 1000 400"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <Pattern s1={s1} s2={s2} s3={s3} />
      </svg>
    </div>
  );
}
