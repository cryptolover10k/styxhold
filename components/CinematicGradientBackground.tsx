"use client";

/**
 * CinematicGradientBackground
 * ---------------------------
 * Ten film-grade dynamic gradient "color studies" recreated from video:
 * a curved luminous wave with trailing contour lines sweeps a rounded card,
 * a serif percentage counts 0-100% in sync, and the ambient background
 * morphs between palettes in OKLab space. Film grain + vignette included.
 *
 * Zero dependencies. Works in Next.js (App Router) and plain React.
 *
 * Quick start (full showcase, like the video):
 *   import CinematicGradientBackground from "@/components/CinematicGradientBackground";
 *   export default function Page() {
 *     return <CinematicGradientBackground />;
 *   }
 *
 * As an app background (ambient gradient only, your UI on top):
 *   <CinematicGradientBackground variant="background" palette="Tokyo Midnight" autoPlay={false}>
 *     <main>...your app...</main>
 *   </CinematicGradientBackground>
 *
 * One-click switching: clicking the background advances the palette
 * (clicks on buttons/links are ignored). Disable with clickToSwitch={false}.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode } from "react";

/* ============================== data ============================== */

export const PALETTES = [
  { name: ["Parisian", "Dawn"], hex: ["#F8F2EC", "#D6A4A8", "#5E758E", "#171C24"] },
  { name: ["Nordic", "Winter"], hex: ["#EFF4F6", "#9CB8C6", "#335B5E", "#0D171C"] },
  { name: ["Tokyo", "Midnight"], hex: ["#F4E6D2", "#E59654", "#1F6E6A", "#0A1114"] },
  { name: ["California", "Haze"], hex: ["#FCE3C4", "#E08266", "#6A587B", "#181722"] },
  { name: ["Hong Kong", "1962"], hex: ["#F7DFC2", "#B23532", "#265952", "#120A0A"] },
  { name: ["Arrakis", "Gold"], hex: ["#FAF0DC", "#E2AF6F", "#9E5B34", "#1A130F"] },
  { name: ["Ocean", "Solitude"], hex: ["#EAF3F5", "#78B0BE", "#244A73", "#07111F"] },
  { name: ["Silver", "Gelatin"], hex: ["#F4F3EE", "#BAB8B1", "#545558", "#0D0E10"] },
  { name: ["Roman", "Afternoon"], hex: ["#FAF1E1", "#D97B54", "#5E6B47", "#1C1612"] },
  { name: ["Seoul", "Afterglow"], hex: ["#F2EDF6", "#D47B9E", "#3A589C", "#0C1020"] },
] as const;

export type PaletteName =
  | "Parisian Dawn" | "Nordic Winter" | "Tokyo Midnight" | "California Haze"
  | "Hong Kong 1962" | "Arrakis Gold" | "Ocean Solitude" | "Silver Gelatin"
  | "Roman Afternoon" | "Seoul Afterglow";

