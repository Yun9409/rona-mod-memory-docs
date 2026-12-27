import React, { useEffect, useRef } from 'react';
import type { RonaLtmMemoryNodeRecord } from './rona-sdk';

interface ConstellationCanvasProps {
  memories: RonaLtmMemoryNodeRecord[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  autoOrbit: boolean;
}

interface NodePos {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  color: string;
  label: string;
  pinned: boolean;
}

const CATEGORY_COLORS: Record<string, string> = {
  event: '#38BDF8',
  emotion: '#F472B6',
  relationship: '#A78BFA',
  fact: '#34D399',
};

export const ConstellationCanvas: React.FC<ConstellationCanvasProps> = ({
  memories,
  selectedId,
  onSelect,
  autoOrbit,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotRef = useRef({ yaw: 0.4, pitch: 0.25 });
  const dragRef = useRef<{ active: boolean; x: number; y: number; moved: boolean }>({
    active: false,
    x: 0,
    y: 0,
    moved: false,
  });
  const projectedRef = useRef<Array<{ id: string; sx: number; sy: number; r: number }>>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const nodes: NodePos[] = memories.map((m, idx) => {
      const goldenAngle = 2.399963229728653;
      const t = (idx + 0.5) / Math.max(1, memories.length);
      const phi = Math.acos(1 - 2 * t);
      const theta = goldenAngle * idx;
      const dist = 110 + ((idx * 37) % 55);
      return {
        id: m.id,
        x: dist * Math.sin(phi) * Math.cos(theta),
        y: dist * Math.cos(phi) * 0.78,
        z: dist * Math.sin(phi) * Math.sin(theta),
        radius: 4.5 + (m.importance || 3) * 1.4,
        color: CATEGORY_COLORS[m.category || 'event'] || '#8B5CF6',
        label: m.title || '기억',
        pinned: Boolean(m.pinned),
      };
    });

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const edges: Array<[NodePos, NodePos]> = [];
    for (let i = 0; i < memories.length; i += 1) {
      for (let j = i + 1; j < memories.length; j += 1) {
        const a = memories[i];
        const b = memories[j];
        const sharedSession = a.sessionId && a.sessionId === b.sessionId;
        const sharedKw = a.keywords?.some((k) => b.keywords?.includes(k));
        if (sharedSession || sharedKw) {
          const na = nodeMap.get(a.id);
          const nb = nodeMap.get(b.id);
          if (na && nb) edges.push([na, nb]);
          if (edges.length >= 160) break;
        }
      }
      if (edges.length >= 160) break;
    }

    let rafId = 0;
    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(200, Math.floor(rect.height));
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const isDark = document.documentElement.classList.contains('dark');
      ctx.clearRect(0, 0, w, h);

      if (autoOrbit && !dragRef.current.active) {
        rotRef.current.yaw += 0.0032;
      }

      const cosY = Math.cos(rotRef.current.yaw);
      const sinY = Math.sin(rotRef.current.yaw);
      const cosP = Math.cos(rotRef.current.pitch);
      const sinP = Math.sin(rotRef.current.pitch);
      const cx = w / 2;
      const cy = h / 2;
      const fov = Math.min(w, h) * 1.15;

      const project = (n: NodePos) => {
        const x1 = n.x * cosY - n.z * sinY;
        const z1 = n.x * sinY + n.z * cosY;
        const y2 = n.y * cosP - z1 * sinP;
        const z2 = n.y * sinP + z1 * cosP;
        const depth = Math.max(80, z2 + 340);
        const scale = fov / depth;
        return {
          sx: cx + x1 * scale,
          sy: cy + y2 * scale,
          scale,
          depth,
        };
      };

      const projMap = new Map<string, ReturnType<typeof project>>();
      for (const n of nodes) projMap.set(n.id, project(n));

      // Draw edges
      ctx.lineWidth = 1;
      for (const [a, b] of edges) {
        const pa = projMap.get(a.id);
        const pb = projMap.get(b.id);
        if (!pa || !pb) continue;
        const highlight = a.id === selectedId || b.id === selectedId;
        ctx.strokeStyle = highlight
          ? 'rgba(139, 92, 246, 0.72)'
          : isDark
            ? 'rgba(148, 163, 184, 0.22)'
            : 'rgba(100, 116, 139, 0.25)';
        ctx.beginPath();
        ctx.moveTo(pa.sx, pa.sy);
        ctx.lineTo(pb.sx, pb.sy);
        ctx.stroke();
      }

      // Draw nodes back-to-front
      const sorted = [...nodes].sort((a, b) => (projMap.get(b.id)?.depth || 0) - (projMap.get(a.id)?.depth || 0));
      const hitList: Array<{ id: string; sx: number; sy: number; r: number }> = [];

      for (const n of sorted) {
        const p = projMap.get(n.id);
        if (!p) continue;
        const r = Math.max(3, n.radius * Math.min(1.4, p.scale * 0.95));
        const isSel = n.id === selectedId;

        if (isSel || n.pinned) {
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r + 5, 0, Math.PI * 2);
          ctx.fillStyle = isSel ? 'rgba(139, 92, 246, 0.28)' : 'rgba(250, 204, 21, 0.22)';
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = n.color;
        ctx.fill();

        if (isSel) {
          ctx.lineWidth = 2;
          ctx.strokeStyle = isDark ? '#FFFFFF' : '#1E293B';
          ctx.stroke();
        }

        if (isSel || n.pinned || memories.length <= 16) {
          ctx.font = '600 11px sans-serif';
          ctx.fillStyle = isDark ? 'rgba(241, 245, 249, 0.92)' : 'rgba(30, 41, 59, 0.92)';
          ctx.textAlign = 'center';
          const shortLabel = n.label.length > 14 ? `${n.label.slice(0, 14)}…` : n.label;
          ctx.fillText(shortLabel, p.sx, p.sy - r - 6);
        }

        hitList.push({ id: n.id, sx: p.sx, sy: p.sy, r: Math.max(14, r + 6) });
      }
      projectedRef.current = hitList;
      if (!document.hidden && canvas.offsetParent !== null) {
        rafId = window.requestAnimationFrame(render);
      } else {
        rafId = 0;
      }
    };

    const ensureRunning = () => {
      if (!rafId && !document.hidden && canvas.offsetParent !== null) {
        rafId = window.requestAnimationFrame(render);
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        ensureRunning();
      }
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(ensureRunning) : null;
    ro?.observe(canvas);
    document.addEventListener('visibilitychange', onVisibility);
    ensureRunning();
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      ro?.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [memories, selectedId, autoOrbit]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = { active: true, x: e.clientX, y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
    dragRef.current.x = e.clientX;
    dragRef.current.y = e.clientY;
    rotRef.current.yaw += dx * 0.008;
    rotRef.current.pitch = Math.max(-1.2, Math.min(1.2, rotRef.current.pitch + dy * 0.008));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (!wasMoved && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      for (let i = projectedRef.current.length - 1; i >= 0; i -= 1) {
        const hit = projectedRef.current[i];
        const dist = Math.hypot(px - hit.sx, py - hit.sy);
        if (dist <= hit.r) {
          onSelect(hit.id);
          break;
        }
      }
    }
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="w-full h-[250px] sm:h-[310px] rounded-2xl cursor-grab active:cursor-grabbing touch-none bg-slate-950/[0.04] dark:bg-black/30 border border-[var(--kora-border)]"
    />
  );
};
