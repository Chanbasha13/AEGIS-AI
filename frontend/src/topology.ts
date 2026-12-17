import type { State, Summary } from './types'

// Physical placement is schematic. Edges between services come from the simulator.
const rows = [
  ['zone-link','inventory-db','config-store','index-store','service-registry','schedule-cache','scheduling-db'],
  ['inventory-api','catalog-api','search-index','','api-gateway','edge-balancer','appointment-api'],
  ['journal-volume','audit-store','report-worker','orders-db','checkout-api','payment-service','ledger-db'],
  ['','object-store','order-queue','order-worker','probe-station','payment-adapter','']
]
export const sites=rows.flatMap((row,r)=>row.map((id,c)=>({
  id, x:(c-3)*2.55, z:(r-1.5)*3.1, code:String.fromCharCode(65+r)+(c+1),
  type:id.endsWith('-db')?'Database cluster':id==='probe-station'?'Health monitoring':
    id==='edge-balancer'?'Load balancer':id==='api-gateway'?'API gateway':
    id==='appointment-api'?'Hospital scheduling':id==='payment-service'?'Bank payments':
    id.includes('store')||id.includes('volume')?'Storage rack':'Application rack'
}))).filter(n=>n.id)
export type Site=typeof sites[number]
export type Link={from:string;to:string}
export function connections(state:State):Link[]{
  return [...state.services.flatMap(s=>s.dependencies.map(to=>({from:s.name,to}))),
    {from:'edge-balancer',to:'api-gateway'}]
}

// Reverse traversal estimates exposure, never upgrades a dependency to an observed outage.
export function affected(links:Link[],initial:string[],hops=Infinity){
  const risk=new Set<string>()
  let level=initial
  for(let i=0;level.length && i<hops;i++){
    const next=links.filter(l=>level.includes(l.to)&&!risk.has(l.from)&&!initial.includes(l.from)).map(l=>l.from)
    next.forEach(name=>risk.add(name))
    level=next
  }
  return [...risk]
}
export type Frame={selected:string;observed:string[];down:string[];risk:string[];links:Link[];trace:boolean}
export function signal(f:Frame,id:string){
  return f.down.includes(id)?'fault':f.risk.includes(id)?'risk':f.selected===id?'focus':'normal'
}
export function wire(f:Frame,l:Link){
  if(f.down.includes(l.to)||f.down.includes(l.from)&&l.from==='checkout-api'&&l.to==='orders-db')return 'fault'
  if(f.risk.includes(l.to)&&f.risk.includes(l.from))return 'risk'
  if(f.selected===l.from||f.selected===l.to)return 'focus'
  return 'normal'
}
export const palette={fault:'#ff746c',risk:'#f6b94f',focus:'#7cfff0',normal:'#668698'}
export function replay(record:Summary,index:number){
  const history=record.timeline.slice(0,index+1)
  const restored=history.some(event=>event.phase==='restored'||event.message.startsWith('Health probes normal.'))
  return {down:!restored,metrics:restored?record.recovery:record.metrics,event:history.at(-1)}
}