export interface CinematicGradientBackgroundProps {
  /** "showcase" = full film look (card, counter, chrome). "background" = ambient gradient only. Default "showcase". */
  variant?: "showcase" | "background";
  /** Controlled palette: index 0-9 or name. Omit for uncontrolled. */
  palette?: number | PaletteName;
  /** Starting palette when uncontrolled. Default 0 (Parisian Dawn). */
  initialPalette?: number | PaletteName;
  /** Cycle palettes automatically (2.35s each, like the video). Default true; manual switch pauses it. */
  autoPlay?: boolean;
  /** Clicking the background advances the palette. Default true. */
  clickToSwitch?: boolean;
  /** Arrow keys / space switch palettes. Default: true in showcase, false in background. */
  keyboard?: boolean;
  /** Show prev/play/next + copy buttons (showcase only). Default true. */
  showControls?: boolean;
  /** Called whenever the palette changes. */
  onPaletteChange?: (index: number, name: PaletteName) => void;
  /** Your UI, rendered above the gradient. */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

const SWEEP = 2.05, HOLD = 0.3, CYCLE = SWEEP + HOLD, XFADE = 0.45;

/* ===================== colour helpers (OKLab) ===================== */

type Lab = [number, number, number];
const hexRgb = (h: string): Lab => [
  parseInt(h.slice(1, 3), 16) / 255,
  parseInt(h.slice(3, 5), 16) / 255,
  parseInt(h.slice(5, 7), 16) / 255,
];
const srgbToLin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
function rgbToOklab(rgb: Lab): Lab {
  const r = srgbToLin(rgb[0]), g = srgbToLin(rgb[1]), b = srgbToLin(rgb[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function oklabToLin(lab: Lab): Lab {
  let l = lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2];
  let m = lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2];
  let s = lab[0] - 0.0894841775 * lab[1] - 1.291485548 * lab[2];
  l = l * l * l; m = m * m * m; s = s * s * s;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const LABS: Lab[][] = PALETTES.map((p) => p.hex.map((h) => rgbToOklab(hexRgb(h))));
const mixLab = (a: Lab, b: Lab, t: number): Lab => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const resolvePalette = (p: number | PaletteName | undefined): number => {
  if (p === undefined) return 0;
  if (typeof p === "number") return ((p % 10) + 10) % 10;
  const i = PALETTES.findIndex((x) => x.name.join(" ") === p);
  return i < 0 ? 0 : i;
};

/* ============================ shaders ============================ */

const VERT = "attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }";
const FRAG = `
precision highp float;
uniform vec2 uRes; uniform vec4 uCard; uniform float uRad; uniform float uShowCard;
uniform vec3 uC0, uC1, uC2, uC3; uniform float uP; uniform float uTime;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float sdRound(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec3 field(float x){
  vec3 c = mix(uC0, uC1, smoothstep(0.0, 0.34, x));
  c = mix(c, uC2, smoothstep(0.34, 0.72, x));
  c = mix(c, uC3, smoothstep(0.72, 1.18, x));
  return c;
}
void main(){
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = px / uRes;
  vec3 col = mix(uC3, vec3(0.0), 0.25);
  col += uC1 * 0.15 * exp(-3.2 * length((uv - vec2(0.10, -0.05)) * vec2(1.0, 1.5)));
  col += uC2 * 0.32 * exp(-2.6 * length((uv - vec2(0.94, 0.02)) * vec2(1.0, 1.4)));
  col += uC2 * 0.18 * exp(-3.0 * length((uv - vec2(0.06, 1.05)) * vec2(1.0, 1.3)));
  col += mix(uC1, uC2, 0.5) * 0.11 * exp(-3.4 * length((uv - vec2(0.62, 1.12)) * vec2(1.0, 1.2)));
  float beam = sin((uv.x * 1.6 - uv.y * 2.6) * 5.0 + sin(uv.y * 4.0) * 0.8);
  col += (uC1 + uC2) * 0.028 * smoothstep(0.55, 1.0, beam);
  col += uC0 * 0.025 * exp(-4.5 * length(uv - vec2(0.30, 0.30)));
  if (uShowCard > 0.5) {
    vec2 cc = uCard.xy + uCard.zw * 0.5;
    float sd = sdRound(px - cc - vec2(0.0, 14.0), uCard.zw * 0.5, uRad);
    col *= 1.0 - 0.45 * exp(-max(sd, 0.0) / 46.0) * step(0.0, sd);
    float sdCard = sdRound(px - cc, uCard.zw * 0.5, uRad);
    if (sdCard < 1.5) {
      vec2 c = (px - uCard.xy) / uCard.zw;
      float flood = smoothstep(0.90, 1.0, uP) * 0.16;
      float front = 0.32 + 0.68 * pow(uP, 1.35) + flood + mix(0.05, -0.09, pow(clamp(c.y, 0.0, 1.0), 1.25)) + 0.015 * sin(c.y * 3.14159);
      float d = c.x - front;
      vec3 base = field(c.x + (c.y - 0.5) * 0.16);
      vec3 lit = mix(base, uC0, 0.14);
      lit = mix(lit, uC1, 0.16 * smoothstep(0.15, 0.55, c.x));
      lit = mix(lit, uC0, (1.0 - c.y) * 0.08);
      lit = mix(lit, uC3, c.y * 0.10);
      float silk = sin((c.x * 4.2 - c.y * 1.5 + sin(c.y * 5.0 + c.x * 2.0) * 0.35) * 6.2831);
      float silk2 = sin((c.x * 9.0 - c.y * 3.0) * 6.2831 + 1.7);
      float nearFront = exp(-abs(d + 0.10) * 5.0);
      lit += vec3(1.0) * (0.020 * smoothstep(0.2, 1.0, silk) + 0.012 * smoothstep(0.3, 1.0, silk2)) * (0.35 + nearFront);
      lit = mix(lit, mix(uC0, vec3(1.0), 0.35), nearFront * 0.12 * smoothstep(0.0, -0.06, d));
      lit *= 1.0 - 0.05 * smoothstep(0.3, 1.0, -silk);
      vec3 ahead = mix(base, uC3, 0.48);
      ahead = mix(ahead, uC3, c.y * 0.18);
      ahead += uC2 * 0.16 * exp(-abs(d) * 8.0);
      vec3 card = mix(lit, ahead, smoothstep(-0.055, 0.085, d));
      float lines = abs(fract(d * 26.0) - 0.5);
      float contour = smoothstep(0.46, 0.5, lines) * exp(-abs(d + 0.06) * 7.0) * smoothstep(0.07, -0.02, d);
      card += vec3(1.0) * contour * 0.075;
      card += vec3(1.0) * exp(-abs(d) * 80.0) * 0.11;
      card += vec3(1.0) * 0.05 * exp(-c.y * 5.0);
      float cover = smoothstep(1.0, -1.0, sdCard);
      col = mix(col, card, cover);
      col += vec3(1.0) * smoothstep(1.6, 0.4, abs(sdCard)) * 0.28;
    }
  }
  float vig = smoothstep(1.25, 0.42, length((uv - 0.5) * vec2(1.25, 1.45)));
  col *= mix(0.42, 1.0, vig);
  col = pow(col, vec3(1.04));
  float g = hash(floor(px / 1.6) + fract(uTime) * 371.0) - 0.5;
  col += g * 0.020;
  col = clamp(col, 0.0, 1.0);
  col = mix(col * 12.92, 1.055 * pow(col, vec3(1.0/2.4)) - 0.055, step(0.0031308, col));
  gl_FragColor = vec4(col, 1.0);
}`;

/* ============================ styles ============================ */

const CSS = `
.cgb{position:fixed;inset:0;overflow:hidden;background:#0d0f14;color:#f5f1ea;
 font-family:ui-sans-system,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
 -webkit-font-smoothing:antialiased}
.cgb canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.cgb-stage{position:relative;z-index:2;height:100dvh;display:flex;flex-direction:column;align-items:center;
 padding:clamp(14px,3.2vh,34px) clamp(16px,4vw,56px) clamp(12px,2.6vh,28px);
 user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
.cgb-clickable{cursor:pointer}
.cgb-chrome{width:100%;max-width:1240px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.cgb-brand{display:flex;align-items:center;gap:10px;font-size:12px;font-weight:600;letter-spacing:.22em}
.cgb-film{font-size:11px;letter-spacing:.3em;opacity:.92;white-space:nowrap}
.cgb-controls{display:flex;align-items:center;gap:2px;padding:4px;background:rgba(10,10,14,.34);
 border:1px solid rgba(255,255,255,.16);border-radius:999px;backdrop-filter:blur(10px)}
.cgb-controls button{appearance:none;border:0;background:transparent;color:#f5f1ea;cursor:pointer;
 min-height:36px;min-width:36px;padding:0 10px;border-radius:999px;
 font:500 11px/1 ui-sans-system,system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;
 display:inline-flex;align-items:center;gap:6px}
.cgb-controls button:hover{background:rgba(255,255,255,.13)}
.cgb-controls button:focus-visible,.cgb-dot:focus-visible,.cgb-hex:focus-visible{outline:2px solid rgba(255,255,255,.85);outline-offset:2px}
.cgb-controls .cgb-sep{width:1px;height:18px;background:rgba(255,255,255,.22);margin:0 3px}
.cgb-controls .cgb-state{font-size:10px;letter-spacing:.16em;text-transform:uppercase;opacity:.75;padding:0 8px 0 4px;white-space:nowrap}
.cgb-cardwrap{flex:1;width:100%;display:flex;align-items:center;justify-content:center;min-height:0;padding:2.2vh 0 1.6vh}
.cgb-card{position:relative;width:min(86vw,1180px);height:clamp(250px,46vh,480px);border-radius:36px}
.cgb-cardtext{position:absolute;left:clamp(22px,5.5%,72px);top:50%;transform:translateY(-54%);max-width:72%;pointer-events:none}
.cgb-kicker{font-size:clamp(9px,1.15vw,12px);font-weight:600;letter-spacing:.34em;color:rgba(20,16,14,.78);margin-bottom:clamp(8px,1.6vh,16px)}
.cgb-kicker i{display:inline-block;width:6px;height:6px;border-radius:50%;background:rgba(20,16,14,.85);margin-right:10px;vertical-align:2px}
.cgb-name{font-family:Georgia,"Iowan Old Style","Times New Roman",Times,serif;
 font-size:clamp(30px,5.4vw,68px);line-height:1.04;color:#171310;white-space:nowrap;animation:cgbIn .55s cubic-bezier(.22,.8,.3,1) both}
.cgb-name em{font-style:italic;font-weight:400}
@keyframes cgbIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.cgb-percent{position:absolute;right:clamp(20px,5%,64px);top:50%;transform:translateY(-56%);
 font-family:Georgia,"Iowan Old Style","Times New Roman",Times,serif;font-size:clamp(38px,5.6vw,72px);
 line-height:1;color:#fff;pointer-events:none;text-shadow:0 1px 22px rgba(0,0,0,.35);font-variant-numeric:tabular-nums}
.cgb-percent sup{font-size:.42em;margin-left:.12em}
.cgb-hexes{width:min(86vw,1180px);display:flex;justify-content:space-between;gap:10px 18px;flex-wrap:wrap}
.cgb-hex{appearance:none;border:0;background:transparent;color:#f5f1ea;cursor:pointer;display:inline-flex;
 align-items:center;gap:10px;padding:8px 4px;min-height:40px;
 font:500 clamp(11px,1.3vw,14px)/1 ui-monospace,"SF Mono",Menlo,Consolas,monospace;letter-spacing:.06em}
.cgb-hex .cgb-sw{width:clamp(16px,2vw,24px);height:clamp(16px,2vw,24px);border-radius:50%;
 box-shadow:inset 0 0 0 1px rgba(255,255,255,.35),0 2px 10px rgba(0,0,0,.35)}
.cgb-hex:hover{text-decoration:underline;text-underline-offset:4px}
.cgb-bottom{width:100%;max-width:1240px;display:flex;align-items:center;justify-content:space-between;gap:14px;margin-top:clamp(10px,2.4vh,26px)}
.cgb-lightline{display:flex;align-items:center;gap:10px;font-size:13px;white-space:nowrap}
.cgb-bars{display:inline-flex;align-items:center;gap:2.5px}
.cgb-bars i{display:block;width:2px;background:#f5f1ea;border-radius:1px}
.cgb-dots{display:flex;align-items:center;gap:2px}
.cgb-dot{appearance:none;border:0;background:transparent;cursor:pointer;padding:0;width:26px;height:40px;display:grid;place-items:center;border-radius:999px}
.cgb-dot i{display:block;width:9px;height:9px;border-radius:50%;opacity:.55;transition:all .3s;box-shadow:inset 0 0 0 1px rgba(255,255,255,.25)}
.cgb-dot:hover i{opacity:.9}
.cgb-dot[aria-current="true"] i{width:13px;height:13px;opacity:1;box-shadow:0 0 0 2px rgba(10,10,14,.55),0 0 0 3.5px rgba(255,255,255,.9)}
.cgb-index{display:flex;align-items:center;gap:12px;font:500 13px/1 ui-monospace,Menlo,Consolas,monospace;white-space:nowrap}
.cgb-track{position:relative;width:clamp(44px,7vw,92px);height:1px;background:rgba(255,255,255,.32)}
.cgb-fill{position:absolute;left:0;top:0;height:1px;background:#fff;width:0%}
.cgb-dim{opacity:.55}
.cgb-toast{position:absolute;left:50%;bottom:clamp(64px,12vh,110px);transform:translate(-50%,8px);z-index:5;
 pointer-events:none;background:rgba(12,12,16,.72);border:1px solid rgba(255,255,255,.2);color:#f5f1ea;
 padding:9px 16px;border-radius:999px;font-size:12px;letter-spacing:.08em;opacity:0;transition:opacity .3s,transform .3s;
 backdrop-filter:blur(8px);max-width:92vw;text-align:center}
.cgb-toast.cgb-show{opacity:1;transform:translate(-50%,0)}
.cgb-children{position:relative;z-index:2;height:100%}
@media (max-width:760px){
 .cgb-chrome{flex-wrap:wrap}
 .cgb-controls{order:3;margin:10px auto 0;max-width:100%;flex-wrap:wrap;justify-content:center;border-radius:22px}
 .cgb-controls .cgb-state,.cgb-playlabel{display:none}
 .cgb-bottom{flex-wrap:wrap}
 .cgb-dots{order:-1;width:100%;justify-content:center}
 .cgb-card{width:92vw;height:clamp(230px,40vh,360px);border-radius:28px}
 .cgb-hexes{width:92vw;justify-content:flex-start}
 .cgb-hex{flex:1 1 40%}
 .cgb-name{white-space:normal}
 .cgb-percent{top:auto;bottom:16%;transform:none}
 .cgb-cardtext{top:38%;max-width:88%}
 .cgb-lightline .cgb-txt{display:none}
 .cgb-dot{width:22px}
}
@media (prefers-reduced-motion:reduce){.cgb-name{animation:none}.cgb-dot i,.cgb-toast{transition:none}}
`;

/* =========================== component =========================== */

export default function CinematicGradientBackground({
  variant = "showcase",
  palette,
  initialPalette,
  autoPlay = true,
  clickToSwitch = true,
  keyboard,
  showControls = true,
  onPaletteChange,
  children,
  className,
  style,
}: CinematicGradientBackgroundProps) {
  const showcase = variant === "showcase";
  const useKeyboard = keyboard ?? showcase;

  const [idx, setIdx] = useState(() => resolvePalette(palette ?? initialPalette));
  const [auto, setAuto] = useState(autoPlay);
  const [toastMsg, setToastMsg] = useState("");

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const pctRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const state = useRef({
    idx: resolvePalette(palette ?? initialPalette),
    prevIdx: resolvePalette(palette ?? initialPalette),
    cycleT: 0,
    xfadeT: 1,
    auto: autoPlay,
    sweeping: true,
    reduced: false,
  });
  const onChangeRef = useRef(onPaletteChange);
  onChangeRef.current = onPaletteChange;

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(""), 2200);
  }, []);

