import React, { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowDownToLine, ArrowRight, Box, Check, Clock3, DoorOpen, Eye, Info,
  Play, RotateCcw, SlidersHorizontal, Sparkles, Square, Usb,
} from 'lucide-react';
import { COLORS, DEFAULT_PATTERNS, EVENTS, LIGHTS, PACES, motionLabel, readPatterns, savePatterns } from './alerts.js';
import UsbSetup from './UsbSetup.jsx';
import './styles.css';

const icons = { door: DoorOpen, parcel: Box, timer: Clock3 };
const paceMs = { gentle: 910, regular: 590, quick: 420 };

function describeEdits(before, after) {
  const changes = [];
  if (before.count !== after.count) changes.push(after.count ? `${after.count} nod${after.count === 1 ? '' : 's'}` : 'Head still');
  if (before.pace !== after.pace) changes.push(`${PACES[after.pace]} motion`);
  if (before.light !== after.light) changes.push(LIGHTS[after.light]);
  if (before.color !== after.color) changes.push(`${COLORS[after.color].label} light`);
  if (before.brightness !== after.brightness) changes.push(`${after.brightness} brightness`);
  return changes.join(' · ');
}

function BuddyMark() {
  return <span className="brand-mark" aria-hidden="true"><i /><i /><b /></span>;
}

