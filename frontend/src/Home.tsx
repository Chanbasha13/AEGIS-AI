import Twin from './Twin'
import { ArrowRight, ChevronRight, SlidersHorizontal } from 'lucide-react'
import { Mode } from './CloudStatus'
import type { PageProps } from './types'

function Mark(){
  return <svg width="36" height="40" viewBox="0 0 40 44" fill="none" aria-hidden="true">
    <path d="M20 2 37 8v12c0 10-8 17-17 22C11 37 3 30 3 20V8Z" stroke="currentColor" strokeWidth="2.7" strokeLinejoin="round"/>
    <path d="m9 27 11-18 11 18h-5.4L20 17.5 14.4 27Z" fill="currentColor"/>
    <path d="m16 28 4-6.5 4 6.5-4 5Z" fill="currentColor"/>
  </svg>
}
export function Brand(){
  return <a className="brand" href="#" aria-label="AEGIS AI home"><Mark/><span>AEGIS <em>AI</em></span></a>
}
export function Home({navigate,state}:PageProps){
  return <div className="home">
    <header className="entry-header">
      <Brand/>
      <span className="entry-section">Incident response simulator</span>
      <nav aria-label="Introduction">
        <a href="#process">How it learns</a>
        <a href="#cases">Use cases</a>
      </nav>
      <button className="btn primary" onClick={()=>navigate('dashboard')}>Launch dashboard <ArrowRight size={17}/></button>
    </header>
    <main>
      <section className="hero">
        <div className="entry-title">
          <h1>Data hall <span>01</span></h1>
          <span className="entry-scope mono">{state.settings.org} / {state.settings.environment}</span>
          <Mode state={state}/>
        </div>
        <Twin state={state} navigate={navigate} view="preview"/>
      </section>
      <section className="entry-guide" id="process">
        <div>
          <span className="eyebrow">How it learns</span>
          <h2>Every failure makes the system smarter.</h2>
          <p>AEGIS flags actions that failed on similar incidents. A recovery can guide the next investigation once the probes are healthy and an engineer verifies the outcome.</p>
          <p>Offline analysis uses SQLite. In cloud mode, check the Hindsight fact ID and the original Groq ranking in the incident record.</p>
          <button className="inline-link" onClick={()=>navigate('lab')}>Open learning laboratory <ArrowRight size={15}/></button>
        </div>
        <div id="cases">
          <span className="eyebrow">Use cases / Synthetic workloads</span>
          {['payment','hospital','deployment'].map(key=>{
            const item=state.scenarios.find(s=>s.key===key)!
            return <button className="case-link" key={key} onClick={()=>navigate('simulator',key)}>
              <span><b>{item.title}</b><small>{item.description}</small></span><ChevronRight size={16}/>
            </button>
          })}
        </div>
      </section>
    </main>
    <footer><span>AEGIS AI · Self-Learning Critical Infrastructure Incident Response Agent</span>
      <a href="#settings"><SlidersHorizontal size={15}/> Display settings</a></footer>
  </div>
}
