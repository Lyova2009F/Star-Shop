import { useEffect, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  twinklePhase: number;
  twinkleSpeed: number;
  color: string;
  depth: number;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  length: number;
}

const STAR_COLORS = [
  '255, 252, 240', // warm ivory
  '251, 191, 36',  // champagne gold
  '253, 224, 71',  // radiant gold
  '186, 230, 253', // cool starlight blue
  '226, 232, 240', // silver dust
];

export function CosmicBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let animationId = 0;

    const pointer = {
      x: width / 2,
      y: height / 2,
      active: false,
    };

    const particles: Particle[] = [];
    const shootingStars: ShootingStar[] = [];

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const initParticles = () => {
      particles.length = 0;
      const density = Math.min(200, Math.max(85, Math.floor((width * height) / 8500)));
      for (let i = 0; i < density; i++) {
        const depth = 0.25 + Math.random() * 0.95;
        const x = Math.random() * width;
        const y = Math.random() * height;
        const color = STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)];
        particles.push({
          x,
          y,
          baseX: x,
          baseY: y,
          vx: (Math.random() - 0.5) * 0.22 * depth,
          vy: (-0.08 - Math.random() * 0.26) * depth,
          radius: (0.7 + Math.random() * 1.9) * (0.6 + depth * 0.55),
          alpha: 0.2 + Math.random() * 0.65,
          twinklePhase: Math.random() * Math.PI * 2,
          twinkleSpeed: 0.012 + Math.random() * 0.032,
          color,
          depth,
        });
      }
    };

    const spawnShootingStar = () => {
      if (shootingStars.length >= 2) return;
      const startX = Math.random() * width * 0.85;
      const startY = Math.random() * height * 0.35;
      const speed = 7 + Math.random() * 5;
      const angle = Math.PI * 0.16 + Math.random() * 0.12;
      shootingStars.push({
        x: startX,
        y: startY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        maxLife: 42 + Math.random() * 28,
        length: 75 + Math.random() * 70,
      });
    };

    const drawFrame = (time: number) => {
      ctx.clearRect(0, 0, width, height);

      // Draw stardust dots
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (!prefersReducedMotion) {
          p.twinklePhase += p.twinkleSpeed;
          p.x += p.vx + Math.sin(time * 0.00045 + p.twinklePhase) * 0.09 * p.depth;
          p.y += p.vy;

          // Subtle magnetic drift away from cursor/touch
          if (pointer.active) {
            const dx = p.x - pointer.x;
            const dy = p.y - pointer.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < 18000 && distSq > 1) {
              const dist = Math.sqrt(distSq);
              const force = (1 - dist / 134) * 1.15 * p.depth;
              p.x += (dx / dist) * force;
              p.y += (dy / dist) * force;
            }
          }

          if (p.y < -12) {
            p.y = height + 12;
            p.x = Math.random() * width;
          }
          if (p.x < -12) p.x = width + 12;
          if (p.x > width + 12) p.x = -12;
        }

        const twinkle = 0.58 + Math.sin(p.twinklePhase) * 0.42;
        const opacity = Math.max(0.08, Math.min(1, p.alpha * twinkle));

        // Soft glow halo on brighter dots
        if (p.radius > 1.35) {
          const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius * 4.5);
          glow.addColorStop(0, `rgba(${p.color}, ${opacity * 0.55})`);
          glow.addColorStop(1, `rgba(${p.color}, 0)`);
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * 4.5, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `rgba(${p.color}, ${opacity})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw occasional shooting stars
      if (!prefersReducedMotion) {
        if (Math.random() < 0.008) {
          spawnShootingStar();
        }
        for (let i = shootingStars.length - 1; i >= 0; i--) {
          const s = shootingStars[i];
          s.x += s.vx;
          s.y += s.vy;
          s.life += 1;

          const progress = s.life / s.maxLife;
          const alpha = Math.sin(progress * Math.PI) * 0.85;
          const tailX = s.x - (s.vx / 10) * s.length;
          const tailY = s.y - (s.vy / 10) * s.length;

          const grad = ctx.createLinearGradient(tailX, tailY, s.x, s.y);
          grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
          grad.addColorStop(0.75, `rgba(251, 191, 36, ${alpha * 0.45})`);
          grad.addColorStop(1, `rgba(255, 252, 240, ${alpha})`);

          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(s.x, s.y);
          ctx.stroke();

          // Glowing head dot
          ctx.fillStyle = `rgba(255, 252, 240, ${alpha})`;
          ctx.beginPath();
          ctx.arc(s.x, s.y, 1.8, 0, Math.PI * 2);
          ctx.fill();

          if (s.life >= s.maxLife) {
            shootingStars.splice(i, 1);
          }
        }
      }

      if (!prefersReducedMotion) {
        animationId = window.requestAnimationFrame(drawFrame);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };

    const onPointerLeave = () => {
      pointer.active = false;
    };

    const onResize = () => {
      resize();
      initParticles();
    };

    resize();
    initParticles();
    drawFrame(0);

    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerleave', onPointerLeave);

    return () => {
      window.cancelAnimationFrame(animationId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 overflow-hidden pointer-events-none bg-[#121826]"
    >
      {/* Velvety twilight slate base (not pitch black, no harsh neon) */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 90% 65% at 50% -10%, rgba(148, 163, 184, 0.16), transparent 60%), radial-gradient(ellipse 75% 55% at 50% 35%, rgba(234, 179, 8, 0.08), transparent 65%), radial-gradient(ellipse 85% 65% at 10% 100%, rgba(51, 65, 85, 0.42), transparent 60%), radial-gradient(ellipse 80% 60% at 92% 85%, rgba(120, 88, 42, 0.12), transparent 55%)',
        }}
      />

      {/* Soft atmospheric light drift */}
      <div
        className="absolute -top-[16%] left-[14%] w-[56vw] h-[56vw] max-w-[720px] max-h-[720px] rounded-full blur-[130px] animate-nebula"
        style={{
          background:
            'radial-gradient(circle, rgba(245, 196, 81, 0.085) 0%, rgba(202, 138, 4, 0.02) 50%, transparent 72%)',
        }}
      />
      <div
        className="absolute -bottom-[20%] right-[8%] w-[60vw] h-[60vw] max-w-[760px] max-h-[760px] rounded-full blur-[140px] animate-nebula"
        style={{
          animationDelay: '-9s',
          background:
            'radial-gradient(circle, rgba(148, 163, 184, 0.12) 0%, rgba(71, 85, 105, 0.04) 50%, transparent 74%)',
        }}
      />

      {/* Interactive dot-field stardust canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full opacity-90" />

      {/* Gentle edge depth vignette */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, transparent 50%, rgba(11, 15, 25, 0.48) 100%)',
        }}
      />
    </div>
  );
}
