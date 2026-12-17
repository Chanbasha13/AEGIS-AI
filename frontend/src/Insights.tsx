import benchmark from '../../docs/benchmark.json'
import { useState } from 'react'
import {
  ArrowRight, BrainCircuit, ChartNoAxesCombined, ChevronRight, CircleCheck,
  Download, FlaskConical, History, Layers3, Play, RefreshCw, Search, TriangleAlert,
} from 'lucide-react'
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import type { PageProps, Plan, Scores, Summary } from './types'
import './insights.css'

const time = (stamp: string) => new Date(stamp).toLocaleString(undefined, {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
})

function PlanCard({ plan, enabled, navigate }: {
  plan?: Plan; enabled: boolean; navigate: PageProps['navigate']
}) {
  const Icon = enabled ? BrainCircuit : Layers3
  const top = plan?.recommendations[0]
  return <article className={`panel ix-box ix-plan ${enabled ? 'ix-on' : ''}`}>
    <div className="ix-heading">
      <Icon size={21}/><h2>{enabled ? 'AEGIS AI' : 'Baseline'}</h2>
      <span className="ix-tag">{enabled ? 'Memory on' : 'Memory off'}</span>
    </div>
    {!plan || !top
      ? <p className="muted">{enabled
        ? 'Adds matching incidents verified before detection. Prior wins and failures can change the ranking.'
        : 'Ranks the same recovery options using the original symptoms, logs and metrics alone.'}</p>
      : <>
        <div className="mono ix-caption">{plan.engine} · {plan.source === 'Disabled' ? 'No history' : plan.source}{plan.latency_ms!==undefined&&' · '+(plan.latency_ms===0?'<1':plan.latency_ms)+' ms'}</div>
        <div className="ix-copy"><span className="eyebrow">Leading hypothesis</span><h3>{top.cause}</h3></div>
        <div className="ix-copy"><span className="eyebrow">First check</span><p>{top.diagnostic}</p></div>
        <div className="ix-copy"><span className="eyebrow">Proposed recovery</span><p>{top.label}</p></div>
        <p className="ix-reason">{top.reason}</p>
        {plan.model_order?.length ? <details>
          <summary>Original Groq ranking</summary>
          <ol>{plan.model_order.map(id=><li key={id}>{plan.recommendations.find(r=>r.id===id)?.label}</li>)}</ol>
        </details> : null}
        {plan.explanation && <p className="muted">{plan.explanation}</p>}
        {enabled && !plan.evidence.length && <p className="muted">No matching verified cases were retrieved.</p>}
        {plan.evidence.map(e => <button className="ix-link" key={e.id} onClick={() => navigate('room', e.id)}>
          <History size={15}/><span>{e.id} · {e.cause}</span><ChevronRight size={15}/>
        </button>)}
        {plan.excluded?.map(reason => <p className="ix-warn" key={reason}>{reason}</p>)}
        {plan.notices.map(n => <p key={n} className="ix-warn">{n}</p>)}
        <details>
          <summary>All {plan.recommendations.length} recommendations</summary>
          <ol>{plan.recommendations.map(o => <li key={o.id}>
            <strong>{o.label}</strong>
            <p className={o.caution ? 'ix-warn' : 'muted'}>{o.reason}</p>
          </li>)}</ol>
        </details>
      </>}
  </article>
}

function Scorecard({ scores }: { scores: Scores }) {
  const { baseline: a, enabled: b } = scores
  const rows = [
    ['Top cause', a.correct ? 'Match' : 'Miss', b.correct ? 'Match' : 'Miss'],
    ['Effective action rank', '#' + a.rank, '#' + b.rank],
    ['Repeats a past failure', a.repeated_failure ? 'Yes' : 'No', b.repeated_failure ? 'Yes' : 'No'],
    ['Cited cases', a.evidence, b.evidence],
    ['Projected attempts', a.attempts, b.attempts],
  ]
  return <section className="panel ix-box">
    <h2>Replay results</h2>
    <table className="ix-table">
      <thead><tr><th>Metric</th><th>Baseline</th><th>AEGIS AI</th></tr></thead>
      <tbody>{rows.map(([label, x, y]) => <tr key={label}>
        <th scope="row">{label}</th><td>{x}</td><td>{y}</td>
      </tr>)}</tbody>
    </table>
    <p className="ix-caption">The simulator checks the leading cause and effective action against its answer key.
      Projected attempts assume trying each action in order until recovery. No recovery runs in the lab.</p>
  </section>
}

