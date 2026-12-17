import Twin from './Twin'
import { useEffect, useState } from 'react'
import {
  ArrowRight, ArrowUpRight, BrainCircuit, Check, ChevronDown, CircleCheck, CircleX,
  Clock3, Database, Download, FlaskConical, History, Pause, Play, RefreshCw,
  ScanLine, Server, ShieldCheck, Terminal, TriangleAlert, X,
} from 'lucide-react'
import type { Incident, Metrics, PageProps, Recommendation } from './types'
import './room.css'

type RoomProps = PageProps & { current: Incident }
type Log = { time: number; message: string; trace: string }
const time = (value: string | number) => new Date(value).toLocaleTimeString([], { hour12: false })
const path = (incident: Incident) => 'incidents/' + encodeURIComponent(incident.id)

const signals: [keyof Metrics, string, string][] = [
  ['error_rate', 'Error rate', '%'], ['latency', 'P95 latency', ' ms'], ['cpu', 'CPU', '%'],
  ['memory', 'Memory', '%'], ['disk', 'Disk', '%'], ['network', 'Throughput', ' Mbps'],
]

function Detection({ current: incident, navigate }: RoomProps) {
  const active = incident.status === 'Active'
  return <section className="panel room-overview" aria-label="Incident overview">
    <div className="room-flex room-identity">
      <div>
        <div className="room-inline room-tags">
          <span className={'room-state ' + (active ? 'room-alert' : 'room-ok')}>
            <i />{incident.status}
          </span>
          <span className="mono">{incident.id}</span>
          <span className="room-inline"><Server size={13} /> {incident.service}</span>
          <time dateTime={incident.created}>Detected {new Date(incident.created).toLocaleString()}</time>
        </div>
        <h2><span className={'room-severity mono ' + (incident.severity === 'P1' ? 'room-alert' : 'room-warn')}>{incident.severity}</span>
          {incident.title}</h2>
        <p className="muted">{incident.symptoms.join(' · ')}</p>
      </div>
      <button className="btn small" onClick={() => navigate('lab', incident.id)}>
        <FlaskConical size={15} /> Compare modes
      </button>
    </div>
    <dl className="room-signals" aria-label={active ? 'At detection' : 'Detection and recovery readings'}>
      {signals.map(([key, label, unit]) => <div key={key}>
        <dt>{label}</dt>
        <dd>
          {incident.recovery && <span className="room-old">
            <span className="room-sr">At detection </span>
            {incident.metrics[key]}{unit} <ArrowRight size={12} />
          </span>}
          <span className={incident.recovery ? 'room-ok' : undefined}>
            {incident.recovery && <span className="room-sr">After recovery </span>}
            {(incident.recovery ?? incident.metrics)[key]}<small>{unit}</small>
          </span>
        </dd>
      </div>)}
    </dl>
  </section>
}

function Recovery({ current: incident, state, post, busy, navigate }: RoomProps) {
  const [feedback, setFeedback] = useState('')
  const action = incident.attempts.find(a => a.outcome === 'success')!
  const canSync = state.settings.cloud && state.settings.hindsight
  return <section className="panel room-recovery">
    <h3 className="room-inline">
      <ShieldCheck size={19} />
      {incident.verified ? 'Recovery verified' : 'Health checks passed'}
    </h3>
    <p>{action.label} <span className="muted">· Recovered in {incident.duration} s</span></p>
    {incident.verified ? <>
      <p><strong>Confirmed cause</strong> · {incident.confirmed_cause}</p>
      {incident.feedback && <blockquote>{incident.feedback}</blockquote>}
      <div className="room-inline room-saved">
        <CircleCheck size={15} /> Saved locally
        <span className={incident.retention === 'Unconfirmed' ? 'room-warn' : 'muted'}>
          {incident.retention === 'Local only' ? 'Local only' : 'Hindsight · ' + incident.retention}
        </span>
      </div>
      <div className="room-inline room-buttons">
        <a className="btn primary small" href={'/api/' + path(incident) + '/report'} download>
          <Download size={15} /> Download report
        </a>
        <button className="btn small" onClick={() => navigate('memory', incident.id)}>
          <Database size={15} /> Memory explorer
        </button>
        {canSync && incident.retention !== 'Retained' &&
          <button className="btn small" disabled={busy} onClick={() => post(path(incident) + '/retain')}>
            Save to Hindsight
          </button>}
      </div>
    </> : <form onSubmit={event => {
      event.preventDefault()
      if (!busy) void post(path(incident) + '/verify', { confirmed: true, feedback })
    }}>
      <p className="muted">Review the before and after readings above. Verify only if the service has recovered.</p>
      <label htmlFor="room-feedback">Engineer feedback <span className="muted">· {state.settings.shared_demo?'shared demo, synthetic notes only':'optional, stored locally'}</span></label>
      <textarea id="room-feedback" rows={2} maxLength={600} value={feedback}
        placeholder="What should the next engineer check?" onChange={e => setFeedback(e.target.value)} />
      <div className="room-flex">
        <span className="muted">{canSync ? 'Verified facts will also be sent to Hindsight.' : 'This outcome will be saved locally.'}</span>
        <button className="btn primary" disabled={busy}><Check size={16} /> Verify recovery</button>
      </div>
    </form>}
  </section>
}

