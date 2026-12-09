import { useCallback, useEffect, useRef, useState } from 'react';
import { Controls } from './components/Controls';
import { Stage } from './components/Stage';
import { adjustedHsl } from './engine/color';
import type { StreakEngine } from './engine/StreakEngine';
import { useHistory } from './hooks/useHistory';
import { BASE, PRESETS, randomParams, sanitize, type Params } from './params';

const STORE = 'color-streaks-react';
const SIZES: [string, number, number][] = [
  ['View size', 0, 0], ['1920 × 1080', 1920, 1080], ['3840 × 2160 (4K)', 3840, 2160],
  ['1080 × 1920 (story)', 1080, 1920], ['2048 × 2048', 2048, 2048],
];

function loadSaved(): { params: Params; preset: number } {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? 'null');
    if (s?.params) return { params: sanitize(s.params), preset: typeof s.preset === 'number' ? s.preset : -1 };
  } catch { /* storage unavailable */ }
  return { params: sanitize({ ...BASE, ...PRESETS[0][1] }), preset: 0 };
}

interface Output { kind: 'image' | 'video'; url: string; name: string; note: string }

export default function App() {
  const saved = useRef(loadSaved());
  const { state: params, setState: setParams, undo, redo, canUndo, canRedo } = useHistory(() => saved.current.params);
  const [preset, setPreset] = useState(saved.current.preset);
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [msg, setMsg] = useState('');
  const [size, setSize] = useState(0);
  const [output, setOutput] = useState<Output | null>(null);
  const [recording, setRecording] = useState(0);
  const [importText, setImportText] = useState('');
  const engineRef = useRef<StreakEngine | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const outDlg = useRef<HTMLDialogElement>(null);
  const importDlg = useRef<HTMLDialogElement>(null);

  const say = useCallback((s: string) => setMsg(s), []);
  useEffect(() => {
    if (!msg) return;
    const id = window.setTimeout(() => setMsg(''), 3500);
    return () => window.clearTimeout(id);
  }, [msg]);

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ params, preset })); } catch { /* ignore */ }
  }, [params, preset]);

  const accent = adjustedHsl(params, 0);
  useEffect(() => {
    document.documentElement.style.setProperty('--acc', `hsl(${accent[0]} ${Math.max(50, accent[1])}% ${Math.min(72, Math.max(55, accent[2]))}%)`);
  }, [accent[0], accent[1], accent[2]]);

  const change = useCallback((key: keyof Params, value: number | string) => {
    setParams((p) => ({ ...p, [key]: value }));
    setPreset(-1);
  }, [setParams]);

  const applyPreset = (i: number) => {
    setParams(sanitize({ ...BASE, ...PRESETS[i][1], x: params.x, y: params.y }));
    setPreset(i);
    say(PRESETS[i][0] + ' loaded.');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('textarea, dialog')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if (e.key === ' ' && !(t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLButtonElement)) {
        e.preventDefault(); setPaused((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  const show = (o: Output) => {
    setOutput((prev) => { if (prev) URL.revokeObjectURL(prev.url); return o; });
    requestAnimationFrame(() => outDlg.current?.showModal());
  };

  const snapshot = async () => {
    const eng = engineRef.current;
    if (!eng) return;
    const [, w, h] = SIZES[size];
    try {
      const blob = await eng.snapshot(w || undefined, h || undefined);
      const transparent = params.bg === 'transparent';
      show({
        kind: 'image', url: URL.createObjectURL(blob), name: `streaks-${params.seed}.png`,
        note: (transparent ? 'Transparent PNG; the checkerboard is only a preview. ' : '') + `${w || eng.canvas.width} × ${h || eng.canvas.height}px.`,
      });
    } catch (e) {
      say('Snapshot failed: ' + (e instanceof Error ? e.message : String(e)));
    }
  };

  const toggleRecord = () => {
    const eng = engineRef.current;
    if (recorder.current) { recorder.current.stop(); return; }
    if (!eng || typeof MediaRecorder === 'undefined' || !eng.canvas.captureStream) { say('Recording is not supported in this browser.'); return; }
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) { say('No supported video format for recording.'); return; }
    try {
      const rec = new MediaRecorder(eng.canvas.captureStream(60), { mimeType: type, videoBitsPerSecond: 16_000_000 });
      const chunks: Blob[] = [];
      const started = performance.now();
      const tick = window.setInterval(() => setRecording(Math.max(1, Math.round((performance.now() - started) / 1000))), 250);
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        window.clearInterval(tick);
        recorder.current = null;
        setRecording(0);
        const blob = new Blob(chunks, { type });
        show({ kind: 'video', url: URL.createObjectURL(blob), name: `streaks-${params.seed}.${type.includes('mp4') ? 'mp4' : 'webm'}`, note: `${(blob.size / 1e6).toFixed(1)} MB ${type.split(';')[0]}.` });
      };
      rec.start(250);
      recorder.current = rec;
      setRecording(1);
      if (paused) setPaused(false);
    } catch (e) {
      say('Recording failed: ' + (e instanceof Error ? e.message : String(e)));
    }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(params, null, 1)); say('Settings copied as JSON.'); }
    catch { say('Copy was blocked by the browser.'); }
  };

  const doImport = () => {
    try {
      setParams(sanitize(JSON.parse(importText)));
      setPreset(-1);
      importDlg.current?.close();
      say('Settings imported.');
    } catch { say('That text is not valid settings JSON.'); }
  };

  return (
    <>
      <header>
        <h1>Color Streaks Generator</h1>
        <div className="presets" role="group" aria-label="Streak presets">
          {PRESETS.map(([name], i) => (
            <button key={name} type="button" aria-pressed={preset === i} onClick={() => applyPreset(i)}>{name}</button>
          ))}
        </div>
      </header>
      <div className="main">
        <Stage params={params} paused={paused} engineRef={engineRef} onMove={(x, y) => setParams((p) => ({ ...p, x, y }))}>
          <div className="bar">
            <button type="button" onClick={() => setPaused((v) => !v)}>{paused ? 'Play' : 'Pause'}</button>
            <button type="button" onClick={toggleRecord} className={recording ? 'rec' : ''}>
              {recording ? `Stop ${recording}s` : 'Record'}
            </button>
            <button type="button" onClick={snapshot}>Snapshot</button>
          </div>
        </Stage>
        <aside>
          <div className="acts">
            <button type="button" onClick={() => { setParams((p) => randomParams(p)); setPreset(-1); say('Randomized.'); }}>Randomize</button>
            <button type="button" onClick={() => { const seed = 1 + Math.floor(Math.random() * 999); change('seed', seed); say('New layout, seed ' + seed + '.'); }}>New seed</button>
            <button type="button" onClick={undo} disabled={!canUndo}>Undo</button>
            <button type="button" onClick={redo} disabled={!canRedo}>Redo</button>
            <button type="button" onClick={() => applyPreset(Math.max(0, preset))}>Reset preset</button>
            <button type="button" onClick={copy}>Copy settings</button>
            <button type="button" onClick={() => { setImportText(''); importDlg.current?.showModal(); }}>Paste settings</button>
            <select aria-label="Snapshot size" value={size} onChange={(e) => setSize(+e.target.value)}>
              {SIZES.map(([label], i) => <option key={label} value={i}>{label}</option>)}
            </select>
          </div>
          <p className="note" aria-live="polite">{msg || 'Space pauses, Ctrl+Z undoes. Settings are kept in this browser.'}</p>
          <Controls params={params} onChange={change} />
        </aside>
      </div>

      <dialog ref={outDlg} onClose={() => { if (output) { URL.revokeObjectURL(output.url); setOutput(null); } }}>
        <strong>{output?.kind === 'video' ? 'Recording' : 'Snapshot'}</strong>
        <p className="note">{output?.note} If the download button is blocked, right-click the preview to save it.</p>
        {output?.kind === 'image' && <img className="out" src={output.url} alt="Streaks snapshot" />}
        {output?.kind === 'video' && <video className="out" src={output.url} controls autoPlay loop muted />}
        <div className="dlg-acts">
          {output && <a className="btn" href={output.url} download={output.name}>Download</a>}
          <button type="button" onClick={() => outDlg.current?.close()}>Close</button>
        </div>
      </dialog>

      <dialog ref={importDlg}>
        <label htmlFor="imp"><strong>Paste settings JSON</strong></label>
        <textarea id="imp" rows={10} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder='{"mode":"flow","count":400,…}' />
        <div className="dlg-acts">
          <button type="button" onClick={doImport}>Apply</button>
          <button type="button" onClick={() => importDlg.current?.close()}>Cancel</button>
        </div>
      </dialog>
    </>
  );
}
