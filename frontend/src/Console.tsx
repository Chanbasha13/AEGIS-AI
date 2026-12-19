import Twin from './Twin'
import {useEffect, useState} from 'react'
import {Activity, ArrowRight, Boxes, BrainCircuit, ChevronRight, CircleCheck, Clock, Cloud, Cpu, CreditCard, Database, HardDrive, HeartPulse, MemoryStick, Network, Play, Radio, Rocket, Server, ShieldCheck, TriangleAlert, Wifi} from 'lucide-react'
import type {PageProps} from './types'
import { ProviderActivity } from './CloudStatus'
import './console.css'

const icons = [Database,Cpu,MemoryStick,HardDrive,Network,Wifi,Server,Rocket,CreditCard,HeartPulse]
const time=(iso:string)=>new Date(iso).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'})

function Spark({values,color}:{values:number[],color:string}) {
  const min=Math.min(...values)*.94
  const range=Math.max(...values)*1.06-min || 1
  const points=values.map((v,i)=>(i*150/(values.length-1))+','+(38-34*(v-min)/range)).join(' ')
  return <svg viewBox="0 0 150 42" preserveAspectRatio="none" aria-hidden="true" className="spark">
    <polygon points={'0,42 '+points+' 150,42'} fill={color} opacity=".08"/>
    <polyline points={points} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round"/>
  </svg>
}

export function CommandCenter({state,navigate}:PageProps) {
  const {incidents,services,series}=state
  const active=incidents.filter(i=>i.status==='Active')
  const open=incidents.filter(i=>!i.verified)
  const verified=incidents.filter(i=>i.verified)
  const events=incidents.flatMap(i=>i.timeline.map(e=>({...e,id:i.id}))).sort((a,b)=>b.at.localeCompare(a.at))
  const metrics=[['cpu','CPU load','%',Cpu,'var(--accent)'],['memory','Memory','%',MemoryStick,'var(--blue)'],['network','Throughput','Mbps',Wifi,'var(--purple)']] as const
  const healthy=services.filter(s=>!s.incident).length
  const level=['P1','P2','P3'].map((name,i)=>({name,total:active.filter(item=>item.severity===name).length,color:['var(--red)','var(--amber)','var(--blue)'][i]}))
  return <div className="dash">
    <div className="tiles">
      <section className="panel metric"><div><ShieldCheck size={17}/>Healthy services</div>
        <strong>{healthy}<small> / {services.length}</small></strong>
        <div className="segments">{services.map(s=><i key={s.key} className={s.incident?'down':''}/>)}</div>
      </section>
      {metrics.map(([k,label,unit,Icon,color])=><section className="panel metric" key={k}><div><Icon size={17}/>{label}</div>
        <strong>{Math.round(series[series.length-1][k])}<small> {unit}</small></strong>
        <Spark values={series.map(s=>s[k])} color={color}/>
      </section>)}
    </div>
    <Twin state={state} navigate={navigate} view="console"/>
    <div className="dash-grid">
      <section className="panel queue">
        <div className="panel-title"><h2><Activity size={18}/>Incident queue</h2><span className="pill">{active.length} active</span></div>
        <div className="severity">{level.map(s=><span key={s.name}><i style={{background:s.color}}/>{s.name}<b>{s.total}</b></span>)}</div>
        <div className="queue-list">
          {!open.length?<div className="all-clear"><CircleCheck size={32}/><h3>All services healthy</h3><p>No incidents awaiting response.</p></div>
          :open.map(i=><button key={i.id} onClick={()=>navigate('room',i.id)}>
            <span className={'pill '+i.severity}>{i.severity}</span><div><b>{i.title}</b><small>{i.status} · {i.service}</small></div><ChevronRight size={16}/>
          </button>)}
        </div>
        <button className="inline-link" onClick={()=>navigate('reports')}>View incident history<ArrowRight size={14}/></button>
      </section>
      <section className="panel pad">
        <div className="panel-title"><h2><Clock size={17}/>Recent activity</h2></div>
        {!events.length && <p className="muted">Your first simulated incident will start the activity log.</p>}
        {events.slice(0,5).map((e,i)=><button className="activity" key={i} onClick={()=>navigate('room',e.id)}>
          <span className="mono">{time(e.at)}</span>{e.message}</button>)}
      </section>
      <section className="panel pad">
        <div className="panel-title"><h2><BrainCircuit size={18}/>Learning history</h2></div>
        {[['Verified cases',verified.length],['Hindsight acknowledgements',verified.filter(i=>i.retention==='Retained').length],
          ['Incidents with evidence',incidents.filter(i=>i.evidence.length>0).length],['Recurring risks',state.recurring.length]].map(([label,n])=><div className="stat-line" key={label}>{label}<b>{n}</b></div>)}
        <button className="inline-link" onClick={()=>navigate('memory')}>Explore memory<ArrowRight size={14}/></button>
      </section>
    </div>
  </div>
}