function Runbooks({ current: incident, post, busy }: RoomProps) {
  const plans = incident.analysis.recommendations
  const attempted = (plan: Recommendation) => incident.attempts.find(a => a.id === plan.id)
  const rejected = (plan: Recommendation) => incident.timeline.some(t => t.message === 'Rejected · ' + plan.label)
  const next = plans.find(p => !attempted(p) && !rejected(p)) ?? plans.find(p => !attempted(p))
  const [open, setOpen] = useState(incident.status === 'Active' ? next?.id : undefined)

  return <ol className="room-list">{plans.map((plan, index) => {
    const expanded = open === plan.id
    const attempt = attempted(plan)
    const decision = (approved: boolean) => post(path(incident) + '/decide', {
      action: plan.id, approved, version: incident.version,
    })
    return <li key={plan.id} className={expanded ? 'room-expanded' : ''}>
      <button className="room-toggle" aria-expanded={expanded} aria-controls={'runbook-' + plan.id}
        onClick={() => setOpen(expanded ? undefined : plan.id)}>
        <span className="mono room-rank">0{index + 1}</span>
        <span>{plan.label}
          {attempt ? <small className={attempt.outcome === 'failed' ? 'room-alert' : 'room-ok'}>
            {attempt.outcome === 'failed' ? 'Failed this time' : 'Restored service'}
          </small> : <>
            {plan.caution && <small className="room-warn">Previous failure</small>}
            {rejected(plan) && <small className="muted">Rejected</small>}
          </>}
        </span>
        <ChevronDown size={17} />
      </button>
      <div id={'runbook-' + plan.id} className="room-runbook" hidden={!expanded}>
        <div className="room-hypothesis">
          <span className="eyebrow">Hypothesis</span>
          <p>{plan.cause}</p>
        </div>
        <div className="room-check">
          <ScanLine size={16} />
          <div><strong>Check first</strong><p>{plan.diagnostic}</p></div>
        </div>
        <p className="muted">{plan.reason}</p>
        {plan.caution && <p className="room-caution room-warn"><TriangleAlert size={15} />
          {attempt ? 'This action failed here. Choose another approach.' :
            'This action failed in similar incidents. Check what changed before retrying.'}
        </p>}
        {incident.status === 'Active' && !attempt && <div className="room-flex">
          <span className="muted">Simulation only</span>
          <div className="room-inline">
            {!rejected(plan) && <button className="btn small" disabled={busy || incident.analysis.stale} onClick={() => decision(false)}>
              <X size={15} /> Reject
            </button>}
            <button className="btn small primary" disabled={busy || incident.analysis.stale} onClick={() => decision(true)}>
              <Check size={15} /> Approve
            </button>
          </div>
        </div>}
      </div>
    </li>
  })}</ol>
}

function Analysis(props: RoomProps) {
  const { current: incident, post, busy, memory, setMemory } = props
  const plan = incident.analysis
  return <section className="panel room-section" aria-label="Recovery plan">
    <div className="room-flex">
      <h3 className="room-inline"><BrainCircuit size={19} /> Recovery plan</h3>
      {incident.status === 'Active' && <div className="room-inline">
        <button className="room-switch" role="switch" aria-checked={memory} disabled={busy}
          onClick={() => setMemory(!memory)}><span /> Memory</button>
        <button className="btn small" disabled={busy}
          onClick={() => post(path(incident) + '/analyze', { memory })}>
          <RefreshCw size={13} /> Reanalyze
        </button>
      </div>}
    </div>
    <div className="room-analysis">
      <div className="room-inline muted">
        <span>Saved plan · {plan.mode}</span>·<span>{plan.engine}</span>·<span>Memory {plan.source === 'Disabled' ? 'off' : 'via ' + plan.source}</span>
        {plan.memory && <span className="room-ok">{plan.evidence.length} verified {plan.evidence.length === 1 ? 'match' : 'matches'}</span>}
      </div>
      {incident.status === 'Active' && memory !== plan.memory &&
        <p className="room-ok">Reanalyze to apply the selected memory setting.</p>}
      {plan.explanation && <p>{plan.explanation}</p>}
      {plan.notices.map(notice => <p className="room-warn" key={notice}>{notice}</p>)}
    </div>
    <Runbooks key={incident.version} {...props} />
  </section>
}

