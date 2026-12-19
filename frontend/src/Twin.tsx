import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Box, Crosshair, Focus, Minus, Pause, Play, Plus, RotateCcw, RotateCw } from 'lucide-react'
import type { PageProps, Summary } from './types'
import { affected, connections, palette, replay, signal, sites, wire, type Frame } from './topology'
import type { CameraMove, Renderer, View } from './rackScene'
import './twin.css'

type Props=Pick<PageProps,'state'|'navigate'> & {
  view:'preview'|'console'|'room'|'sandbox'
  incidentId?:string
  scenario?:string
  scenarioRevision?:number
  onScenario?:(key:string)=>void
}
const controls=[
  ['left','Rotate left',RotateCcw],['right','Rotate right',RotateCw],
  ['out','Zoom out',Minus],['in','Zoom in',Plus],['focus','Frame selected rack',Focus],['reset','Reset camera',Crosshair]
] as const

function MapView({frame,select}:{frame:Frame;select:(id:string)=>void}){
  const byName=new Map(sites.map(s=>[s.id,s]))
  return <div className="floor-map" aria-label="2D equipment map">
    <svg viewBox="-9 -6 18 12" preserveAspectRatio="none" aria-hidden="true">
      {frame.links.map(link=>{
        const a=byName.get(link.from),b=byName.get(link.to),kind=wire(frame,link)
        if(!a||!b||(frame.trace&&kind==='normal'))return null
        return <path key={link.from+link.to} d={'M'+a.x+' '+a.z+'L'+b.x+' '+b.z} stroke={palette[kind]} strokeWidth={kind==='normal'?.035:.09}/>
      })}
    </svg>
    {sites.map(n=><button key={n.id} style={{left:(n.x/18+.5)*100+'%',top:(n.z/12+.5)*100+'%'}}
      className={signal(frame,n.id)} title={n.id} aria-pressed={frame.selected===n.id} aria-label={'Inspect '+n.id}
      onClick={()=>select(n.id)}>{n.code}</button>)}
  </div>
}