export function Simulator({state,navigate,post,busy,memory,setMemory}:PageProps){
  const routeKey=location.hash.split('/')[1]
  const [key,setKey]=useState(routeKey)
  const [scenarioRevision,setScenarioRevision]=useState(0)
  const [requestsOnly,setRequestsOnly]=useState(false)
  const choice=state.scenarios.find(s=>s.key===key)||state.scenarios[0]
  useEffect(()=>{setKey(routeKey)},[routeKey])
  function selectScenario(value:string){
    // A dependency can be in focus even when this fault is already selected.
    if(value===choice.key)setScenarioRevision(n=>n+1)
    else setKey(value)
  }
  async function launch(){
    const incident=await post('incidents',{scenario:choice.key,memory,workload:choice.key==='database'&&requestsOnly?'requests-only':'mixed'})
    if(incident)navigate('room',incident.id)
  }
  return <div className="sim">
    <div className="sim-catalog" style={{minWidth:0}}>
      <Twin state={state} navigate={navigate} view="sandbox" scenario={choice.key} scenarioRevision={scenarioRevision} onScenario={setKey}/>
      <div className="scenario-grid">
      {state.scenarios.map((s,i)=>{
        const Icon=icons[i]||Boxes
        return <button className="panel" key={s.key} aria-pressed={choice.key===s.key} onClick={()=>selectScenario(s.key)}>
          <div><Icon size={21}/></div>
          <b>{s.title}</b><small className="mono">{s.service}</small>
        </button>
      })}
    </div>
    </div>
    <div className="panel pad prepare">
      <div className="eyebrow"><Radio size={15}/>Fault preview</div>
      <h2>{choice.title}</h2>
      <label className="toggle">Fault to trigger
        <select aria-label="Fault to trigger" value={choice.key} onChange={e=>setKey(e.target.value)}>
          {state.scenarios.map(s=><option key={s.key} value={s.key}>{s.service}</option>)}
        </select>
      </label><p>{choice.description}</p>
      <div className="sim-deps">{choice.dependencies.map(d=><span className="pill" key={d}>{d}</span>)}</div>
      {choice.key==='database'&&<label className="toggle">Workload
        <select value={requestsOnly?'requests-only':'mixed'} onChange={e=>setRequestsOnly(e.target.value==='requests-only')}>
          <option value="mixed">Requests + batch</option>
          <option value="requests-only">Requests only</option>
        </select>
      </label>}
      <label className="toggle"><input type="checkbox" checked={memory} onChange={e=>setMemory(e.target.checked)}/>Use incident memory</label>
      <p>{memory?state.settings.cloud?'Cloud recall requested. Check the plan for the actual source.':'Using verified local SQLite history.':'Baseline mode excludes all prior incidents.'}</p>
      <button className="btn primary" disabled={busy} onClick={launch}><Play size={16}/>Trigger incident</button>
      <small><ShieldCheck size={16}/>Isolated simulation. No live infrastructure connection.</small>
    </div>
  </div>
}