function Experience({ current: incident, navigate }: RoomProps) {
  const plan = incident.analysis
  const actionName = (id: string) => plan.recommendations.find(p => p.id === id)?.label ?? id
  return <section className="panel room-section">
    <div className="room-flex">
      <h3 className="room-inline"><Database size={17} /> Historical evidence</h3>
      <button className="room-link" onClick={() => navigate('memory', incident.id)}>Explore <ArrowUpRight size={14}/></button>
    </div>
    {plan.evidence.length === 0 && <p className="muted room-empty">
      {plan.memory ? 'No matching verified incidents from ' + plan.source + '.' : 'This analysis used no incident history.'}
    </p>}
    {plan.excluded?.map(reason => <p key={reason} className="room-warn">{reason}</p>)}
    {plan.evidence.map(item => <article key={item.id} className="room-fact">
      <div className="room-flex">
        <button className="room-link mono" onClick={() => navigate('room', item.id)}>{item.id} <ArrowUpRight size={13}/></button>
        <span className="muted">{item.source} · {Math.round(item.similarity * 100)}% signal similarity</span>
      </div>
      <p>{item.text}</p>
      {item.text !== item.cause && <p><strong>Verified cause</strong> · {item.cause}</p>}
      {item.successful.map(id => <p className="room-inline room-ok" key={id}><CircleCheck size={14} /> {actionName(id)}</p>)}
      {item.failed.map(id => <p className="room-inline room-warn" key={id}><CircleX size={14} /> {actionName(id)} failed</p>)}
      <details>
        <summary>Compare signals</summary>
        <p>Matched · {item.matched.join(', ')}</p>
        {item.differences.map(change => <p key={change}>{change}</p>)}
        {item.fact_id && <p className="mono">Fact ID · {item.fact_id}</p>}
      </details>
    </article>)}
  </section>
}

function LogMessage({ message }: { message: string }) {
  const [level, ...parts] = message.split(' ')
  return <span><b className={level === 'ERROR' ? 'room-alert' : level === 'WARN' ? 'room-warn' : 'room-ok'}>
    {level}</b> {parts.join(' ')}</span>
}

function Console({ incident }: { incident: Incident }) {
  const [logs, setLogs] = useState<Log[]>([])
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState(false)
  const endpoint = '/api/' + path(incident) + '/log'

  useEffect(() => {
    if (paused) return
    const controller = new AbortController()
    let timer: number
    async function poll() {
      try {
        const result = await fetch(endpoint, {signal: controller.signal})
        if (!result.ok) throw new Error()
        const line: Log = await result.json()
        if (controller.signal.aborted) return
        setLogs(lines => [line, ...lines.filter(old => old.time !== line.time)].slice(0, 5))
        setError(false)
      } catch {
        if (!controller.signal.aborted) setError(true)
      }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 5000)
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [endpoint, paused, incident.status])

  return <section className="panel room-section room-console">
    <div className="room-flex">
      <h3 className="room-inline"><Terminal size={18} /> Service logs</h3>
      <button className="room-link" onClick={() => setPaused(!paused)}>
        {paused ? <><Play size={13} /> Resume</> : <><Pause size={13} /> Pause</>}
      </button>
    </div>
    <div className="room-lines mono">
      <div className="room-inline muted">
        <span className={paused || error ? 'room-warn' : 'room-ok'}>
          {paused ? 'Paused' : error ? 'Reconnecting' : logs.length ? 'Live' : 'Connecting'}
        </span> · Simulated every 5 s
      </div>
      {logs.map(log => <div className="room-line" key={log.time}>
        <span className="muted">{time(log.time * 1000)} · trace {log.trace}</span>
        <LogMessage message={log.message}/>
      </div>)}
      <div className="room-original">
        <span className="muted">At detection</span>
        {incident.logs.map((message, index) => <LogMessage key={index} message={message}/>)}
      </div>
    </div>
    <p className="room-deps muted">Dependencies · {incident.dependencies.join(', ')}</p>
  </section>
}

function Timeline({ incident }: { incident: Incident }) {
  const [all, setAll] = useState(false)
  const events = [...incident.timeline].reverse()
  return <section className="panel room-section">
    <h3 className="room-inline"><History size={18} /> Incident timeline</h3>
    <ol className="room-events">{events.slice(0, all ? undefined : 6).map((event, index) =>
      <li key={event.at + index}>
        <time className="mono" dateTime={event.at} title={new Date(event.at).toLocaleString()}>
          <Clock3 size={11} /> {time(event.at)}
        </time>
        {event.message}
      </li>
    )}</ol>
    {events.length > 6 && <button className="room-link" onClick={() => setAll(!all)}>
      {all ? 'Show latest events' : 'View all ' + events.length + ' events'}
    </button>}
  </section>
}

export default function Room(props: PageProps) {
  const incident = props.current!
  const scoped = { ...props, current: incident }
  const lastAttempt = incident.attempts.at(-1)
  return <div className="incident-room" key={incident.id}>
    <Detection {...scoped} />
    <div className="room-columns">
      <div className="room-stack">
        <span className="room-sr" role="status">
          {incident.status} · {incident.timeline.at(-1)?.message}
        </span>
        <div className="room-status">
          {incident.status === 'Active' && lastAttempt && <div className="panel room-failed">
            <TriangleAlert size={17} /><span><strong>{lastAttempt.label} failed.</strong> The service is still affected.</span>
          </div>}
          {incident.status !== 'Active' && <Recovery {...scoped} />}
        </div>
        <Analysis {...scoped} />
        <Experience {...scoped} />
        <Console incident={incident} />
      </div>
      <div className="room-stack">
        <Twin state={props.state} navigate={props.navigate} view="room" incidentId={incident.id}/>
        <Timeline incident={incident} />
      </div>
    </div>
  </div>
}
