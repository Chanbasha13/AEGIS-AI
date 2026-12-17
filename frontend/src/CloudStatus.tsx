import {Cloud,CloudOff,CloudAlert,ShieldCheck} from 'lucide-react'
import type {State} from './types'

export function Mode({state}:{state:State}){
  const {mode}=state.runtime
  const live=mode==='Live cloud mode'
  const offline=mode==='Offline fallback mode'
  const Icon=live?Cloud:offline?CloudOff:CloudAlert
  return <a className={'mode-badge '+(live?'connected':offline?'offline':'pending')} href="#settings"
    title="View current provider activity"><Icon size={15}/>{mode}</a>
}

const names:Record<string,string>={
  hindsight_retain:'Hindsight retain',hindsight_recall:'Hindsight recall',
  hindsight_reflect:'Hindsight reflect',groq_rank:'Groq inference'
}

export function ProviderActivity({state}:{state:State}){
  const {strict,last,usage}=state.runtime
  return <section className="panel pad cloud-activity">
    <h2><ShieldCheck size={19}/>Provider activity</h2>
    <Mode state={state}/>
    <p>{!state.settings.cloud?'Local signal rules and SQLite are active. No cloud calls will run.':
      strict?'Live-only analysis is required. A provider failure stops ranking.':
      'Fallbacks are permitted. Check the engine and source shown on each plan.'}</p>
    <div className="cloud-table">
      {Object.entries(names).map(([key,label])=>{
        const operation=last[key]
        return <div key={key}>
          <strong>{label}</strong>
          {operation?<><span className={operation.ok?'success':'failure'}>{operation.ok?'Succeeded':'Failed'}</span>
            <span>{operation.ms} ms · {new Date(operation.at).toLocaleTimeString()}</span></>:<span>Not run</span>}
          <small>{usage[key+'_calls']??0} calls</small>
        </div>
      })}
    </div>
    <p>Counts cover this server session. Connectivity checks are separate. A successful recall can return zero matches.</p>
    {usage.groq_total_tokens!==undefined&&<p>Groq reported {usage.groq_total_tokens.toLocaleString()} total tokens.</p>}
  </section>
}
