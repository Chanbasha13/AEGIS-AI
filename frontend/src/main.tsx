import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Activity, ArrowUpRight, Boxes, ChartNoAxesCombined, ChevronRight, CircleAlert, Command, FlaskConical, LayoutDashboard, LoaderCircle, Menu, Network, Settings2, X } from 'lucide-react'
import './style.css'
import './instruments.css'
import './station.css'
import type { Incident, PageProps, State } from './types'
import { Mode } from './CloudStatus'
import { Home, Brand } from './Home'
import { CommandCenter, Settings, Simulator } from './Console'

const Room = lazy(() => import('./Room'))
const Memory = lazy(() => import('./Memory'))
const Lab = lazy(() => import('./Insights').then(m => ({default:m.Lab})))
const Reports = lazy(() => import('./Insights').then(m => ({default:m.Reports})))

const pages = [
  ['dashboard','Command center',LayoutDashboard,CommandCenter],
  ['room','Live incident room',Activity,Room],
  ['memory','Memory explorer',Network,Memory],
  ['lab','Learning laboratory',FlaskConical,Lab],
  ['simulator','Incident simulator',Boxes,Simulator],
  ['reports','Reports & analytics',ChartNoAxesCombined,Reports],
  ['settings','Settings',Settings2,Settings]
] as const
function navigate(page:string,id?:string) {
  location.hash = page === 'home' ? '' : page + (id ? '/' + id : '')
}
function preference(key:string,initial:boolean) {
  const saved = localStorage.getItem(key)
  return saved === null ? initial : saved === 'true'
}

async function api<T>(path:string, body?:object):Promise<T> {
  const response=await fetch('/api/'+path, body ? {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  } : {})
  const result=await response.json()
  if(!response.ok) throw Error(typeof result.detail==='string' ? result.detail : 'Check your inputs and try again.')
  return result
}