function Viewport({frame,select,view,inspect}:{frame:Frame;select:(id:string)=>void;view:Props['view'];inspect:number}){
  const start:View=view==='preview'?'aisle':view==='room'?'inspect':'orbit'
  const [mode,setMode]=useState<View>(start)
  const quality=localStorage.getItem('quality')||'auto'
  const [flat,setFlat]=useState(quality==='map')
  const [unsupported,setUnsupported]=useState(false)
  const [ready,setReady]=useState(false)
  const canvas=useRef<HTMLCanvasElement>(null)
  const scene=useRef<Renderer|null>(null)
  const callback=useRef(select), latest=useRef(frame)
  const requested=useRef(inspect)
  callback.current=select;latest.current=frame
  useEffect(()=>{
    if(flat)return
    let gone=false
    function fallback(){if(!gone){setFlat(true);setUnsupported(true)}}
    import('./rackScene').then(({mount})=>{
      if(gone||!canvas.current)return
      scene.current=mount(canvas.current,quality,id=>callback.current(id),fallback,start,setMode,view==='preview')
      scene.current.update(latest.current)
      setReady(true)
    }).catch(fallback)
    return ()=>{gone=true;scene.current?.dispose();scene.current=null;setReady(false)}
  },[flat,quality,start,view])
  useEffect(()=>{
    scene.current?.update(frame)
    // An explicit pick can reframe the current service after walking away.
    if(inspect!==requested.current)scene.current?.move('focus')
    requested.current=inspect
  },[frame,inspect])
  function move(op:CameraMove,focus=false){
    scene.current?.move(op)
    if(focus)canvas.current?.focus({preventScroll:true})
  }
  return <div className="floor" data-view={flat?'map':ready?'3d':'loading'}>
    <div className="viewport">
      {flat?<MapView frame={frame} select={select}/>:<>
        <canvas ref={canvas} aria-label="3D infrastructure. Drag to look, scroll or pinch to zoom, tap a rack to inspect. WASD to walk, R and F to change height, Enter to inspect, plus or minus to zoom, Home to reset." tabIndex={0}
          onKeyDown={e=>{
            if(e.ctrlKey||e.metaKey||e.altKey)return
            const op=({ArrowLeft:'left',ArrowRight:'right','+':'in','=':'in','-':'out',Home:'reset'} as Record<string,CameraMove>)[e.key]
            if(op){e.preventDefault();move(op)}
          }}/>
        <span hidden className={'locator mono '+signal(frame,frame.selected)}>{frame.selected}</span>
        {!ready&&<span className="starting mono">Preparing equipment…</span>}
      </>}
    </div>
    <div className="floor-controls">
      {!flat&&<div className="cameras" aria-label="Camera mode">
        {([['aisle','Aisle'],['walk','Walk'],['orbit','Orbit'],['inspect','Inspect']] as const).map(([key,name])=>
          <button key={key} aria-pressed={mode===key} disabled={!ready}
            onClick={e=>move(key==='inspect'?'focus':key,key==='walk'||e.detail>0)}>{name}</button>)}
      </div>}
      <span>{unsupported?'WebGL unavailable':flat?'Select a bay':mode==='walk'?'WASD · R/F height':'Drag · Scroll to zoom'}</span>
      {!flat&&mode==='walk'&&<>
        <button aria-label="Step forward" onClick={e=>move('forward',e.detail>0)}>↑</button>
        <button aria-label="Step back" onClick={e=>move('back',e.detail>0)}>↓</button>
      </>}
      {!flat&&controls.map(([op,label,Icon])=><button key={op} aria-label={label} title={label} disabled={!ready} onClick={e=>move(op,e.detail>0)}><Icon size={15}/></button>)}
      {!unsupported&&<button aria-label={flat?'Use 3D scene':'Use 2D map'} onClick={()=>setFlat(!flat)}>{flat?'3D':'2D'}</button>}
    </div>
  </div>
}

