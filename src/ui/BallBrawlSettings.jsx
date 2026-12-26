import React from 'react';
import {
  BALL_BRAWL_TYPES,
  BALL_BRAWL_MODES,
  BALL_BRAWL_ARENAS,
  BALL_BRAWL_STYLES,
} from '../scenes/ballBrawlConfig.js';

const Slider = ({ label, value, min, max, step = 0.01, onChange }) => (
  <div className="field">
    <label>{label} <strong>{value}</strong></label>
    <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} />
  </div>
);

const Select = ({ label, value, options, onChange }) => (
  <div className="field">
    <label>{label}</label>
    <select value={value} onChange={e => onChange(e.target.value)}>
      {options.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  </div>
);

export default function BallBrawlSettings({ cfg, onChange, onRandomizeStyle }) {
  if (!cfg) return null;
  const set = (key, value) => onChange({ ...cfg, [key]: value });
  const setTeam = (ti, patch) => {
    const teams = cfg.teams.map((t, i) => i === ti ? { ...t, ...patch } : t);
    set('teams', teams);
  };
  const setFighter = (ti, fi, patch) => {
    const teams = cfg.teams.map((t, i) => i === ti
      ? { ...t, f: t.f.map((f, k) => k === fi ? { ...f, ...patch } : f) }
      : t);
    set('teams', teams);
  };

  return (
    <details className="panel ball-brawl-settings">
      <summary><span className="panel-title">Ball Brawl Studio Settings</span></summary>
      <div className="panel-body">
        <div className="meta">Full settings from the Ball Brawl Studio reference. Every control is saved with the animation and recorded into the video.</div>
        <div className="row">
          <Select label="Mode" value={cfg.mode} options={BALL_BRAWL_MODES} onChange={v => set('mode', v)} />
          <Select label="Arena" value={cfg.arena} options={BALL_BRAWL_ARENAS} onChange={v => set('arena', v)} />
        </div>
        <div className="row">
          <Select label="Winner Ball Style" value={cfg.style} options={BALL_BRAWL_STYLES} onChange={v => set('style', v)} />
          <div className="field">
            <label>Best of (rounds)</label>
            <input type="number" min="1" max="5" step="2" value={cfg.best} onChange={e => set('best', Number(e.target.value) || 1)} />
          </div>
        </div>
        <div className="row">
          <div className="field">
            <label>Seed</label>
            <input type="number" value={cfg.seed} onChange={e => set('seed', Number(e.target.value) || 1)} />
          </div>
          <div className="field">
            <label>Background</label>
            <input type="color" value={cfg.bg} onChange={e => set('bg', e.target.value)} />
          </div>
        </div>
        <div className="row">
          <Slider label="Speed" value={cfg.speed} min={0.4} max={2} step={0.05} onChange={v => set('speed', v)} />
          <Slider label="Gravity" value={cfg.gravity} min={300} max={1800} step={50} onChange={v => set('gravity', v)} />
        </div>
        <div className="row">
          <Slider label="Bounce" value={cfg.bounce} min={0.5} max={1.05} step={0.01} onChange={v => set('bounce', v)} />
          <Slider label="Jelly Wobble" value={cfg.wobble} min={0} max={2} step={0.05} onChange={v => set('wobble', v)} />
        </div>
        <div className="row">
          <Slider label="Particles" value={cfg.particles} min={0} max={2} step={0.1} onChange={v => set('particles', v)} />
          <Slider label="Camera Zoom" value={cfg.zoom} min={0.75} max={1.4} step={0.02} onChange={v => set('zoom', v)} />
        </div>
        <div className="row">
          <Slider label="Music Pulse" value={cfg.music} min={0} max={1} step={0.05} onChange={v => set('music', v)} />
          <Slider label="SFX Level" value={cfg.sfx} min={0} max={1} step={0.05} onChange={v => set('sfx', v)} />
        </div>
        <div className="row">
          <div className="field">
            <label>Countdown (s)</label>
            <input type="number" min="0" max="5" value={cfg.countdown} onChange={e => set('countdown', Number(e.target.value) || 0)} />
          </div>
          <div className="field">
            <label>Round Length (s)</label>
            <input type="number" min="5" max="120" value={cfg.length} onChange={e => set('length', Number(e.target.value) || 12)} />
          </div>
          <div className="field">
            <label>Tag Interval (s)</label>
            <input type="number" min="2" max="30" value={cfg.tag} onChange={e => set('tag', Number(e.target.value) || 8)} />
          </div>
        </div>
        <div className="row">
          <Select label="Output Format" value={cfg.format} options={['9:16', '16:9', '1:1']} onChange={v => set('format', v)} />
          <Select label="Frame Rate" value={String(cfg.fps)} options={['30', '60']} onChange={v => set('fps', Number(v))} />
        </div>
        <div className="row">
          <Select label="Vary All (seeded)" value={cfg.vary} options={['on', 'off']} onChange={v => set('vary', v)} />
          <Select label="Smooth Motion" value={cfg.smooth || 'on'} options={['on', 'off']} onChange={v => set('smooth', v)} />
          <Select label="Power-Ups & Events" value={cfg.events} options={['on', 'off']} onChange={v => set('events', v)} />
          <Select label="End Card" value={cfg.endcard} options={['on', 'off']} onChange={v => set('endcard', v)} />
        </div>
        <div className="row">
          <div className="field">
            <label>Hook Text</label>
            <input type="text" value={cfg.hook || ''} onChange={e => set('hook', e.target.value)} placeholder="Who will win?" />
          </div>
          <div className="field">
            <label>CTA Text</label>
            <input type="text" value={cfg.cta || ''} onChange={e => set('cta', e.target.value)} placeholder="Subscribe for more brawls!" />
          </div>
        </div>
        {cfg.teams.map((team, ti) => (
          <div key={ti} style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 12, padding: 10, marginTop: 8 }}>
            <div className="row">
              <div className="field">
                <label>Team {ti + 1} Name</label>
                <input type="text" value={team.name} onChange={e => setTeam(ti, { name: e.target.value })} />
              </div>
              <div className="field">
                <label>Team Color</label>
                <input type="color" value={team.color} onChange={e => setTeam(ti, { color: e.target.value, f: team.f.map(f => ({ ...f, color: e.target.value })) })} />
              </div>
            </div>
            {team.f.map((f, fi) => (
              <div key={fi} style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 6, marginTop: 6 }}>
                <div className="row">
                  <div className="field">
                    <label>Fighter {fi + 1} Name</label>
                    <input type="text" value={f.name} onChange={e => setFighter(ti, fi, { name: e.target.value })} />
                  </div>
                  <Select label="Face Type" value={f.type} options={BALL_BRAWL_TYPES} onChange={v => setFighter(ti, fi, { type: v })} />
                  <div className="field">
                    <label>Emoji</label>
                    <input type="text" value={f.emoji} onChange={e => setFighter(ti, fi, { emoji: e.target.value })} />
                  </div>
                </div>
                <div className="row">
                  <Slider label="Size" value={f.size} min={0.7} max={1.4} step={0.05} onChange={v => setFighter(ti, fi, { size: v })} />
                  <Slider label="Speed" value={f.speed} min={0.6} max={1.6} step={0.05} onChange={v => setFighter(ti, fi, { speed: v })} />
                  <Slider label="Power" value={f.power} min={0.6} max={1.6} step={0.05} onChange={v => setFighter(ti, fi, { power: v })} />
                  <Slider label="Defense" value={f.defense} min={0.6} max={1.6} step={0.05} onChange={v => setFighter(ti, fi, { defense: v })} />
                </div>
              </div>
            ))}
          </div>
        ))}
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn primary" style={{ width: '100%' }} onClick={onRandomizeStyle}>🎲 Randomize Style & Teams</button>
          <button className="btn" style={{ width: '100%' }} onClick={() => onChange(null)}>Reset Ball Brawl Settings to Defaults</button>
        </div>
      </div>
    </details>
  );
}