function App() {
  const [hash,setHash]=useState(location.hash)
  const [page,id]=hash.slice(1).split('/')
  const [state,setState]=useState<State|null>(null)
  const [incident,setIncident]=useState<Incident|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [networkError,setNetworkError]=useState(false)
  const [drawer,setDrawer]=useState(false)
  const menuButton=useRef<HTMLButtonElement>(null)
  const [memory,setMemory]=useState(()=>preference('memory',true))
  const active=state?.incidents.filter(i=>i.status==='Active')??[]
  const selected=id || (['lab','room'].includes(page) ? (active[0]??state?.incidents.find(i=>!i.verified)??state?.incidents[0])?.id : undefined)
  useEffect(()=>{
    if(selected&&!id&&['room','lab'].includes(page)){
      history.replaceState(null,'','#'+page+'/'+selected)
      setHash(location.hash)
    }
  },[selected,id,page])
  const snapshot=state?.incidents.find(i=>i.id===selected)
  const current=selected===incident?.id ? incident : null
  const selectedRef=useRef(selected)
  selectedRef.current=selected
  const acceptDetail=useCallback((next:Incident)=>{
    if(next.id!==selectedRef.current)return
    setIncident(prev=>prev?.id===next.id && prev.version>next.version ? prev : next)
  },[])
  const revision=useRef(0)
  const refresh=useCallback(async()=>{
    const request=++revision.current
    try {
      const next=await api<State>('state')
      if(request===revision.current){setState(next);setNetworkError(false)}
    }catch {if(request===revision.current)setNetworkError(true)}
  },[])
  useEffect(()=>{
    document.documentElement.dataset.motion=localStorage.getItem('motion')||'system'
    document.documentElement.dataset.theme=localStorage.getItem('theme')||'dark'
    const route=()=>{
      const update=()=>{setDrawer(false);setHash(location.hash);if(!['#cases','#process'].includes(location.hash))window.scrollTo(0,0)}
      if(document.startViewTransition&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&document.documentElement.dataset.motion!=='reduce'&&location.hash==='#dashboard') document.startViewTransition(update)
      else update()
    }
    addEventListener('hashchange',route)
    refresh()
    const timer=setInterval(()=>{if(!document.hidden)refresh()},5000)
    return ()=>{removeEventListener('hashchange',route);clearInterval(timer)}
  },[refresh])
  function closeDrawer(){
    setDrawer(false)
    menuButton.current?.focus({preventScroll:true})
  }
  useEffect(()=>{
    if(!drawer)return
    document.querySelector<HTMLElement>('#navigation [aria-current="page"]')?.focus()
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')closeDrawer()}
    addEventListener('keydown',key)
    return ()=>removeEventListener('keydown',key)
  },[drawer])
  useEffect(()=>{localStorage.setItem('memory',String(memory))},[memory])
  useEffect(()=>{
    let ignore=false
    if(selected && /^INC-[A-F0-9]{8}$/.test(selected)){
      api<Incident>('incidents/'+selected).then(i=>{if(!ignore)acceptDetail(i)})
        .catch(()=>{if(!ignore)setError('Unable to open this incident. Choose one from the history.')})
    }
    return ()=>{ignore=true}
  },[selected,hash,snapshot?.version,acceptDetail])
  async function post<T=Incident>(path:string,body:object={}):Promise<T|null>{
    if(busy)return null
    setBusy(true);setError('')
    try{
      const data=await api<T>(path,body)
      if(data && typeof data==='object' && 'version' in data)acceptDetail(data as unknown as Incident)
      if(path==='reset')setIncident(null)
      await refresh()
      return data
    }catch(e){
      setError(e instanceof Error?e.message:'Request failed. Please try again.')
      void refresh()
      if(current)api<Incident>('incidents/'+current.id).then(acceptDetail).catch(()=>{})
      return null
    }finally{setBusy(false)}
  }
  const notice=(networkError||error) && <div className="toast" role="alert"><CircleAlert size={18}/>{networkError?'API unavailable. Check the local server.':error}
    {networkError?<button className="btn small" onClick={refresh}>Retry</button>:<button aria-label="Dismiss" onClick={()=>setError('')}><X size={17}/></button>}</div>
  const loading=<div role="status" className="loading"><LoaderCircle className="spin" size={20}/> Loading workspace</div>
  if(!state)return <>{notice}{!networkError&&loading}</>
  const props:PageProps={state,current,busy,memory,setMemory,navigate,post}
  const entry=pages.find(([key])=>key===page)
  if(!entry)return <>{notice}<Home {...props}/></>
  const [,title,,Page]=entry
  const select=page==='room'||page==='lab'
  const missing=select&&!state.incidents.some(i=>i.id===selected)
  return <div className="shell" data-page={page}>
    {notice}
    <a className="skip" href="#main" onClick={e=>{e.preventDefault();document.getElementById('main')?.focus()}}>Skip navigation</a>
    {busy&&<div className="working" role="status"><LoaderCircle className="spin" size={16}/>Processing simulation</div>}
    {drawer&&<button aria-label="Close navigation" className="scrim" onClick={closeDrawer}/>}
    <aside id="navigation" className={drawer?'open':''}>
      <Brand/>
      <div className="environment"><Command size={17}/><div><strong>{state.settings.org}</strong><span>{state.settings.environment}</span></div></div>
      <nav aria-label="Workspace">
        {pages.map(([key,label,Icon],index)=><div key={key}>
          {[0,2,4].includes(index)&&<div className="eyebrow">{index===0?'Operations':index===2?'Intelligence':'Workspace'}</div>}
          <a aria-label={label} title={label} href={'#'+key} aria-current={key===page?'page':undefined} onClick={drawer?closeDrawer:undefined}>
            <Icon size={17}/><span className="nav-name">{label}</span><span className="nav-short" aria-hidden="true">{['Hall','Incidents','Memory','Lab','Simulator','Reports','Settings'][index]}</span>{key==='room'&&!!active.length&&<b>{active.length}</b>}
          </a>
        </div>)}
      </nav>
      <footer><div><span className="dot"/> Simulation only</div>
      <a href="#"><ArrowUpRight size={15}/> Product overview</a></footer>
    </aside>
    <div className="workspace">
      <header className="bar">
        <button ref={menuButton} className="hamburger" aria-label="Open navigation" aria-controls="navigation" aria-expanded={drawer} onClick={()=>setDrawer(true)}><Menu size={20}/></button>
        <span>AEGIS AI</span><ChevronRight size={15}/><b>{state.settings.org} / {state.settings.environment}</b>
        <div className="live mono"><span className="session-label">Server session</span><Mode state={state}/></div>
      </header>
      <main id="main" tabIndex={-1} className="content">
        <div className="heading"><h1>{title}</h1>
        {select && state.incidents.length>0?
          <select aria-label="Select incident" value={selected} onChange={e=>navigate(page,e.target.value)}>
            {state.incidents.map(i=><option key={i.id} value={i.id}>{i.id} · {i.service} · {i.status}</option>)}
          </select>
          :page==='dashboard'&&<button className="btn primary" onClick={()=>navigate('simulator')}><Boxes size={17}/>Simulate incident</button>}
        </div>
        <Suspense fallback={loading}>
          {missing?<div className="panel empty"><Activity size={36}/><h2>No incident selected</h2>
            <p className="muted">Start a controlled failure to inspect logs and compare recovery plans.</p>
            <button className="btn primary" onClick={()=>navigate('simulator')}>Open simulator</button></div>
            :select&&!current?loading:<Page {...props}/>}
        </Suspense>
      </main>
    </div>
  </div>
}

createRoot(document.getElementById('root')!).render(<App/>)
