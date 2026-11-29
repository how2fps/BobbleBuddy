import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { COLORS, paceMs } from './alerts.js';

export default function BuddyStage({ pattern, playing, run, duration, status, compact = false }) {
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
    <div className={`stage${compact ? ' stage-compact' : ''}`} style={style}>
      {!compact && <div className="stage-decoration" aria-hidden="true">
        <div className="stage-swirl" />
        <Sparkles className="stage-spark spark-a" size={28} />
        <Sparkles className="stage-spark spark-b" size={23} />
        <span className="confetti confetti-mint" /><span className="confetti confetti-lilac" />
      </div>}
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
      {status && <div className={`stage-status ${playing ? 'status-live' : ''}`} role="status">
        <span className="status-dot" />{status}
      </div>}
      {playing && <div key={`meter-${run}`} className="stage-progress" />}
    </div>
  );
}