function Playback({record}:{record:Summary}){
  return <option value={record.id}>{record.id} / {record.service}</option>
}
export default function Twin({state,navigate,view,incidentId,scenario,scenarioRevision,onScenario}:Props){
  const {services,incidents}=state
  const [history,setHistory]=useState(incidentId||'')
  const record=incidents.find(i=>i.id===history)
  const [selected,choose]=useState(record?.service||services.find(s=>s.key===scenario||s.incident&&!scenario)?.name||services[0].name)
  const [inspect,refocus]=useState(0)
  const layout=useRef<HTMLDivElement>(null)
  const [playing,play]=useState(false)
  const [cursor,scrub]=useState<number|null>(null)
  const [trace,setTrace]=useState(false)
  const [projection,setProjection]=useState(view==='sandbox'?'failure':'observed')
  const links=connections(state)
  const end=(record?.timeline.length||1)-1
  const index=Math.min(end,cursor??end)
  const snapshot=record?replay(record,index):null
  const preview=view==='preview',sandbox=view==='sandbox'
  const service=services.find(s=>s.name===selected)
  const target=services.find(s=>s.key===scenario)
  const focus=sites.find(n=>n.id===selected)!
  const active=services.filter(s=>s.incident).map(s=>s.name)
  const predicted=projection!=='observed'
  const source=sandbox&&target?target.name:selected
  const down=predicted?(projection==='recovered'?[]:[projection==='database'?'orders-db':source]):
    record?(snapshot?.down?[record.service]:[]):active
  const risk=affected(links,down,record&&!predicted&&index===0?1:Infinity)
  // A projection or unmonitored dependency has no observed health light.
  const observed=predicted?[]:record?[record.service]:services.map(s=>s.name)
  const frame={selected,down,risk,links,trace,observed}
  const inspected=record?record.service===selected?snapshot?.metrics:null:service?.metrics
  const inputs=links.filter(l=>l.from===selected).map(l=>l.to)
  const consumers=links.filter(l=>l.to===selected).map(l=>l.from)
  const similar=incidents.filter(i=>i.verified&&i.service===selected&&i.id!==record?.id&&(!record||(i.verified_at!==null&&i.verified_at<record.created)))
  const historical=similar[0]
  const status=signal(frame,selected)
  const label=status==='fault'?'Degraded':status==='risk'?'At risk':record&&selected===record.service?'Restored':predicted?'Outside fault':record?'No observation':service?'Healthy':'Dependency'
  useEffect(()=>{if(target){choose(target.name);setProjection('failure')}},[target?.key,scenarioRevision])
  useEffect(()=>{
    if(!playing||!record)return
    if(index>=end){play(false);return}
    const timer=setTimeout(()=>scrub(index+1),1300)
    return ()=>clearTimeout(timer)
  },[playing,index,end,record?.id])
  function select(id:string){
    if(id===selected)refocus(n=>n+1)
    choose(id)
    const item=services.find(s=>s.name===id)
    if(item&&onScenario){onScenario(item.key);setProjection('failure')}
  }
  function project(value:string){
    play(false)
    setProjection(value)
    if(value==='database')choose('orders-db')
    else if(target)choose(target.name)
    else if(value==='observed'&&record)choose(record.service)
  }
  function changeHistory(id:string){
    setHistory(id);play(false);scrub(null);setProjection('observed')
    choose(incidents.find(i=>i.id===id)?.service||active[0]||services[0].name)
  }
  return <section className={'panel twin twin-'+view} aria-label="Infrastructure digital twin">
    {!preview&&<div className="twin-title">
      <h2><Box size={17}/>{sandbox?'Scenario model':'Data hall 01'}</h2>
      {view==='console'&&incidents.length>0?<select aria-label="Infrastructure history" value={record?.id||''} onChange={e=>changeHistory(e.target.value)}>
        <option value="">Current simulation</option>
        {incidents.map(i=><Playback key={i.id} record={i}/>)}
      </select>:<span className="eyebrow">{sandbox?'Preview only':record?'Event replay':services.length+' services'}</span>}
    </div>}
    <div className="floor-layout" ref={layout}>
      <Viewport frame={frame} select={select} view={view} inspect={inspect}/>
      <div className="inspection">
        {preview&&<div className="register">
          <div className="register-title"><span>Service directory</span><span>{active.length} active {active.length===1?'fault':'faults'}</span></div>
          {services.map(s=>{
            const site=sites.find(n=>n.id===s.name)!
            return <button key={s.key} aria-pressed={s.name===selected} onClick={e=>{
              select(s.name)
              if(e.detail>0&&matchMedia('(max-width:900px)').matches)layout.current?.scrollIntoView({block:'start'})
            }}>
              <span>{site.code}</span><b>{s.name}</b>
              <i className={'health-pin '+signal(frame,s.name)} aria-label={s.incident?'Degraded':risk.includes(s.name)?'At risk':'Healthy'}/>
            </button>
          })}
          <p className="directory-note">Tap a rack to inspect it. Drag to look around and scroll or pinch to zoom. In Walk mode, use WASD to move and R or F to change height.</p>
        </div>}
        <div className="bay"><span className="mono">{focus.code} / {focus.type}</span><strong className={status}>{label}</strong></div>
        <select aria-label="Inspect equipment" value={selected} onChange={e=>select(e.target.value)}>
          {sites.map(n=><option key={n.id} value={n.id}>{n.id} · {n.code}</option>)}
        </select>
        {inspected&&<div className="probe-data">
          <div className="eyebrow">{record?'Recorded snapshot':'Current sample'}{predicted?' · before preview':''}</div>
          <div className="probe-row">{[['CPU',inspected.cpu+'%'],['Memory',inspected.memory+'%'],['P95',inspected.latency+' ms'],['Errors',inspected.error_rate+'%']].map(([name,value])=><span key={name}>{name}<b>{value}</b></span>)}</div>
        </div>}
        {!inspected&&<p>{selected==='probe-station'?'Health monitoring uses the service probes shown in this view.':'No independent sample for this component.'}</p>}
        {preview&&<div className="entry-actions">
          {service?.incident&&<button className="btn" onClick={()=>navigate('room',service.incident!)}>Investigate <ArrowRight size={15}/></button>}
          <button className="btn" onClick={()=>navigate('simulator',service?.key)}>Try a simulation <ArrowRight size={15}/></button>
        </div>}
        {!preview&&<>
          {[['Depends on',inputs],['Used by',consumers]].map(([title,ids])=>Array.isArray(ids)&&ids.length>0&&<div className="wires" key={String(title)}>
            <span>{title}</span>{ids.map(id=><button key={id} onClick={()=>select(id)} className={signal(frame,id)}>{id}</button>)}
          </div>)}
          <button className="trace" aria-pressed={trace} onClick={()=>setTrace(!trace)}>{trace?'Show all paths':'Isolate selected and affected paths'}</button>
        </>}
        {view==='console'&&service&&<button className="inline-link" onClick={()=>record?navigate('room',record.id):service.incident?navigate('room',service.incident):navigate('simulator',service.key)}>
          {record?'Open replayed incident':service.incident?'Investigate incident':'Simulate failure'}<ArrowRight size={14}/></button>}
      </div>
    </div>
    {!preview&&<div className="twin-foot">
      <div className="scenario-mode">
        <label>{sandbox?'Model':'View'}<select aria-label="Explore outcome" value={projection} onChange={e=>project(e.target.value)}>
          {!sandbox&&<option value="observed">{record?'Recorded events':'Current simulation'}</option>}
          <option value="failure">{sandbox?'Scenario fault':'Selected outage'}</option>
          <option value="database">Orders DB unavailable</option>
          <option value="failed">Recovery fails</option>
          <option value="recovered">Successful recovery</option>
        </select></label>
        <div className="legend"><span className="fault">{down.length} degraded</span><span className="risk">{risk.length} potentially affected</span></div>
      </div>
      {predicted&&<p><b>Hypothetical only.</b> {projection==='failed'?'The fault persists after an ineffective intervention.':projection==='recovered'?'The isolated service recovers and dependent paths clear.':'The model traces dependencies from '+down[0]+'.'} No action runs.{sandbox&&target&&projection!=='failure'&&' Trigger incident always starts the selected '+target.name+' scenario.'}</p>}
      {!!risk.length&&<div className="wires"><span>Potential impact</span>{risk.map(id=><button key={id} className="risk" onClick={()=>select(id)}>{id}</button>)}</div>}
      {record&&snapshot&&!predicted&&<div className="time-track">
        <button className="btn small" aria-label={playing?'Pause replay':'Play replay'} disabled={!end} onClick={()=>{if(index===end)scrub(0);choose(record.service);play(!playing)}}>{playing?<Pause size={13}/>:<Play size={13}/>}</button>
        <input type="range" aria-label="Incident progression" min="0" max={end} value={index} onChange={e=>{play(false);scrub(+e.target.value);choose(record.service)}}/>
        <button className="mono" onClick={()=>{play(false);scrub(null);choose(record.service)}}>Latest</button>
        <p aria-live="polite"><b>{index+1} / {end+1}</b> · {snapshot.event&&new Date(snapshot.event.at).toLocaleTimeString()} · {snapshot.event?.message}</p>
      </div>}
      {historical&&<details><summary>{similar.length} earlier verified {similar.length===1?'recovery':'recoveries'} for {selected}</summary>
        <p>Local history · {historical.id} · {historical.confirmed_cause}</p>
        {historical.attempts.map(a=><p key={a.id}>{a.outcome} · {a.label}</p>)}
        <button className="inline-link" onClick={()=>navigate('memory',historical.id)}>Inspect record <ArrowRight size={13}/></button>
      </details>}
    </div>}
  </section>
}
