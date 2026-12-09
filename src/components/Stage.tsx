import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { StreakEngine, type EngineStats } from '../engine/StreakEngine';
import type { Params } from '../params';

interface Props {
  params: Params;
  paused: boolean;
  engineRef: MutableRefObject<StreakEngine | null>;
  onMove: (x: number, y: number) => void;
  children?: React.ReactNode;
}

export function Stage({ params, paused, engineRef, onMove, children }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const paramsRef = useRef(params);
  const [stats, setStats] = useState<EngineStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dragging = useRef(false);
  paramsRef.current = params;

  useEffect(() => {
    if (!canvas.current) return;
    let engine: StreakEngine;
    try {
      engine = new StreakEngine(canvas.current, paramsRef.current);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    engine.onStats = setStats;
    engine.start();
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [engineRef]);

  useEffect(() => { engineRef.current?.setParams(params); }, [params, engineRef]);
  useEffect(() => { engineRef.current?.setPaused(paused); }, [paused, engineRef]);

  const point = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    onMove(
      Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    );
  };

  return (
    <div className={'stage' + (params.bg === 'transparent' ? ' clear' : '')}>
      <canvas
        ref={canvas}
        aria-label="Animated color streaks preview"
        onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); point(e); }}
        onPointerMove={(e) => { if (dragging.current) point(e); }}
        onPointerUp={() => { dragging.current = false; }}
        onPointerCancel={() => { dragging.current = false; }}
      />
      {error && <div className="error"><strong>The engine could not start.</strong><br />{error}</div>}
      {stats && (
        <div className="stats">
          {stats.fps} fps · {stats.width}×{stats.height} · {stats.hdr ? 'HDR float' : '8-bit'}
        </div>
      )}
      <div className="hint">Drag to move the streak centre</div>
      {children}
    </div>
  );
}