function PatternEditor({ event, pattern, onChange }) {
  const update = (key, value) => {
    const next = { ...pattern, [key]: value };
    if (key === 'count' && !next.count && next.light === 'off') next.light = 'steady';
    if (key === 'light' && next.light === 'off' && !next.count) next.count = 1;
    onChange(next);
  };
  return (
    <div className="editor" id={`edit-${event.id}`} aria-label={`Settings for ${event.name}`}>
      <label>Nods<select value={pattern.count} onChange={e => update('count', Number(e.target.value))}>
        <option value={0}>Head still</option>
        {[1, 2, 3, 4].map(count => <option key={count} value={count}>{count} {count === 1 ? 'nod' : 'nods'}</option>)}
      </select></label>
      <label>Motion speed<select value={pattern.pace} onChange={e => update('pace', e.target.value)}>
        {Object.entries(PACES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Light<select value={pattern.light} onChange={e => update('light', e.target.value)}>
        {Object.entries(LIGHTS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Color<select value={pattern.color} disabled={pattern.light === 'off'} onChange={e => update('color', e.target.value)}>
        {Object.entries(COLORS).map(([id, color]) => <option key={id} value={id}>{color.label}</option>)}
      </select></label>
      <label>Brightness<select value={pattern.brightness} disabled={pattern.light === 'off'} onChange={e => update('brightness', e.target.value)}>
        <option value="soft">Soft</option><option value="normal">Normal</option><option value="bright">Bright</option>
      </select></label>
      <p className="editor-note">Colors match Buddy’s wired LEDs.</p>
    </div>
  );
}

function BuddyPreview({ active, playing, run, duration, onStop }) {
  const { event, pattern } = active ?? {};
  const [artAvailable, setArtAvailable] = useState(true);
  const style = pattern ? {
    '--light': COLORS[pattern.color].hex,
    '--brightness': { soft: 0.38, normal: 0.7, bright: 1 }[pattern.brightness],
    '--nod-count': pattern.count,
    '--nod-speed': `${paceMs[pattern.pace]}ms`,
    '--tilt': { gentle: '10deg', regular: '15deg', quick: '20deg' }[pattern.pace],
    '--run-time': `${duration}ms`,
  } : {};
  return (
    <section className="panel preview-panel" aria-labelledby="preview-title">
      <div className="panel-heading">
        <div className="panel-icon lavender"><Eye size={19} /></div>
        <div><h2 id="preview-title">Buddy preview</h2><p>See each alert on your virtual Buddy.</p></div>
        {playing && <button type="button" className="quiet stop" onClick={onStop}><Square size={14} /> Stop</button>}
      </div>
      <div className="stage" style={style}>
        <div className="stage-decoration" aria-hidden="true">
          <div className="stage-swirl" />
          <Sparkles className="stage-spark spark-a" size={28} />
          <Sparkles className="stage-spark spark-b" size={23} />
          <span className="confetti confetti-mint" /><span className="confetti confetti-lilac" />
        </div>
        <div key={run} className={`toy ${playing ? 'playing' : ''} ${pattern?.count ? 'has-nods' : ''}`} aria-hidden="true">
          <div className="toy-shadow" />
          <div className="toy-base"><div className="toy-base-top" /><div className="toy-heart-frame">
            <span className={`toy-heart ${playing ? pattern.light : ''}`}>♥</span>
          </div></div>
          <div className="toy-spring"><i /><i /><i /><i /></div>
          <div className="toy-head">
            {artAvailable ? <img src={`${import.meta.env.BASE_URL}buddy-notebook.png`} alt="" onError={() => setArtAvailable(false)} /> :
              <div className="toy-fallback"><i /><i /><div className="fallback-eye" /><div className="fallback-muzzle"><b /></div></div>}
          </div>
        </div>
        <div className={`stage-status ${playing ? 'status-live' : ''}`} role="status">
          <span className="status-dot" />
          {playing ? `Playing · ${event.name}` : event ? `Preview ready · ${event.name}` : 'Ready to preview'}
        </div>
        {playing && <div key={`meter-${run}`} className="stage-progress" />}
      </div>
      <div className="preview-foot"><Info size={15} /> {pattern ? `${motionLabel(pattern)} · ${LIGHTS[pattern.light]}` : 'Choose a pattern below to see Buddy in action.'}</div>
    </section>
  );
}

function App() {
  const [patterns, setPatterns] = useState(readPatterns);
  const [prompt, setPrompt] = useState('');
  const [result, setResult] = useState(null);
  const [generation, setGeneration] = useState('');
  const [expanded, setExpanded] = useState(null);
  const [active, setActive] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [run, setRun] = useState(0);
  const [duration, setDuration] = useState(0);
  const stopTimer = useRef(null);
  const hardware = useRef(null);
  const preview = useRef(null);
  const model = useRef(null);
  const patternRevision = useRef(0);

  useEffect(() => {
    savePatterns(patterns);
  }, [patterns]);
  useEffect(() => () => clearTimeout(stopTimer.current), []);
  useEffect(() => () => model.current?.abort(), []);

  function updatePatterns(next) {
    patternRevision.current += 1;
    setPatterns(next);
  }

  function stop() {
    clearTimeout(stopTimer.current);
    setPlaying(false);
  }

  async function generate(event) {
    event.preventDefault();
    if (!prompt.trim() || generation) return;
    setResult(null);
    setGeneration('Designing alert patterns with Qwen…');
    const revision = patternRevision.current;
    const request = new AbortController();
    model.current = request;
    try {
      const response = await fetch('./api/design', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: request.signal,
        body: JSON.stringify({ preference: prompt.trim(), current: patterns }),
      });
      if (!response.headers.get('content-type')?.includes('application/json')) {
        throw new Error('Open the localhost copy of Alert Studio to use the local model.');
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (request.signal.aborted) return;
      if (revision !== patternRevision.current) {
        setResult({ message: 'Patterns changed while the model was working. Generate again to use your latest settings.' });
      } else {
        const { patterns: proposed, changedEvents } = data;
        if (changedEvents.length) {
          setResult({ proposed, changedEvents, revision });
        } else {
          setResult({ message: 'The model suggested no changes. Try a more specific request if you want a different pattern.' });
        }
      }
    } catch (error) {
      if (!request.signal.aborted) setResult({ error: true, message: error.message });
    } finally {
      if (model.current === request) {
        model.current = null;
        setGeneration('');
      }
    }
  }

  function cancelGeneration() {
    model.current?.abort();
    model.current = null;
    setGeneration('');
  }

  function applySuggestions() {
    if (result.revision !== patternRevision.current) {
      setResult({ message: 'Patterns changed since this suggestion. Generate again to use the latest settings.' });
      return;
    }
    updatePatterns(result.proposed);
    setResult({ changed: true, message: 'Suggestions applied. Preview your updated patterns below.' });
  }

  function play(event) {
    const pattern = patterns[event.id];
    const time = Math.max(pattern.count * paceMs[pattern.pace] + 360, pattern.light === 'slow' ? 3150 : 2200);
    clearTimeout(stopTimer.current);
    setActive({ event, pattern });
    setRun(n => n + 1);
    setDuration(time);
    setPlaying(true);
    stopTimer.current = setTimeout(() => setPlaying(false), time);
    if (window.matchMedia('(max-width: 780px)').matches) {
      preview.current.scrollIntoView({
        block: 'nearest',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    }
  }

  function exportPatterns() {
    const file = new Blob([JSON.stringify({ version: 1, patterns }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'bobble-buddy-alerts.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <a href="#main" className="brand"><BuddyMark /><span>Bobble<span className="brand-em"> Buddy</span></span></a>
          <button type="button" className="quiet hardware-button" onClick={() => hardware.current.showModal()}><Usb size={16} /> USB setup</button>
        </div>
      </header>
      <main id="main">
        <header className="intro">
          <span className="intro-decoration ribbon-left" aria-hidden="true" />
          <Sparkles className="intro-decoration intro-spark" aria-hidden="true" size={42} />
          <span className="intro-decoration ribbon-right" aria-hidden="true" />
          <h1>Bobble Buddy</h1>
          <p className="intro-label">Alert Studio</p>
          <p className="intro-description">Design light and motion alerts, then try them on your virtual Buddy.</p>
        </header>
        <div className="workspace">
          <section className="panel designer-panel" aria-labelledby="designer-title">
            <div className="panel-heading">
              <div className="panel-icon gold"><Sparkles size={21} /></div>
              <div><h2 id="designer-title">AI alert designer</h2><p>Describe the alerts you’d like.</p></div>
            </div>
            <form onSubmit={generate}>
              <label htmlFor="preference">Your preferences</label>
              <div className="input-wrap">
                <textarea id="preference" placeholder="Describe how you’d like Buddy’s alerts to behave." value={prompt} maxLength={360} disabled={Boolean(generation)} onChange={e => { setPrompt(e.target.value); setResult(null); }} />
                <span className="length" aria-hidden="true">{prompt.length}/360</span>
              </div>
              <button type="submit" className="primary" disabled={!prompt.trim() || Boolean(generation)}><Sparkles size={17} /> Generate patterns <ArrowRight className="button-arrow" size={17} /></button>
            </form>
            <p className="model-note">Powered by the free Qwen model on your computer. Your text stays on this device.</p>
            <details className="color-guide">
              <summary>Available light colors</summary>
              <ul>{Object.entries(COLORS).map(([id, color]) => <li key={id}>
                <span className="light-swatch" style={{ background: color.hex }} />{color.label}
              </li>)}</ul>
            </details>
            {generation && <div className="result model-progress" role="status"><Info size={17} /><span>{generation}</span>
              <button type="button" className="quiet" onClick={cancelGeneration}>Cancel</button>
            </div>}
            {result?.proposed && <div className="suggestion" aria-live="polite">
              <h3>Suggested changes</h3>
              <ul>{result.changedEvents.map(event => {
                const pattern = result.proposed[event.id];
                return <li key={event.id}><strong>{event.name}</strong>
                  <span>{describeEdits(patterns[event.id], pattern)}</span>
                </li>;
              })}</ul>
              <button className="quiet usb-button" type="button" onClick={applySuggestions}><Check size={15} /> Apply suggestions</button>
            </div>}
            {result && !result.proposed && <div className={`result ${result.changed ? 'result-success' : result.error ? 'result-error' : ''}`} role="status">
              {result.changed ? <Check size={17} /> : <Info size={17} />}<span>{result.message}</span>
            </div>}
          </section>
          <div ref={preview} className="preview-wrap">
            <BuddyPreview active={active} playing={playing} run={run} duration={duration} onStop={stop} />
          </div>
        </div>
        <section className="patterns" aria-labelledby="patterns-title">
          <div className="patterns-heading">
            <div><h2 id="patterns-title">Your alert patterns</h2><p>Preview a pattern or fine-tune it by hand.</p></div>
            <div className="pattern-actions">
              <button type="button" className="quiet reset" onClick={() => { stop(); updatePatterns(DEFAULT_PATTERNS); setActive(null); setResult(null); }}><RotateCcw size={15} /> Reset</button>
              <button type="button" className="quiet export" onClick={exportPatterns}><ArrowDownToLine size={16} /> Export settings</button>
              <button type="button" className="quiet usb-button" onClick={() => hardware.current.showModal()}><Usb size={16} /> Send over USB</button>
            </div>
          </div>
          <div className="pattern-list">
            {EVENTS.map(event => {
              const pattern = patterns[event.id];
              const Icon = icons[event.id];
              const isOpen = expanded === event.id;
              const isPlaying = playing && active?.event.id === event.id;
              return (
                <article className={`pattern-card ${isPlaying ? 'active-pattern' : ''}`} key={event.id}>
                  <div className="pattern-top">
                    <div className={`panel-icon ${event.tone}`}><Icon size={19} /></div>
                    <button className="icon-button" type="button" aria-label={`Edit ${event.name}`} aria-expanded={isOpen} aria-controls={`edit-${event.id}`} onClick={() => setExpanded(isOpen ? null : event.id)}><SlidersHorizontal size={17} /></button>
                  </div>
                  <h3>{event.name}</h3><p>{event.description}</p>
                  <div className="pattern-details">
                    <span>{motionLabel(pattern)}</span><span className="separator" />
                    {pattern.light !== 'off' && <span className="light-swatch" style={{ background: COLORS[pattern.color].hex }} />}
                    <span>{LIGHTS[pattern.light]}</span>
                  </div>
                  <button className="play-button" type="button" onClick={() => isPlaying ? stop() : play(event)} aria-label={`${isPlaying ? 'Stop' : 'Preview'} ${event.name}`}>
                    {isPlaying ? <Square size={14} /> : <Play size={15} />} {isPlaying ? 'Stop preview' : 'Preview alert'}
                  </button>
                  {isOpen && <PatternEditor event={event} pattern={pattern} onChange={next => updatePatterns(prev => ({ ...prev, [event.id]: next }))} />}
                </article>
              );
            })}
          </div>
        </section>
        <footer><span>Bobble Buddy</span><span>AI runs locally · USB is optional</span></footer>
      </main>
      <UsbSetup dialogRef={hardware} patterns={patterns} />
    </>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
