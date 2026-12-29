import { useEffect, useRef, useState } from 'react';

interface SplashScreenProps {
  onComplete: () => void;
}

interface SwarmDot {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  exitX: number;
  exitY: number;
  size: number;
  delay: number;
  color: string;
  phase: number;
}

const TOTAL_DURATION_MS = 3000;

function sampleStarTargets(count: number, cx: number, cy: number, outerR: number): Array<{ x: number; y: number }> {
  const innerR = outerR * 0.4;
  const vertices: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    vertices.push({
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
    });
  }

  const pts: Array<{ x: number; y: number }> = [];
  const edgeDots = Math.floor(count * 0.78);
  const perEdge = Math.max(1, Math.floor(edgeDots / 10));

  for (let e = 0; e < 10; e++) {
    const a = vertices[e];
    const b = vertices[(e + 1) % 10];
    for (let j = 0; j < perEdge; j++) {
      const t = j / perEdge;
      const jitter = (Math.random() - 0.5) * 1.4;
      pts.push({
        x: a.x + (b.x - a.x) * t + jitter,
        y: a.y + (b.y - a.y) * t + jitter,
      });
    }
  }

  // Subtle inner ridge dots for a sculpted 5-point silhouette
  const innerRidgeDots = Math.floor(count * 0.12);
  for (let i = 0; i < innerRidgeDots; i++) {
    const tipIndex = (i % 5) * 2;
    const tip = vertices[tipIndex];
    const t = 0.2 + Math.random() * 0.7;
    pts.push({
      x: cx + (tip.x - cx) * t + (Math.random() - 0.5) * 1.2,
      y: cy + (tip.y - cy) * t + (Math.random() - 0.5) * 1.2,
    });
  }

  // Fill warm golden core with tight dust dots
  while (pts.length < count) {
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.pow(Math.random(), 0.85) * (outerR * 0.34);
    pts.push({
      x: cx + Math.cos(angle) * dist,
      y: cy + Math.sin(angle) * dist,
    });
  }

  return pts;
}

function traceStarPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function easeOutExpo(t: number): number {
  return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function SplashScreen({ onComplete }: SplashScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = width / 2;
    const cy = height / 2 - 22;
    const outerR = Math.min(width, height) * (width < 640 ? 0.21 : 0.17);
    const dotCount = width < 640 ? 220 : 320;

    const targets = sampleStarTargets(dotCount, cx, cy, outerR);
    const colors = [
      '253, 224, 71',  // crisp yellow
      '250, 204, 21',  // vibrant golden yellow
      '245, 196, 81',  // champagne gold
      '254, 240, 138', // soft bright yellow
      '255, 250, 205', // warm cream-yellow highlight
    ];

    const dots: SwarmDot[] = targets.map((tgt, idx) => {
      const startAngle = Math.random() * Math.PI * 2;
      const startDist = Math.max(width, height) * (0.45 + Math.random() * 0.45);
      const exitAngle = Math.atan2(tgt.y - cy, tgt.x - cx) + (Math.random() - 0.5) * 0.4;
      const exitDist = Math.max(width, height) * (0.55 + Math.random() * 0.45);
      return {
        startX: cx + Math.cos(startAngle) * startDist,
        startY: cy + Math.sin(startAngle) * startDist,
        targetX: tgt.x,
        targetY: tgt.y,
        exitX: cx + Math.cos(exitAngle) * exitDist,
        exitY: cy + Math.sin(exitAngle) * exitDist,
        size: 1.15 + Math.random() * 1.9,
        delay: (idx % 20) * 0.015 + Math.random() * 0.12,
        color: colors[Math.floor(Math.random() * colors.length)],
        phase: Math.random() * Math.PI * 2,
      };
    });

    const startTime = performance.now();
    let raf = 0;
    let finished = false;

    const render = (now: number) => {
      if (finished) return;
      const elapsed = now - startTime;
      const raw = Math.min(1, elapsed / TOTAL_DURATION_MS);

      setProgress(raw);
      if (raw >= 0.82) {
        setExiting(true);
      }

      ctx.clearRect(0, 0, width, height);

      // Warm golden-yellow central bloom as dots converge
      const bloomAlpha =
        raw < 0.55
          ? easeInOutCubic(Math.min(1, raw / 0.55)) * 0.42
          : (1 - Math.min(1, (raw - 0.55) / 0.45)) * 0.46;

      const coreGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, outerR * 2.3);
      coreGlow.addColorStop(0, `rgba(253, 224, 71, ${bloomAlpha})`);
      coreGlow.addColorStop(0.45, `rgba(245, 196, 81, ${bloomAlpha * 0.3})`);
      coreGlow.addColorStop(1, 'rgba(17, 22, 34, 0)');
      ctx.fillStyle = coreGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR * 2.3, 0, Math.PI * 2);
      ctx.fill();

      // Subtle crisp star silhouette fading in once dots assemble
      let shapeAlpha = 0;
      if (raw >= 0.42 && raw < 0.58) {
        shapeAlpha = easeInOutCubic((raw - 0.42) / 0.16);
      } else if (raw >= 0.58 && raw < 0.78) {
        shapeAlpha = 1;
      } else if (raw >= 0.78) {
        shapeAlpha = Math.max(0, 1 - (raw - 0.78) / 0.14);
      }

      if (shapeAlpha > 0.01) {
        const pulse =
          raw >= 0.58 && raw < 0.78 ? Math.sin(((raw - 0.58) / 0.2) * Math.PI) : 0;
        const breathe = 1 + pulse * 0.05;
        const curOuter = outerR * breathe;
        const curInner = curOuter * 0.4;

        ctx.save();
        traceStarPath(ctx, cx, cy, curOuter, curInner);
        const fillGrad = ctx.createLinearGradient(cx - curOuter, cy - curOuter, cx + curOuter, cy + curOuter);
        fillGrad.addColorStop(0, `rgba(254, 240, 138, ${shapeAlpha * 0.28})`);
        fillGrad.addColorStop(0.5, `rgba(250, 204, 21, ${shapeAlpha * 0.2})`);
        fillGrad.addColorStop(1, `rgba(234, 179, 8, ${shapeAlpha * 0.12})`);
        ctx.fillStyle = fillGrad;
        ctx.fill();

        ctx.strokeStyle = `rgba(253, 224, 71, ${shapeAlpha * 0.62})`;
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.stroke();

        // Delicate facet lines from center to tips for a sharper star look
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const angle = -Math.PI / 2 + (i * Math.PI * 2) / 5;
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(angle) * curOuter, cy + Math.sin(angle) * curOuter);
        }
        ctx.strokeStyle = `rgba(255, 251, 200, ${shapeAlpha * 0.28})`;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }

      // Animate every glowing dot
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        let x: number;
        let y: number;
        let alpha: number;
        let radius = d.size;

        if (raw < 0.58) {
          // Swirl inward and assemble into crisp star constellation
          const local = Math.max(0, Math.min(1, (raw - d.delay) / (0.58 - d.delay)));
          const eased = easeOutExpo(local);
          const swirl = (1 - eased) * 1.45;
          const dx = d.startX - d.targetX;
          const dy = d.startY - d.targetY;
          const rx = dx * Math.cos(swirl) - dy * Math.sin(swirl);
          const ry = dx * Math.sin(swirl) + dy * Math.cos(swirl);
          x = d.targetX + rx * (1 - eased);
          y = d.targetY + ry * (1 - eased);
          alpha = 0.2 + eased * 0.8;
        } else if (raw < 0.78) {
          // Crisp radiant breathing hold with minimal jitter so outline stays sharp
          const pulse = Math.sin(((raw - 0.58) / 0.2) * Math.PI);
          const breathe = 1 + pulse * 0.05;
          x = cx + (d.targetX - cx) * breathe + Math.sin(elapsed * 0.008 + d.phase) * 0.55;
          y = cy + (d.targetY - cy) * breathe + Math.cos(elapsed * 0.008 + d.phase) * 0.55;
          alpha = 0.82 + Math.sin(elapsed * 0.01 + d.phase) * 0.18;
          radius = d.size * (1 + pulse * 0.22);
        } else {
          // Graceful supernova scatter reveal
          const local = Math.max(0, Math.min(1, (raw - 0.78) / 0.22));
          const eased = easeInOutCubic(local);
          x = d.targetX + (d.exitX - d.targetX) * eased;
          y = d.targetY + (d.exitY - d.targetY) * eased;
          alpha = (1 - eased) * 0.95;
          radius = d.size * (1 - eased * 0.3);
        }

        // Warm glow aura
        if (radius > 1.45) {
          ctx.fillStyle = `rgba(${d.color}, ${alpha * 0.3})`;
          ctx.beginPath();
          ctx.arc(x, y, radius * 2.8, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `rgba(${d.color}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      if (raw >= 1) {
        finished = true;
        onComplete();
        return;
      }
      raf = window.requestAnimationFrame(render);
    };

    raf = window.requestAnimationFrame(render);

    return () => {
      finished = true;
      window.cancelAnimationFrame(raf);
    };
  }, [onComplete]);

  return (
    <div
      onClick={onComplete}
      role="status"
      aria-label="Загрузка StarWish"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-end pb-16 sm:pb-20 cursor-pointer transition-opacity duration-500 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        background:
          'radial-gradient(ellipse at 50% 45%, #1D2538 0%, #121826 70%, #0D121D 100%)',
      }}
    >
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      <div className="relative z-10 flex flex-col items-center gap-4 text-center select-none">
        <div
          className="font-display text-4xl sm:text-5xl font-extrabold tracking-[-0.03em] text-white transition-all duration-500"
          style={{
            opacity: !exiting ? 1 : 0,
            transform: progress > 0.04 ? 'translateY(0)' : 'translateY(8px)',
            textShadow: '0 4px 26px rgba(250, 204, 21, 0.36)',
          }}
        >
          StarWish
        </div>

        {/* Hairline stardust progress line */}
        <div className="w-44 h-[2px] rounded-full bg-white/15 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-yellow-200 via-yellow-300 to-amber-400"
            style={{
              width: `${Math.round(progress * 100)}%`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
