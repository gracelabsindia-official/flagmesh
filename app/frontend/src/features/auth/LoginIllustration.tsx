// Pixel-art scene for the login page: a storm over a far hill (a vendor having a bad day) while
// the FlagMesh flag keeps flying in the sun on the near hill. Purely decorative; colours live in
// globals.css under .fm-ill so this file has no raw hex.

type Px = { x: number; y: number; c: string };

/** Turns an ASCII sprite into pixels. Each character maps to a colour class; "." is empty. */
function sprite(rows: string[], ox: number, oy: number, palette: Record<string, string>): Px[] {
  const out: Px[] = [];
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const c = palette[ch];
      if (c) out.push({ x: ox + x, y: oy + y, c });
    }),
  );
  return out;
}

const CLOUD = ["...XXXX....", ".XXXXXXXX..", "XXXXXXXXXXX", ".SSSSSSSSS."];
const STORM = ["....GGGG......", "..GGGGGGGGG...", ".GGGGGGGGGGGG.", "GGGGGGGGGGGGGG", ".DDDDDDDDDDDD."];
const BOLT = ["..Y", ".Y.", "YYY", ".Y.", "Y.."];
const SUN = ["..LLLL..", ".LSSSSL.", "LSSSSSSL", "LSSSSSSL", "LSSSSSSL", "LSSSSSSL", ".LSSSSL.", "..LLLL.."];
const FLAG_A = ["PPPPPPP.", "PPPPPPPP", "PPPPPPP.", "PPPPPP.."];
const FLAG_B = [".PPPPPPP", "PPPPPPPP", "PPPPPPP.", ".PPPPP.."];

// Wide scene: it spans the whole login card, so items sit to the right of the sign-in form.
const W = 160;
const PEAK = 124;
const H = 60;

function hills(): Px[] {
  const out: Px[] = [];
  for (let x = 0; x < W; x++) {
    const back = Math.round(42 + 3 * Math.sin(x / 7) + 2 * Math.sin(x / 3.3));
    const main = 52 - Math.max(0, 14 - Math.abs(x - PEAK) * 0.55);
    const small = 52 - Math.max(0, 6 - Math.abs(x - 34) * 0.4);
    const front = Math.round(Math.max(38, Math.min(main, small)));
    for (let y = back; y < H; y++) out.push({ x, y, c: y === back ? "h-back-top" : "h-back" });
    for (let y = front; y < H; y++) out.push({ x, y, c: y === front ? "h-front-top" : y > 55 ? "h-front-deep" : "h-front" });
  }
  return out;
}

const cloud = { X: "cloud", S: "cloud-shade" };
const STATIC: Px[] = [
  ...sprite(SUN, 146, 6, { L: "sun-ring", S: "sun" }),
  ...hills(),
  ...sprite(STORM, 66, 10, { G: "storm", D: "storm-dark" }),
  // Flag pole on the near hill's peak.
  ...Array.from({ length: 13 }, (_, i) => ({ x: PEAK, y: 25 + i, c: "pole" })),
  { x: PEAK, y: 24, c: "pole-top" },
];

function Pixels({ px, className }: { px: Px[]; className?: string }) {
  return (
    <g className={className}>
      {px.map((p) => <rect key={`${p.x}-${p.y}-${p.c}`} x={p.x} y={p.y} width={1.02} height={1.02} className={`c-${p.c}`} />)}
    </g>
  );
}

export function LoginIllustration() {
  const rain = [69, 72, 75, 78].map((x, i) => ({ x, y: 16 + (i % 2) * 3, c: "rain" }));
  return (
    <svg className="fm-ill" viewBox={`0 0 ${W} ${H}`} shapeRendering="crispEdges" role="img" aria-label="A storm over a distant hill while a purple flag keeps flying in the sun">
      <Pixels px={sprite(CLOUD, 92, 5, cloud)} className="fm-ill-drift" />
      <Pixels px={sprite(CLOUD, 132, 18, cloud)} className="fm-ill-drift fm-ill-drift-slow" />
      <Pixels px={STATIC} />
      <Pixels px={rain} className="fm-ill-rain" />
      <Pixels px={rain.map((p) => ({ ...p, x: p.x + 1, y: p.y + 4 }))} className="fm-ill-rain fm-ill-rain-late" />
      <Pixels px={sprite(BOLT, 73, 15, { Y: "bolt" })} className="fm-ill-bolt" />
      <Pixels px={sprite(FLAG_A, PEAK + 1, 25, { P: "flag" })} className="fm-ill-flag-a" />
      <Pixels px={sprite(FLAG_B, PEAK + 1, 25, { P: "flag" })} className="fm-ill-flag-b" />
    </svg>
  );
}