  const goTo = useCallback((i: number, manual: boolean) => {
    const s = state.current;
    s.prevIdx = s.idx;
    s.idx = ((i % 10) + 10) % 10;
    s.cycleT = 0;
    s.xfadeT = s.reduced ? 1 : 0;
    s.sweeping = true;
    if (manual && s.auto) { s.auto = false; setAuto(false); }
    setIdx(s.idx);
    onChangeRef.current?.(s.idx, PALETTES[s.idx].name.join(" ") as PaletteName);
  }, []);

  const advance = useCallback((manual: boolean) => goTo(state.current.idx + 1, manual), [goTo]);

  /* controlled palette prop */
  const paletteProp = palette === undefined ? undefined : resolvePalette(palette);
  useEffect(() => {
    if (paletteProp !== undefined && paletteProp !== state.current.idx) goTo(paletteProp, false);
  }, [paletteProp, goTo]);

  /* autoPlay prop sync */
  useEffect(() => {
    state.current.auto = autoPlay;
    setAuto(autoPlay);
  }, [autoPlay]);

  /* keyboard */
  useEffect(() => {
    if (!useKeyboard) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const t = ev.target as HTMLElement | null;
      if (ev.key === " " && t?.closest?.("button")) return;
      if (ev.key === "ArrowRight" || ev.key === " ") { ev.preventDefault(); advance(true); }
      else if (ev.key === "ArrowLeft") { ev.preventDefault(); goTo(state.current.idx - 1, true); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [useKeyboard, advance, goTo]);

  /* WebGL render loop */
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const s = state.current;
    s.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (s.reduced) { s.auto = false; setAuto(false); s.cycleT = SWEEP; }

    const gl = (canvas.getContext("webgl", { antialias: false, alpha: false }) ||
      canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return; // wrapper background colour remains as fallback

    const sh = (type: number, src: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
    };
    const vs = sh(gl.VERTEX_SHADER, VERT);
    const fs = sh(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U: Record<string, WebGLUniformLocation | null> = {};
    ["uRes", "uCard", "uRad", "uShowCard", "uC0", "uC1", "uC2", "uC3", "uP", "uTime"]
      .forEach((n) => { U[n] = gl.getUniformLocation(prog, n); });

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.round(wrap.clientWidth * dpr);
      canvas.height = Math.round(wrap.clientHeight * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();

    let raf = 0;
    let lastTs: number | null = null;
    let lastPct = -1;
    const frame = (ts: number) => {
      // Reduced motion: draw one static frame and stop — a full-screen
      // WebGL redraw at 60fps forever is wasted GPU/battery (stress test
      // 2026-12-26). Resize re-arms a single frame via onResize below.
      if (!s.reduced) raf = requestAnimationFrame(frame);
      if (lastTs === null) lastTs = ts;
      const dt = Math.min((ts - lastTs) / 1000, 0.1);
      lastTs = ts;
      if (document.hidden) return;

      if (!s.reduced) {
        if (s.xfadeT < 1) s.xfadeT = Math.min(1, s.xfadeT + dt / XFADE);
        if (s.auto || s.sweeping) s.cycleT += dt;
        if (!s.auto && s.cycleT >= SWEEP) { s.cycleT = SWEEP; s.sweeping = false; }
        if (s.auto && s.cycleT >= CYCLE) advance(false);
      } else { s.cycleT = SWEEP; s.xfadeT = 1; }

      const t = clamp01(s.cycleT / SWEEP);
      const p = s.reduced ? 1 : t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const pct = Math.round(p * 100);
      if (pct !== lastPct) {
        lastPct = pct;
        if (pctRef.current) pctRef.current.innerHTML = pct + "<sup>%</sup>";
        if (fillRef.current) fillRef.current.style.width = pct + "%";
      }
      if (pctRef.current) {
        const holdFade = s.auto ? smooth(SWEEP + 0.04, CYCLE - 0.02, s.cycleT) : 0;
        pctRef.current.style.opacity = s.reduced ? "0" : String(1 - holdFade * 0.92);
      }

      const e = s.xfadeT * s.xfadeT * (3 - 2 * s.xfadeT);
      const cols = [0, 1, 2, 3].map((i) => oklabToLin(mixLab(LABS[s.prevIdx][i], LABS[s.idx][i], e)));
      const wrapRect = wrap.getBoundingClientRect();
      const dpr = wrapRect.width ? canvas.width / wrapRect.width : 1;
      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      if (showcase && cardRef.current) {
        const r = cardRef.current.getBoundingClientRect();
        gl.uniform4f(U.uCard, (r.left - wrapRect.left) * dpr, (r.top - wrapRect.top) * dpr, r.width * dpr, r.height * dpr);
        gl.uniform1f(U.uRad, (window.innerWidth <= 760 ? 28 : 36) * dpr);
        gl.uniform1f(U.uShowCard, 1);
      } else {
        gl.uniform4f(U.uCard, -10000, -10000, 10, 10);
        gl.uniform1f(U.uRad, 0);
        gl.uniform1f(U.uShowCard, 0);
      }
      gl.uniform3fv(U.uC0, cols[0]);
      gl.uniform3fv(U.uC1, cols[1]);
      gl.uniform3fv(U.uC2, cols[2]);
      gl.uniform3fv(U.uC3, cols[3]);
      gl.uniform1f(U.uP, p);
      gl.uniform1f(U.uTime, s.reduced ? 0 : ts / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const onResize = () => {
      resize();
      if (s.reduced) raf = requestAnimationFrame(frame);
    };
    window.addEventListener("resize", onResize);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [advance, showcase]);

  const copyText = useCallback(async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg);
    } catch {
      toast("Copy failed — clipboard unavailable");
    }
  }, [toast]);

  const p = PALETTES[idx];
  const varsText = () =>
    `/* ${p.name.join(" ")} — cinematic gradient */\n:root {\n` +
    p.hex.map((h, i) => `  --cine-${i + 1}: ${h};`).join("\n") + "\n}";
  const snippetText = () => [
    `/* ${p.name.join(" ")} — drop-in cinematic gradient background.`,
    `   Usage: <div class="cine-bg"></div> behind your content. */`,
    ":root {",
    p.hex.map((h, i) => `  --cine-${i + 1}: ${h};`).join("\n"),
    "}",
    ".cine-bg {",
    "  position: fixed; inset: 0; z-index: -1; overflow: hidden;",
    "  background:",
    "    radial-gradient(90% 70% at 12% 0%, color-mix(in oklab, var(--cine-2) 55%, transparent), transparent 60%),",
    "    radial-gradient(90% 80% at 92% 8%, color-mix(in oklab, var(--cine-3) 70%, transparent), transparent 62%),",
    "    linear-gradient(102deg, var(--cine-1) 0%, var(--cine-2) 38%, var(--cine-3) 78%, var(--cine-4) 112%);",
    "  background-size: 160% 160%, 160% 160%, 220% 100%;",
    "  animation: cine-sweep 9s ease-in-out infinite alternate;",
    "}",
    ".cine-bg::after {",
    '  content: ""; position: absolute; inset: 0;',
    "  background: radial-gradient(115% 90% at 50% 45%, transparent 52%, rgba(0,0,0,.55) 100%);",
    "}",
    "@keyframes cine-sweep {",
    "  from { background-position: 0% 0%, 100% 0%, 0% 50%; }",
    "  to   { background-position: 30% 10%, 70% 15%, 100% 50%; }",
    "}",
    "@media (prefers-reduced-motion: reduce) { .cine-bg { animation: none; } }",
  ].join("\n");

  const onStageClick = (ev: ReactMouseEvent) => {
    if (!clickToSwitch) return;
    if ((ev.target as HTMLElement).closest("button, a, [data-cgb-no-switch]")) return;
    advance(true);
  };

  const toggleAuto = () => {
    const s = state.current;
    if (s.auto) s.sweeping = false;
    s.auto = !s.auto;
    setAuto(s.auto);
    toast(s.auto ? "Auto-play on — cycling every 2.35s" : "Auto-play paused — click anywhere to switch");
  };

  return (
    <div ref={wrapRef} className={`cgb${className ? " " + className : ""}`} style={style}
      onClick={onStageClick} title={clickToSwitch ? "Click anywhere to switch gradient" : undefined}>
      <style>{CSS}</style>
      <canvas ref={canvasRef} aria-hidden="true" />

      {showcase ? (
        <main className={`cgb-stage${clickToSwitch ? " cgb-clickable" : ""}`}>
          <header className="cgb-chrome">
            <div className="cgb-brand">◉&nbsp;UI&nbsp;MOMENTS</div>
            {showControls && (
              <nav className="cgb-controls" aria-label="Gradient controls">
                <button type="button" aria-label="Previous palette" onClick={() => goTo(idx - 1, true)}>‹</button>
                <button type="button" aria-label={auto ? "Pause auto-play" : "Resume auto-play"}
                  aria-pressed={auto} onClick={toggleAuto}>
                  {auto ? "❚❚" : "▶"}<span className="cgb-playlabel">{auto ? "Pause" : "Play"}</span>
                </button>
                <button type="button" aria-label="Next palette" onClick={() => advance(true)}>›</button>
                <span className="cgb-sep" aria-hidden="true" />
                <button type="button" onClick={() => copyText(varsText(), `${p.name.join(" ")} CSS variables copied`)}>Copy vars</button>
                <button type="button" onClick={() => copyText(snippetText(), "Drop-in background snippet copied")}>Copy snippet</button>
                <span className="cgb-state">{auto ? <><b>Auto</b> · 2.35s</> : <><b>Manual</b> · click to switch</>}</span>
              </nav>
            )}
            <div className="cgb-film">35MM&nbsp;&nbsp;CINEMA</div>
          </header>

          <section className="cgb-cardwrap">
            <div className="cgb-card" ref={cardRef}>
              <div className="cgb-cardtext">
                <div className="cgb-kicker"><i />COLOR&nbsp;STUDY</div>
                <div className="cgb-name" key={idx}>{p.name[0]} <em>{p.name[1]}</em></div>
              </div>
              <div className="cgb-percent" ref={pctRef} aria-hidden="true">0<sup>%</sup></div>
            </div>
          </section>

          <section className="cgb-hexes" aria-label="Palette colours — click a hex to copy it">
            {p.hex.map((h) => (
              <button key={h} type="button" className="cgb-hex" title={`Copy ${h}`}
                onClick={() => copyText(h, `${h} copied`)}>
                <span className="cgb-sw" style={{ background: h }} />{h}
              </button>
            ))}
          </section>

          <footer className="cgb-bottom">
            <div className="cgb-lightline">
              <span className="cgb-bars" aria-hidden="true">
                {[7, 11, 15, 11, 7].map((h, i) => <i key={i} style={{ height: h }} />)}
              </span>
              <span className="cgb-txt">Light in a Line</span>
            </div>
            <nav className="cgb-dots" aria-label="Choose a palette">
              {PALETTES.map((pal, i) => (
                <button key={pal.name.join(" ")} type="button" className="cgb-dot"
                  aria-label={`Palette ${i + 1}: ${pal.name.join(" ")}`}
                  aria-current={i === idx ? "true" : undefined}
                  title={pal.name.join(" ")} onClick={() => goTo(i, true)}>
                  <i style={{ background: pal.hex[1] }} />
                </button>
              ))}
            </nav>
            <div className="cgb-index">
              <span>{String(idx + 1).padStart(2, "0")}</span>
              <span className="cgb-track"><span className="cgb-fill" ref={fillRef} /></span>
              <span className="cgb-dim">10</span>
            </div>
          </footer>
          {children}
        </main>
      ) : (
        children && <div className="cgb-children">{children}</div>
      )}

      <div className={`cgb-toast${toastMsg ? " cgb-show" : ""}`} role="status">{toastMsg}</div>
    </div>
  );
}
