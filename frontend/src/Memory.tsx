import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight, BadgeCheck, Check, ChevronLeft, ChevronRight, CircleCheck, CircleX, Cloud,
  Database, FileCheck2, GitFork, Layers, LoaderCircle, Network, RefreshCw, ScanSearch, Search,
  Server, Sparkles, Workflow, type LucideIcon,
} from 'lucide-react'
import type { Evidence, PageProps, Summary } from './types'
import './memory.css'

type Link = { other: Summary; evidence: Evidence; incoming: boolean }
type Reflection = { text: string; ids: string[] }
type Node = {
  key: string; icon: LucideIcon; label: string; detail: string; caption: string
  column: number; row: number; tone?: 'success' | 'failure' | 'remote' | 'local'
}
type Edge = { from: string; to: string; route: string }

function timestamp(date: string) {
  return new Date(date).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

function linkKey(link: Link) {
  return [link.incoming ? 'from' : 'by', link.other.id, link.evidence.fact_id ?? link.evidence.source].join('/')
}

// The service catalog is not evidence of a recall. Only create a link when a
// saved citation points to a verified document and both incident records exist.
function relationships(item: Summary, incidents: Summary[]): Link[] {
  const links: Link[] = []
  const records = new Map(incidents.map(record => [record.id, record]))
  for (const record of incidents) {
    for (const evidence of record.evidence) {
      const incoming = record.id === item.id
      if ((!incoming && evidence.id !== item.id) || evidence.id === record.id) continue
      const source = records.get(evidence.id)
      if (!source?.verified) continue
      if (evidence.source === 'Hindsight' && (!evidence.fact_id || !evidence.text.trim())) continue
      links.push({ other: incoming ? source : record, evidence, incoming })
    }
  }
  return links.sort((a, b) => b.evidence.similarity - a.evidence.similarity)
}

function EvidenceCard({ link, navigate }: { link: Link; navigate: PageProps['navigate'] }) {
  const { other, evidence, incoming } = link
  const remote = evidence.source === 'Hindsight'
  return <article className="mem-proof">
    <div className="mem-row">
      <strong>{incoming ? 'Recalled from' : 'Recalled by'} {other.id}</strong>
      <span className={remote ? 'mem-remote' : 'muted'}>{remote ? 'Hindsight' : 'SQLite · local'}</span>
    </div>
    <p>{evidence.text}</p>
    <small className="mono">{remote ? 'Hindsight document' : 'SQLite record'} · {evidence.id}</small>
    {remote && <p className="muted mono">Fact ID · {evidence.fact_id}</p>}
    <p className="muted">{Math.round(evidence.similarity * 100)}% signal similarity · {evidence.matched.join(', ')}</p>
    {evidence.differences.length > 0 &&
      <p className="muted">Differences · {evidence.differences.join(' · ')}</p>}
    <div className="mem-controls">
      <button className="mem-link" onClick={() => navigate('room', other.id)}>
        {other.service} · {other.status} <ArrowUpRight size={13}/>
      </button>
      {other.verified && <button className="mem-link" onClick={() => navigate('memory', other.id)}>
        Inspect linked recovery <ChevronRight size={13}/>
      </button>}
    </div>
  </article>
}

// Three columns occupy 26% each. Normalized SVG coordinates share the same
// row centers as the HTML buttons so paths scale without a layout observer.
function network(item: Summary, link?: Link) {
  const nodes: Node[] = []
  const edges: Edge[] = []
  const rows = Math.max(3, item.dependencies.length + 1, item.attempts.length + 1)
  const center = (row: number) => row * 100 + 50
  const wire = (from: string, to: string, route: string) => edges.push({ from, to, route })
  nodes.push({
    key: 'service', column: 0, row: 1, icon: Server, label: 'Service', detail: item.service,
    caption: 'At detection · ' + item.metrics.error_rate + '% errors · ' + item.metrics.latency +
      ' ms p95 · ' + item.metrics.cpu + '% CPU · ' + item.metrics.memory + '% memory',
  })
  item.dependencies.forEach((dependency, i) => {
    const key = 'component-' + i
    const row = i === 0 ? 0 : i + 1
    nodes.push({
      key, column: 0, row, icon: Network, label: 'Dependency', detail: dependency,
      caption: item.service + ' depends on this component. Its health was not measured separately.',
    })
    wire('service', key, 'M270 150 H305 V' + center(row) + ' H270')
  })
  nodes.push({
    key: 'case', column: 1, row: 1, icon: Layers, label: 'Incident', detail: item.id,
    caption: item.title + ' · ' + item.severity + ' · Detected ' + timestamp(item.created),
  })
  wire('service', 'case', 'M270 150 H370')
  if (item.confirmed_cause) {
    nodes.push({
      key: 'cause', column: 1, row: 0, icon: ScanSearch, label: 'Confirmed cause',
      detail: item.confirmed_cause, caption: 'Verified in ' + item.id + ' · ' + item.service,
    })
    wire('case', 'cause', 'M500 150 V50')
  }
  item.attempts.forEach((attempt, i) => {
    const row = rows - item.attempts.length - 1 + i
    const ok = attempt.outcome === 'success'
    const key = 'action-' + attempt.id
    nodes.push({
      key, column: 2, row, icon: ok ? CircleCheck : CircleX, tone: ok ? 'success' : 'failure',
      label: ok ? 'Successful recovery' : 'Failed attempt', detail: attempt.label,
      caption: 'Attempt ' + (i + 1) + ' of ' + item.attempts.length + ' · ' + attempt.id + ' · ' + item.id,
    })
    wire('case', key, 'M630 150 H690 V' + center(row) + ' H730')
    if (ok) wire(key, 'outcome', 'M860 ' + center(row) + ' V' + center(rows - 1))
  })
  nodes.push({
    key: 'outcome', column: 2, row: rows - 1, icon: FileCheck2, label: 'Verified outcome',
    detail: item.duration === null ? item.status : 'Recovered in ' + item.duration + ' s',
    caption: (item.recovery ? 'Errors ' + item.metrics.error_rate + '% → ' + item.recovery.error_rate +
      '% · P95 ' + item.metrics.latency + ' → ' + item.recovery.latency + ' ms · ' : '') +
      'Elapsed recovery time includes operator decisions.',
    tone: 'success',
  })
  if (link) {
    const remote = link.evidence.source === 'Hindsight'
    nodes.push({
      key: 'recall', column: 1, row: rows - 1, icon: GitFork,
      label: link.incoming ? 'Recalled from' : 'Recalled by', detail: link.other.id,
      caption: remote ? 'Hindsight' : 'SQLite · local', tone: remote ? 'remote' : 'local',
    })
    wire('case', 'recall', 'M500 150 V' + center(rows - 1))
  }
  return { rows, nodes, edges }
}

function MemoryMap({ item, links, navigate }: {
  item: Summary; links: Link[]; navigate: PageProps['navigate']
}) {
  const [focused, setFocused] = useState('case')
  const [linkId, setLinkId] = useState('')
  const linkIndex = Math.max(0, links.findIndex(link => linkKey(link) === linkId))
  const link = links[linkIndex]
  const { rows, nodes, edges } = network(item, link)
  const active = nodes.find(node => node.key === focused) ?? nodes[0]
  const detail = useRef<HTMLDivElement>(null)

  function inspect(key: string) {
    setFocused(key)
    const panel = detail.current
    if (panel && panel.getBoundingClientRect().top > window.innerHeight - 100) {
      panel.scrollIntoView({ block: 'nearest' })
    }
  }
  function pageLink(step: number) {
    setLinkId(linkKey(links[(linkIndex + step + links.length) % links.length]))
    inspect('recall')
  }

  return <section className="panel mem-map">
    <div className="mem-row mem-head">
      <h2><Workflow size={17}/> Knowledge network</h2>
      <span className="mono muted">{item.id}</span>
    </div>
    <div className="mem-visual" role="group" aria-label="Inspect incident connections">
      <div className="mem-columns" aria-hidden="true"><span>Infrastructure</span><span>Investigation</span><span>Recovery</span></div>
      <div className="mem-space" style={{ gridTemplateRows: 'repeat(' + rows + ', 104px)' }}>
        <svg viewBox={'0 0 1000 ' + rows * 100} preserveAspectRatio="none" aria-hidden="true">
          {edges.map(edge => <path key={edge.from + edge.to} d={edge.route}
            className={edge.from === focused || edge.to === focused ? 'selected' : ''}
            strokeDasharray={edge.to === 'recall' ? '4 4' : undefined}
            vectorEffect="non-scaling-stroke" />)}
        </svg>
        {nodes.map(({ key, icon: Icon, label, detail, column, row, tone, caption }) =>
          <button key={key} type="button" className="mem-node" data-kind={key} data-tone={tone}
            style={{ gridColumn: column + 1, gridRow: row + 1 }}
            aria-label={label + ' · ' + detail} aria-pressed={active.key === key}
            title={detail} onClick={() => inspect(key)}>
            <span><Icon size={13}/>{label}</span>
            <b>{detail}</b>
            {key === 'recall' && <small>{caption}</small>}
          </button>)}
      </div>
    </div>
    <div className="mem-row mem-key">
      <span>Recorded relationship</span><span>Recall</span>
      {links.length > 1 && <div className="mem-controls">
        <button aria-label="Previous recall" onClick={() => pageLink(-1)}><ChevronLeft size={15}/></button>
        <span className="mono">{linkIndex + 1} / {links.length}</span>
        <button aria-label="Next recall" onClick={() => pageLink(1)}><ChevronRight size={15}/></button>
      </div>}
    </div>
    <div className="mem-focus mem-pad" aria-live="polite" ref={detail}>
      {active.key === 'recall' && link
        ? <EvidenceCard link={link} navigate={navigate}/>
        : <><span className="mem-label">{active.label}</span>
          <strong>{active.detail}</strong><p className="muted">{active.caption}</p></>}
    </div>
    <details className="mem-fold" open={links.some(l => l.evidence.source === 'Hindsight')}>
      <summary>Recall evidence <span className="mono">{links.length}</span></summary>
      {!links.length && <p className="muted">No recall links recorded for this incident.</p>}
      {links.map(citation => <EvidenceCard key={linkKey(citation)} link={citation} navigate={navigate}/>)}
    </details>
  </section>
}

function Inspector({ item, state, navigate, post, busy }: PageProps & { item: Summary }) {
  const { cloud, hindsight } = state.settings
  const [pending, setPending] = useState('')
  const [reflection, setReflection] = useState<Reflection | null>(null)
  const retained = item.retention === 'Retained'
  const canReflect = retained || item.evidence.some(e => e.source === 'Hindsight')
  async function request(action: 'retain' | 'reflect') {
    setPending(action)
    try {
      const path = 'incidents/' + item.id + '/' + action
      if (action === 'reflect') setReflection(await post<Reflection>(path))
      else await post(path)
    } finally {
      setPending('')
    }
  }
  return <section className="panel mem-inspector">
    <div className="mem-row mem-head">
      <h2><BadgeCheck size={17}/> Verified outcome</h2>
      {item.verified_at && <time className="mono muted" dateTime={item.verified_at}>{timestamp(item.verified_at)}</time>}
    </div>
    <div className="mem-pad mem-summary">
      <span className="mem-label">{item.service} · {item.severity}</span>
      <h3>{item.title}</h3>
      {item.confirmed_cause && <div><span className="mem-label">Confirmed cause</span><p>{item.confirmed_cause}</p></div>}
      <ol className="mem-actions">
        {item.attempts.map(a => {
          const ok = a.outcome === 'success'
          const Icon = ok ? CircleCheck : CircleX
          return <li key={a.id} data-outcome={a.outcome}>
            <Icon size={16}/><div><small>{ok ? 'Successful recovery' : 'Failed attempt'}</small>
              <p>{a.label}</p></div>
          </li>
        })}
      </ol>
      {item.feedback && <blockquote><span className="mem-label">Engineer feedback · local</span>
        <p>{item.feedback}</p></blockquote>}
    </div>
    <div className="mem-sync mem-pad">
      <div className="mem-row"><strong><Cloud size={15}/> Hindsight</strong>
        <span className={retained ? 'mem-remote' : 'muted'}>{item.retention}</span>
      </div>
      {item.retention === 'Unconfirmed' &&
        <p role="status">{[...item.timeline].reverse().find(e => e.message.includes('retention unconfirmed'))?.message}</p>}
      {cloud && hindsight
        ? <div className="mem-controls">
          {!retained && <button className="btn small" disabled={busy || !!pending} onClick={() => request('retain')}>
            {pending === 'retain' ? <LoaderCircle className="spin" size={14}/> : <RefreshCw size={14}/>}
            {pending === 'retain' ? 'Saving…' : item.retention === 'Local only' ? 'Save to Hindsight' : 'Retry sync'}
          </button>}
          {canReflect && <button className="btn small" disabled={busy || !!pending} onClick={() => request('reflect')}>
            {pending === 'reflect' ? <LoaderCircle className="spin" size={14}/> : <Sparkles size={14}/>}
            {pending === 'reflect' ? 'Reflecting…' : 'Reflect with Hindsight'}
          </button>}
        </div>
        : <p className="muted">{cloud ? 'A Hindsight key is missing.' : 'Cloud access is off.'} Viewing the SQLite audit log.</p>}
      {reflection && <div aria-live="polite" className="mem-reflection">
        <strong>AI reflection · unverified</strong><p>{reflection.text}</p>
        <small className="muted">Cited documents · {reflection.ids.join(', ')}</small>
      </div>}
    </div>
    <div className="mem-controls mem-pad">
      <button className="btn primary small" onClick={() => navigate('room', item.id)}>
        Open incident <ArrowUpRight size={14}/>
      </button>
      <button className="btn small" onClick={() => navigate('lab', item.id)}>Replay in lab</button>
    </div>
  </section>
}

export default function Memory(props: PageProps) {
  const { state, current, navigate } = props
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const view = useRef<HTMLDivElement>(null)
  const records = state.incidents.filter(r => r.verified)
  const currentId = current?.verified ? current.id : current?.analysis?.evidence[0]?.id
  const item = records.find(r => r.id === currentId) ?? records[0]
  const cloudCount = records.filter(r => r.retention === 'Retained').length
  const factCount = new Set(state.incidents.flatMap(r => r.evidence)
    .filter(e => e.source === 'Hindsight' && e.fact_id && e.text.trim()).map(e => e.fact_id)).size
  const shown = records.filter(r => {
    if (filter === 'failed' && !r.attempts.some(a => a.outcome === 'failed')) return false
    if (filter === 'local' && r.retention === 'Retained') return false
    if (filter === 'cloud' && r.retention !== 'Retained') return false
    return [r.title, r.service, r.id, r.confirmed_cause, r.feedback, ...r.dependencies, ...r.attempts.map(a => a.label)]
      .join(' ').toLowerCase().includes(query.trim().toLowerCase())
  })

  useEffect(() => {
    if (item && currentId === item.id) view.current?.focus({ preventScroll: true })
  }, [item?.id, currentId])

  if (!item) {
    const open = state.incidents.find(r => !r.verified)
    return <section className="panel mem-empty">
      <Network size={27}/>
      <h2>No verified recoveries yet</h2>
      <p className="muted">Resolve a simulation and verify its outcome to inspect the service, cause and recovery actions.</p>
      <div className="mem-controls">
        {open && <button className="btn small" onClick={() => navigate('room', open.id)}>Review {open.id}</button>}
        <button className="btn primary small" onClick={() => navigate('simulator')}>Open simulator</button>
      </div>
    </section>
  }
  return <div className="mem-page" ref={view} tabIndex={-1}>
    <div className="mem-stats">
      <span><Database size={15}/> Verified in SQLite <b>{records.length}</b></span>
      <span><Cloud size={15}/> Hindsight retained <b>{cloudCount}</b></span>
      <span><GitFork size={15}/> Hindsight facts cited <b>{factCount}</b></span>
      <span className="mono muted">{state.settings.org} / {state.settings.environment}</span>
    </div>
    <div className="mem-grid">
      <MemoryMap key={item.id} item={item} links={relationships(item, state.incidents)} navigate={navigate}/>
      <Inspector key={'detail-' + item.id} item={item} {...props}/>
    </div>
    <section className="panel mem-history">
      <div className="mem-row mem-head">
        <h2><Layers size={16}/> Recovery history</h2>
        <div className="mem-controls">
          <label><Search size={14}/><input type="search" placeholder="Search recoveries" aria-label="Search recoveries"
            value={query} onChange={e => setQuery(e.target.value)}/></label>
          <select aria-label="Filter recovery history" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="all">All recoveries</option>
            <option value="failed">With failures</option>
            <option value="cloud">Hindsight retained</option>
            <option value="local">Not retained</option>
          </select>
        </div>
      </div>
      {shown.length === 0 && <p className="muted mem-pad" role="status">No recoveries match this search and filter.</p>}
      {shown.map(r => <button className="mem-record" aria-pressed={item.id === r.id} key={r.id}
        onClick={() => {
          navigate('memory', r.id)
          view.current?.scrollIntoView({ block: 'start' })
        }}>
        <span className="mono">{item.id === r.id && <Check size={14}/>} {r.id}</span>
        <span><strong>{r.service}</strong><small>{r.confirmed_cause}</small></span>
        <span>{r.retention === 'Retained' ? 'Hindsight' : r.retention}</span>
        <span>{r.verified_at ? timestamp(r.verified_at) : 'Time unavailable'}</span>
        <ChevronRight size={14}/>
      </button>)}
    </section>
  </div>
}
