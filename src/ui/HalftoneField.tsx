import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';

interface Dot {
  ox: number;
  oy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const DOT_PALETTE = {
  light: { rest: [17, 24, 39, 0.13] as const, active: [29, 78, 216, 0.68] as const },
  dark: { rest: [148, 163, 184, 0.16] as const, active: [96, 165, 250, 0.85] as const },
};

interface HalftoneFieldProps {
  theme: 'light' | 'dark';
  containerRef: React.RefObject<HTMLElement | null>;
}

/**
 * Interactive spring-physics dot matrix behind the landing hero.
 * Sleeps at 0% CPU once dots settle back to rest or when tab is hidden.
 */
export const HalftoneField: React.FC<HalftoneFieldProps> = ({ theme, containerRef }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();
  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let dots: Dot[] = [];
    let rafId: number | null = null;
    const pointer = { x: -9999, y: -9999, active: false };

    const drawFrame = (): boolean => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      ctx.clearRect(0, 0, w, h);

      const palette = DOT_PALETTE[themeRef.current];
      const [rr, rg, rb, ra] = palette.rest;
      const [ar, ag, ab, aa] = palette.active;
      const radius = 124;
      let anyMoving = false;

      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        let prox = 0;
        if (!reducedMotion && pointer.active) {
          const dx = d.ox - pointer.x;
          const dy = d.oy - pointer.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 0 && dist < radius) {
            prox = 1 - dist / radius;
            const force = prox * 13;
            d.vx += (dx / dist) * force * 0.14;
            d.vy += (dy / dist) * force * 0.14;
          }
        }

        d.vx += (d.ox - d.x) * 0.12;
        d.vy += (d.oy - d.y) * 0.12;
        d.vx *= 0.78;
        d.vy *= 0.78;
        d.x += d.vx;
        d.y += d.vy;

        const disp = Math.hypot(d.x - d.ox, d.y - d.oy);
        const vel = Math.hypot(d.vx, d.vy);
        if (disp > 0.05 || vel > 0.02) {
          anyMoving = true;
        } else {
          d.x = d.ox;
          d.y = d.oy;
          d.vx = 0;
          d.vy = 0;
        }

        const energy = Math.min(1, Math.max(prox, disp / 9));
        const r = 1.15 + energy * 1.15;
        const cr = Math.round(rr + (ar - rr) * energy);
        const cg = Math.round(rg + (ag - rg) * energy);
        const cb = Math.round(rb + (ab - rb) * energy);
        const ca = (ra + (aa - ra) * energy).toFixed(3);

        ctx.fillStyle = `rgba(${cr},${cg},${cb},${ca})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      return anyMoving;
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const wakeLoop = () => {
      if (reducedMotion || document.hidden || rafId !== null) return;
      const tick = () => {
        if (document.hidden) {
          rafId = null;
          return;
        }
        const moving = drawFrame();
        if (pointer.active || moving) {
          rafId = requestAnimationFrame(tick);
        } else {
          rafId = null;
        }
      };
      rafId = requestAnimationFrame(tick);
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      dots = [];
      const gap = 28;
      for (let y = 18; y < rect.height; y += gap) {
        for (let x = 18; x < rect.width; x += gap) {
          dots.push({ ox: x, oy: y, x, y, vx: 0, vy: 0 });
        }
      }
      drawFrame();
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;
      wakeLoop();
    };

    const onPointerLeave = () => {
      pointer.active = false;
    };

    const onVisibility = () => {
      if (document.hidden) stopLoop();
    };

    resize();
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stopLoop();
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [containerRef, reducedMotion, theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    />
  );
};