export function Lab({ current, state, busy, post, navigate }: PageProps) {
  const record = current!
  const pair = record.comparison
  const cloud = state.settings.cloud
  const backend = cloud && state.settings.groq ? state.settings.model : 'Signal rules'
  const memory = cloud && state.settings.hindsight ? 'Hindsight' : 'Local SQLite'
  return <div className="ix" key={record.id}>
    <section className="panel ix-box ix-between">
      <div>
        <div className="eyebrow">Detection replay</div>
        <h2>{record.title}</h2>
        <div className="ix-caption">{record.service} · {time(record.created)} · {record.metrics.error_rate}% errors</div>
      </div>
      <button className="btn primary" disabled={busy}
        onClick={() => post('incidents/' + record.id + '/compare')}>
        {pair ? <RefreshCw size={16}/> : <Play size={16}/>}
        {busy ? 'Comparing…' : pair ? 'Run again' : 'Run comparison'}
      </button>
    </section>
    <p className="ix-caption" role="status">
      {busy ? 'Ranking both plans on the same detection snapshot…'
        : pair ? 'Saved comparison · '+pair.mode+' · Both plans use the original detection snapshot.'
          : `Configured for ${backend} and ${memory}. Only the second plan can use earlier verified incidents.`}
    </p>
    <div className="ix-pair">
      <PlanCard plan={pair?.baseline} enabled={false} navigate={navigate}/>
      <PlanCard plan={pair?.enabled} enabled navigate={navigate}/>
    </div>
    {pair && (pair.comparable
      ? <Scorecard scores={pair.scores}/>
      : <p className="ix-warn" role="status">This replay is incomplete or uses mixed providers. Scores are withheld.</p>)}
    <details className="panel ix-box">
      <summary>Reproducible offline benchmark · {benchmark.all.pairs} pairs · {benchmark.engine} / {benchmark.memory}</summary>
      <table className="ix-table"><thead><tr><th>Recorded result</th><th>Baseline</th><th>With SQLite</th></tr></thead>
        <tbody>{([['First cause matches','top_cause_matches'],['Failed action first','first_choice_previously_failed'],['Pairs with evidence','pairs_with_evidence']] as const).map(([title,key])=>
          <tr key={key}><th scope="row">{title}</th><td>{benchmark.all.baseline[key]}</td><td>{benchmark.all.enabled[key]}</td></tr>)}</tbody>
      </table>
      <p className="ix-caption">Fixed synthetic schedule, separate from your replays. Live Hindsight benchmark unavailable.</p>
    </details>
    <div className="ix-end">
      <button className="btn" onClick={() => navigate('room', record.id)}>Open incident room <ArrowRight size={16}/></button>
    </div>
  </div>
}

function RecoveryChart({ records }: { records: Summary[] }) {
  const data = records.filter(r => r.verified && r.duration !== null).slice(0, 20).reverse()
  return <section className="panel ix-box">
    <div className="ix-heading"><ChartNoAxesCombined size={19}/><h2>Recovery time</h2></div>
    {!data.length
      ? <p className="muted">Verify a recovery to see elapsed time from detection to restored service.</p>
      : <>
        <div className="ix-chart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 12, right: 10, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} strokeDasharray="3 4"/>
              <XAxis dataKey="id" tick={{ fontSize: 10, fill: 'var(--muted)' }} axisLine={false}
                tickLine={false} minTickGap={18} tickFormatter={id => String(id).slice(-4)}/>
              <YAxis width={46} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'var(--muted)' }} unit="s"/>
              <Tooltip contentStyle={{ background: 'var(--surface)', borderColor: 'var(--line)', borderRadius: 10 }}/>
              <Line type="linear" name="Recovery" dataKey="duration" unit=" s" stroke="var(--accent)"
                strokeWidth={2} dot={{ r: 3, fill: 'var(--surface)' }} isAnimationActive={false}/>
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="ix-caption">Last {data.length} verified {data.length === 1 ? 'incident' : 'incidents'} by detection time. Seconds include operator decisions.</p>
        {data.length === 1 && <p className="muted">Verify another recovery to see a trend.</p>}
      </>}
  </section>
}