export function Settings({state,busy,post,memory,setMemory}:PageProps) {
  const cfg=state.settings
  const [checks,setChecks]=useState<Record<string,string>>({})
  const [quality,setQuality]=useState(localStorage.getItem('quality')||'auto')
  const [reduce,setReduce]=useState(localStorage.getItem('motion')==='reduce')
  const [theme,setTheme]=useState(localStorage.getItem('theme')||'dark')
  const [confirm,setConfirm]=useState('')
  const [message,setMessage]=useState('')
  return <div className="settings-grid">
    <section className="panel pad"><h2><Cloud size={19}/>Provider connectivity</h2>
      <p>Cloud requests are {cfg.cloud?'enabled':'off'}. Credentials stay on the local server.</p>
      {(['hindsight','groq'] as const).map(p=><div className="stat-line" key={p}><b>{p==='groq'?'Groq':'Hindsight'}</b>
        <span>{checks[p]|| (cfg[p]?'Key present · untested':'No key configured')}</span></div>)}
      <p className="mono">{cfg.model}</p>
      <button disabled={busy} className="btn" onClick={async()=>{const result=await post<Record<string,string>>('check');if(result)setChecks(result)}}>Check connections</button>
      {cfg.shared_demo
        ? <p>This shared demo uses synthetic incidents and SQLite only. History can disappear when the service sleeps or restarts.</p>
        : <p>To connect, add keys from <a href="https://ui.hindsight.ai/" target="_blank" rel="noreferrer">Hindsight</a> and <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">Groq</a> to .env. Only enable cloud access on the server after verifying free-only access for both services.</p>}
    </section>
    <section className="panel pad"><h2><BrainCircuit size={19}/>Memory & simulation</h2>
      <p>{cfg.org} / {cfg.environment}</p><p className="mono">{cfg.bank}</p>
      <label className="toggle"><input type="checkbox" checked={memory} onChange={e=>setMemory(e.target.checked)}/>Use memory for new incidents</label>
      <p>Verification records outcomes even when the initial analysis has memory off.</p>
      <label className="toggle">Rendering quality<select value={quality} onChange={e=>{
        setQuality(e.target.value);localStorage.setItem('quality',e.target.value)
      }}><option value="auto">Adaptive</option><option value="low">Low power</option><option value="high">High · shadows</option><option value="map">2D map</option></select></label>
      <label className="toggle"><input type="checkbox" checked={reduce} onChange={e=>{
        setReduce(e.target.checked)
        const value=e.target.checked?'reduce':'system'
        document.documentElement.dataset.motion=value
        localStorage.setItem('motion',value)
      }}/>Reduce motion</label>
      <p>System motion preferences always apply. Historical replay starts only when you press play.</p>
      <label className="toggle">Console theme<select value={theme} onChange={e=>{
        const value=e.target.value;setTheme(value);document.documentElement.dataset.theme=value;localStorage.setItem('theme',value)
      }}><option value="dark">Dark</option><option value="light">Light</option></select></label>
    </section>
    <ProviderActivity state={state}/>
    <section className="panel pad reset"><h2><TriangleAlert size={19}/>Reset local simulation</h2>
      <p>Remove all {state.incidents.length} local incidents and comparisons in this environment. {cfg.shared_demo?'This clears history for everyone using the demo.':'Cloud memories remain, but lose their local evidence links.'} This cannot be undone.</p>
      <label>Type RESET to confirm<input aria-label="Reset confirmation" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>
      <button className="btn" disabled={busy||confirm!=='RESET'||!state.incidents.length} onClick={async()=>{
        const r=await post<{cleared:number}>('reset',{confirm});if(r){setMessage('Cleared '+r.cleared+' local records.');setConfirm('')}
      }}>Clear local history</button><p role="status">{message}</p>
    </section>
  </div>
}
