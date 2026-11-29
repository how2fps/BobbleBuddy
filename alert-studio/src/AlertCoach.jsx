import React, { useEffect, useRef, useState } from 'react';
import { Check, MapPin, Play, Sparkles, Square } from 'lucide-react';
import { COLORS, EVENTS, LIGHTS, motionLabel, previewDuration } from './alerts.js';
import BuddyStage from './BuddyStage.jsx';
import { FEEDBACK_LIMIT, NEEDS_LIMIT, TASKS_LIMIT } from './coach.js';

function useLocalTask(endpoint) {
  const request = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => request.current?.abort(), []);

  function cancel() {
    request.current?.abort();
    request.current = null;
    setBusy(false);
  }

  async function submit(body) {
    if (request.current) return null;
    const active = new AbortController();
    request.current = active;
    setError('');
    setBusy(true);
    try {
      const response = await fetch(`./api/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: active.signal,
      });
      if (!response.headers.get('content-type')?.includes('application/json')) {
        throw new Error('Open the localhost copy of Alert Studio to use the local model.');
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      return active.signal.aborted ? null : data;
    } catch (failure) {
      if (!active.signal.aborted) setError(failure.message);
      return null;
    } finally {
      if (request.current === active) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return { busy, error, submit, cancel };
}

function TaskStatus({ task, message }) {
  if (task.error) return <p className="result result-error" role="alert">{task.error}</p>;
  if (!task.busy) return null;
  return <div className="result model-progress" role="status">
    <span>{message}</span><button type="button" className="quiet" onClick={task.cancel}>Cancel</button>
  </div>;
}

function CompareAlerts({ patterns, titleRef }) {
  const [playing, setPlaying] = useState(null);
  const [run, setRun] = useState(0);
  const stopTimer = useRef(null);
  const duration = Math.max(...EVENTS.map(({ id }) => previewDuration(patterns[id])));

  useEffect(() => () => clearTimeout(stopTimer.current), []);

  function play(next) {
    clearTimeout(stopTimer.current);
    if (playing === next) {
      setPlaying(null);
      return;
    }
    setRun(value => value + 1);
    setPlaying(next);
    const time = next === 'all' ? duration : previewDuration(patterns[next]);
    stopTimer.current = setTimeout(() => setPlaying(null), time);
  }

  return <section className="coach-compare" aria-labelledby="compare-title">
    <div className="coach-bar">
      <h3 id="compare-title" tabIndex={-1} ref={titleRef}>Compare the three alerts</h3>
      <button type="button" className="quiet export" onClick={() => play('all')}>
        {playing === 'all' ? <><Square size={15} /> Stop all</> : <><Play size={15} /> Preview all three</>}
      </button>
    </div>
    <div className="pattern-list coach-previews">
      {EVENTS.map(({ id, name }) => {
        const pattern = patterns[id];
        const active = playing === 'all' || playing === id;
        return <article className="coach-preview" key={id}>
          <h4>{name}</h4>
          <BuddyStage compact pattern={pattern} playing={active} run={run} duration={playing === 'all' ? duration : previewDuration(pattern)} />
          <p className="coach-cue">{motionLabel(pattern)} · {LIGHTS[pattern.light]}
            {pattern.light !== 'off' && ` · ${COLORS[pattern.color].label} · ${pattern.brightness}`}
          </p>
          <button type="button" className="play-button" aria-label={`${playing === id ? 'Stop comparing' : 'Compare'} ${name}`} onClick={() => play(id)}>
            {playing === id ? <><Square size={14} /> Stop</> : <><Play size={14} /> Play cue</>}
          </button>
        </article>;
      })}
    </div>
    <p className="sr-only" role="status">{playing === 'all' ? 'Playing all three cues' : playing ? `Playing ${EVENTS.find(({ id }) => id === playing).name}` : ''}</p>
  </section>;
}

const exampleNeeds = 'I miss quick flashes and have trouble telling colours apart. Make visitors easy to notice, keep parcel deliveries subtle, and make the timer feel different from both.';

export default function AlertCoach({ patterns, onApply }) {
  const [needs, setNeeds] = useState('');
  const [draft, setDraft] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [targets, setTargets] = useState([]);
  const [version, setVersion] = useState(0);
  const title = useRef(null);
  const task = useLocalTask('coach');
  const stale = draft && draft.base !== patterns;
  const applied = draft && draft.patterns === patterns;

  useEffect(() => {
    if (version) title.current?.focus();
  }, [version]);

  function changeNeeds(value) {
    setNeeds(value);
    setDraft(null);
    setFeedback('');
    setTargets([]);
  }

  async function design(event, revision) {
    event.preventDefault();
    if (!needs.trim() || task.busy || (revision && (stale || !targets.length || !feedback.trim()))) return;
    const result = await task.submit({
      needs: needs.trim(),
      current: revision ? draft.patterns : patterns,
      ...(revision && { revision: { feedback: feedback.trim(), targets } }),
    });
    if (!result) return;
    setDraft({ ...result, base: patterns, revised: revision });
    setFeedback('');
    setTargets([]);
    setVersion(value => value + 1);
  }

  function apply() {
    if (!draft || stale || applied || task.busy) return;
    onApply(draft.patterns);
    setDraft({ ...draft, base: draft.patterns });
  }

  return <section className="panel coach-panel" aria-labelledby="coach-title">
    <div className="panel-heading">
      <div className="panel-icon gold"><Sparkles size={21} /></div>
      <div><h2 id="coach-title">Design alerts around what you notice</h2><p>Get three distinct cues, try them together, then tell Buddy what to change.</p></div>
    </div>
    <form onSubmit={event => design(event, false)}>
      <div className="coach-bar coach-input-label">
        <label htmlFor="alert-needs">What’s hard for you to notice?</label>
        <button type="button" className="quiet" disabled={task.busy} onClick={() => changeNeeds(exampleNeeds)}>Use an example</button>
      </div>
      <textarea id="alert-needs" value={needs} maxLength={NEEDS_LIMIT} disabled={task.busy}
        onChange={event => changeNeeds(event.target.value)} placeholder="I miss quick flashes and can’t easily tell blue from green." />
      <button type="submit" className="primary coach-submit" disabled={task.busy || !needs.trim()}><Sparkles size={17} /> Design all three alerts</button>
    </form>
    <TaskStatus task={task} message="Working on your alert set with local AI…" />
    {draft && <>
      <p className="coach-explanation"><strong>{draft.revised ? 'What changed' : 'Why these cues'}</strong> {draft.explanation}</p>
      <CompareAlerts key={version} patterns={draft.patterns} titleRef={title} />
      {stale && <p className="result" role="status">Your saved patterns changed. Design a fresh set to continue.</p>}
      <form className="coach-refine" onSubmit={event => design(event, true)}>
        <fieldset disabled={task.busy || stale}>
          <legend>Which cues should change?</legend>
          <div className="coach-options">
            {EVENTS.map(({ id, name }) => <label key={id} className="coach-check">
              <input type="checkbox" checked={targets.includes(id)} onChange={event => {
                setTargets(event.target.checked ? [...targets, id] : targets.filter(target => target !== id));
              }} /> {name}
            </label>)}
          </div>
          <label htmlFor="alert-feedback">What feels too similar or hard to notice?</label>
          <textarea id="alert-feedback" value={feedback} maxLength={FEEDBACK_LIMIT}
            onChange={event => setFeedback(event.target.value)} placeholder="The timer feels too much like the visitor cue. Give the timer a longer burst of nods." />
          <button type="submit" className="quiet export" disabled={!targets.length || !feedback.trim()}><Sparkles size={15} /> Revise selected cues</button>
        </fieldset>
      </form>
      <div className="coach-apply">
        <button type="button" className="quiet usb-button" onClick={apply} disabled={task.busy || stale || applied}><Check size={16} /> {applied ? 'Alert set applied' : 'Apply this alert set'}</button>
        <p role="status">{applied ? 'Saved in Alert Studio. Use Send over USB to update Buddy.' : 'Preview and revise before applying to your Studio settings.'}</p>
      </div>
    </>}
  </section>;
}

export function PlacementAdvisor() {
  const [tasks, setTasks] = useState('');
  const [advice, setAdvice] = useState(null);
  const request = useLocalTask('placement');

  async function suggest(event) {
    event.preventDefault();
    if (!tasks.trim() || request.busy) return;
    const result = await request.submit({ tasks: tasks.trim() });
    if (result) setAdvice(result);
  }

  return <section className="panel placement-panel" aria-labelledby="placement-title">
    <div className="panel-heading">
      <div className="panel-icon mint"><MapPin size={21} /></div>
      <div><h2 id="placement-title">Where should the sound node go?</h2><p>Use your to-do list to pick one appliance cue worth tracking.</p></div>
    </div>
    <form onSubmit={suggest}>
      <label htmlFor="placement-tasks">What are you doing today?</label>
      <textarea id="placement-tasks" value={tasks} maxLength={TASKS_LIMIT} disabled={request.busy}
        onChange={event => { setTasks(event.target.value); setAdvice(null); }} placeholder="Bake bread while working at my desk, fold laundry, and water the plants." />
      <button type="submit" className="primary coach-submit" disabled={!tasks.trim() || request.busy}><MapPin size={17} /> Suggest a placement</button>
    </form>
    <TaskStatus task={request} message="Looking for a task with an audible cue…" />
    {advice && <div className="coach-explanation placement-advice" role="status">
      {advice.task ? <>
        <h3>{advice.task}</h3>
        <p><strong>Try this spot</strong> {advice.placement}</p>
        <p><strong>Sound to test</strong> {advice.cue}</p>
        <p className="model-note">Keep the node on a dry, stable surface away from heat and water. Power it on in a quiet moment to calibrate, then check that the sound triggers the alert from that spot.</p>
      </> : <p>{advice.message}</p>}
    </div>}
    <p className="model-note">The node reacts to loud sound spikes. Nearby noises can also trigger it.</p>
  </section>;
}