function Progress({ records, navigate }: { records: Summary[]; navigate: PageProps['navigate'] }) {
  const [cohort,setCohort]=useState(records.find(r=>r.scores)?.comparison_mode||'offline')
  const runs = records.filter(r => r.scores&&r.comparison_mode===cohort)
  return <section className="panel ix-box">
    <div className="ix-heading"><FlaskConical size={19}/><h2>Learning progress</h2>
      <select aria-label="Comparison source" value={cohort} onChange={e=>setCohort(e.target.value as 'offline'|'live')}>
        <option value="offline">Offline · SQLite</option><option value="live">Live · Hindsight</option>
      </select></div>
    {runs.length ? <>
      <p className="muted">Top cause matches across {runs.length} comparable {runs.length === 1 ? 'replay' : 'replays'}.
        Each incident contributes its latest result.</p>
      {(['baseline', 'enabled'] as const).map(key => {
        const count = runs.filter(r => r.scores![key].correct).length
        const repeated = runs.filter(r => r.scores![key].repeated_failure).length
        const label = key === 'baseline' ? 'Baseline' : 'AEGIS AI'
        return <div className={'ix-meter ix-' + key} key={key}>
          <div className="ix-between"><strong>{label}</strong><span className="mono">{count} / {runs.length}</span></div>
          <progress aria-label={label + ' top cause matches'} value={count} max={runs.length}/>
          <div className="ix-caption">Past failures ranked first · {repeated}</div>
        </div>
      })}
      {runs.length > 1 && <div className="ix-history">
        <span className="ix-caption">Recent replays · change in effective action rank</span>
        <div>{runs.slice(0, 8).reverse().map(r => {
          const { baseline, enabled } = r.scores!
          const delta = baseline.rank - enabled.rank
          const description = r.id + ' · Baseline #' + baseline.rank + ' → AEGIS AI #' + enabled.rank
          return <button key={r.id} title={description} aria-label={description}
            className={delta > 0 ? 'ix-good' : delta < 0 ? 'ix-warn' : 'muted'}
            onClick={() => navigate('lab', r.id)}>{delta > 0 ? '+' + delta : delta}</button>
        })}</div>
        <span className="ix-caption">Positive values mean AEGIS ranked the effective action higher.</span>
      </div>}
    </> : <p className="muted">No comparable replays in this source group. Run a paired replay in the learning lab.</p>}
    <button className="ix-link" onClick={() => navigate('lab', (runs[0] || records[0]).id)}>
      View learning lab <ArrowRight size={15}/>
    </button>
  </section>
}

export function Reports({ state, navigate }: PageProps) {
  const { incidents, recurring } = state
  const [query, setQuery] = useState('')
  if (!incidents.length) return <div className="ix">
    <section className="panel ix-box ix-empty">
      <History size={32}/>
      <h2>Start your incident history</h2>
      <p className="muted">Trigger a simulation, restore service and verify the outcome to generate your first postmortem.</p>
      <button className="btn primary" onClick={() => navigate('simulator')}>Open simulator <ArrowRight size={16}/></button>
    </section>
  </div>
  const rows = incidents.filter(r => [r.title, r.service, r.id, r.severity, r.status].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <div className="ix">
    <div className="ix-pair">
      <RecoveryChart records={incidents}/>
      <Progress records={incidents} navigate={navigate}/>
    </div>
    <section className="panel ix-box">
      <div className="ix-heading">
        {recurring.length ? <TriangleAlert className="ix-warn" size={18}/> : <CircleCheck size={18}/>}
        <h2>Recurring risks</h2>
      </div>
      {recurring.length ? recurring.map(r => <div className="ix-risk" key={r.service + r.cause}>
        <span className="mono">{r.service}</span><span>{r.cause}</span>
        <span className="ix-warn">{r.count} verified cases</span>
      </div>) : <p className="muted">No service has the same confirmed cause in two verified incidents yet.</p>}
    </section>
    <section className="panel ix-box">
      <div className="ix-between">
        <h2>Incident history <span className="ix-caption">({rows.length})</span></h2>
        <label className="ix-search"><Search size={16}/><input aria-label="Search incident history" placeholder="Search service, ID or status"
          value={query} onChange={e => setQuery(e.target.value)}/></label>
      </div>
      {!rows.length && <p className="muted">No incidents match that search.</p>}
      {rows.map(r => <article className="ix-row" key={r.id}>
        <button className="ix-title" onClick={() => navigate('room', r.id)}>
          <strong>{r.title}</strong>
          <span className="ix-caption">{r.id} · {r.service} · {time(r.created)}</span>
        </button>
        <div className="ix-status">
          <span className={r.verified ? 'ix-good' : r.status === 'Active' ? 'ix-warn' : ''}>{r.status}</span>
          <span className="ix-caption">{r.severity}{r.duration !== null && ` · ${r.duration}s`}</span>
        </div>
        <div className="ix-end">
          <button className="btn small" onClick={() => navigate('lab', r.id)}>Replay</button>
          {r.verified && <a className="btn small" href={'/api/incidents/' + r.id + '/report'} download={r.id + '.md'}
            aria-label={'Download postmortem for ' + r.id}><Download size={14}/> Report</a>}
        </div>
      </article>)}
    </section>
  </div>
}
