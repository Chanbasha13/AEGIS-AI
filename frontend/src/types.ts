export type Metrics = { cpu: number; memory: number; network: number; latency: number; error_rate: number; disk: number }
export type Scenario = { key:string; title:string; description:string; service:string; dependencies:string[] }
export type Evidence = { id:string; source:string; fact_id:string|null; text:string; cause:string; similarity:number; matched:string[]; differences:string[]; failed:string[]; successful:string[] }
export type Recommendation = { id:string; label:string; cause:string; diagnostic:string; reason:string; caution:boolean; failed:string[]; successful:string[] }
export type Origin = 'offline'|'live'|'degraded'|'mixed'
export type Plan = { mode:Origin; stale?:boolean; latency_ms?:number; model_order?:string[]; memory:boolean; source:string; engine:string; explanation:string; excluded?:string[]; evidence:Evidence[]; recommendations:Recommendation[]; notices:string[]; summary:string }
export type Score = { correct:boolean; rank:number; repeated_failure:boolean; evidence:number; attempts:number }
export type Scores = { baseline:Score; enabled:Score }
export type Comparison = { mode:Origin; baseline:Plan; enabled:Plan; comparable:boolean; scores:Scores }
export type Summary = {
 version:number; metrics:Metrics; recovery:Metrics|null; comparison_mode:Origin|null; analysis_mode:Origin; stale:boolean;
 id:string; created:string; title:string; service:string; severity:string; status:'Active'|'Recovered'|'Verified'; scenario:string; verified:boolean; feedback:string; dependencies:string[];
 retention:string; duration:number|null; confirmed_cause:string|null; attempts:{id:string;label:string;outcome:string}[];
 timeline:{at:string;message:string;phase?:string}[]; verified_at:string|null; evidence:Evidence[]; scores:Scores|null
}
export type Incident = Omit<Summary,'scores'|'evidence'|'comparison_mode'|'analysis_mode'|'stale'> & {
 analysis:Plan; comparison:Comparison|null; logs:string[]; symptoms:string[]; environment:string
}
export type State = {
 runtime:{mode:string; strict:boolean; usage:Record<string,number>; last:Record<string,{at:string;ms:number;ok:boolean}>}
 incidents:Summary[]; scenarios:Scenario[]; series:(Metrics & {time:number})[];
 services:{metrics:Metrics;name:string;key:string;dependencies:string[];incident:string|null}[];
 recurring:{service:string;cause:string;count:number}[];
 settings:{org:string;environment:string;bank:string;cloud:boolean;groq:boolean;hindsight:boolean;model:string;shared_demo:boolean}
}
export type PageProps = {
 state:State; current:Incident|null; busy:boolean; memory:boolean; setMemory:(b:boolean)=>void;
 navigate:(page:string,id?:string)=>void;
 post:<T=Incident>(path:string,body?:object)=>Promise<T|null>;
}
