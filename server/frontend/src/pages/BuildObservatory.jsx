import { useMemo, useState } from 'react';
import { deriveSnapshot } from '@/features/observatory/status';
import DependencyDiagram from '@/features/observatory/DependencyDiagram';
import { useT } from '@/i18n/useT';

const palette = { PASS:'#57e7ae', OPEN:'#e7bd69', BLOCKED:'#f18484', FAIL:'#f18484', UNKNOWN:'#8996a9', NOT_STARTED:'#657183', PROVISIONAL:'#e7bd69', AUDIT_ONLY:'#8996a9', SUPERSEDED:'#657183' };
const sample = {sha:null,components:[],edges:[]};
// The reasons features/observatory/status.js writes, by catalogue key. A reason
// this map does not know is shown as written.
const REASON_KEY = {
  'Malformed JSON snapshot': 'observatory.reason.malformed',
  'Snapshot absent or invalid': 'observatory.reason.invalid',
  'Duplicate or invalid component identifiers': 'observatory.reason.ids',
  'Orphan or duplicate dependency edges': 'observatory.reason.orphan',
  'Missing or stale exact-commit evidence': 'observatory.reason.stale_commit',
  'Missing requirement denominator or gate evidence': 'observatory.reason.denominator',
  'Duplicate requirements or gate identifiers': 'observatory.reason.duplicates',
  'Mandatory gate failed or blocked': 'observatory.reason.gate_failed',
  'Mandatory evidence missing or stale': 'observatory.reason.evidence_stale',
  'Unrecognized mandatory gate result': 'observatory.reason.unrecognized',
  'Mandatory gates not fully passed': 'observatory.reason.not_passed',
  'No mandatory gates declared': 'observatory.reason.no_gates',
  'Unresolved dependency blockers': 'observatory.reason.blockers',
  'All declared mandatory gates passed at source commit': 'observatory.reason.all_passed',
  'Local snapshot is untrusted: gates asserted but authoritative provenance not verified': 'observatory.reason.untrusted',
};
const FILTERS = [['ALL','observatory.filter.all'],['REMAINING','observatory.filter.remaining'],['PASS','observatory.filter.pass']];
export default function BuildObservatory(){
  const { t } = useT();
  const reasonText=(reason)=>(REASON_KEY[reason]?t(REASON_KEY[reason]):reason);
  const [raw,setRaw]=useState('');
  const [selected,setSelected]=useState(null);
  const [filter,setFilter]=useState('ALL');
  const [error,setError]=useState('');
  const data=useMemo(()=>{try{return deriveSnapshot(raw.trim()?JSON.parse(raw):sample)}catch{return {valid:false,components:[],edges:[],reason:'Malformed JSON snapshot'}}},[raw]);
  const rows=data.components.filter(c=>filter==='ALL'||(filter==='REMAINING'?c.derived.state!=='PASS':c.derived.state==='PASS'));
  const active=data.components.find(c=>c.id===selected);
  function loadFile(event) {const file=event.target.files?.[0];if(!file)return;if(file.size>2_000_000){setError('observatory.error.too_large');return;}file.text().then(t=>{setRaw(t);setError('');setSelected(null)}).catch(()=>setError('observatory.error.unreadable'));}
  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8" data-testid="build-observatory">
    <header className="space-y-2"><h1 className="text-3xl font-semibold">{t('observatory.title')}</h1><p className="text-sm text-muted-foreground">{t('observatory.description')}</p></header>
    <section className="rounded-xl border p-4 space-y-3" aria-label={t('observatory.inputs')}>
      <label className="block text-sm font-medium" htmlFor="snapshot-file">{t('observatory.file_label')}</label>
      <input id="snapshot-file" type="file" accept=".json,application/json" onChange={loadFile} className="block w-full text-sm" />
      <p className="text-xs text-muted-foreground">{t('observatory.file_note')}</p>
      {error&&<p role="alert">{t(error)}</p>}
      <p role="status" className="text-sm [overflow-wrap:anywhere]">{data.valid?t('observatory.snapshot',{sha:data.sha,nodes:data.components.length,edges:data.edges.length}):`UNKNOWN — ${reasonText(data.reason)}`}</p>
    </section>
    <section className="space-y-3" aria-label={t('observatory.architecture')}>
      <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold mr-auto">{t('observatory.illumination')}</h2>{FILTERS.map(([id,label])=><button type="button" key={id} onClick={()=>setFilter(id)} aria-pressed={filter===id} className="rounded-lg border px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2">{t(label)}</button>)}</div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
        <div className="min-h-72 rounded-xl p-4" style={{background:'#0b1320'}}><div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{rows.map(c=><button type="button" key={c.id} onClick={()=>setSelected(c.id)} className="rounded-lg border p-4 text-left focus-visible:outline focus-visible:outline-2" style={{color:'#e7edf5',background:c.derived.state==='PASS'?'#153e35':'#1b2635',borderColor:palette[c.derived.state]||palette.UNKNOWN,boxShadow:c.derived.state==='PASS'?'0 0 14px #57e7ae50':'none'}} aria-label={`${c.name}: ${c.derived.state}`}><span className="block font-medium break-words">{c.name}</span><span className="block text-xs mt-2" style={{color:palette[c.derived.state]}}>{c.derived.state}</span></button>)}</div>{!rows.length&&<p className="text-sm" style={{color:'#aab6c7'}}>{t('observatory.none_in_filter')}</p>}</div>
        <aside aria-label={t('observatory.inspector_label')} className="rounded-xl border p-4 space-y-2 break-words"><h3 className="font-semibold">{t('observatory.inspector')}</h3>{active?<><p>{active.name}</p><p className="text-sm">{active.derived.state}: {reasonText(active.derived.reason)}</p><p className="text-xs">{t('observatory.component_id',{id:active.id})}</p><p className="text-xs">{t('observatory.source_sha',{sha:active.source_sha||'UNKNOWN'})}</p><h4 className="text-sm font-medium">{t('observatory.gates')}</h4><ul className="text-xs space-y-1">{(active.gates||[]).map(g=><li key={g.id}>{g.id}: {g.state} {g.evidence_id?`— ${g.evidence_id}`:`— ${t('observatory.no_evidence')}`}</li>)}</ul></>:<p className="text-sm text-muted-foreground">{t('observatory.select_hint')}</p>}</aside>
      </div>
    </section>
    <section className="rounded-xl border p-4 space-y-3" aria-label={t('observatory.topology')}>
      <h2 className="font-semibold">{t('observatory.topology')}</h2>
      <DependencyDiagram components={data.components} edges={data.edges} selected={selected} />
      <p className="text-xs text-muted-foreground">{t('observatory.topology_note')}</p>
      <ul className="grid gap-2 sm:grid-cols-2">{data.edges.map(edge=><li key={edge.id} className="rounded-lg border px-3 py-2 text-sm"><span className="font-medium">{data.components.find(c=>c.id===edge.source)?.name}</span><span className="px-2"><span aria-hidden="true">→</span><span className="sr-only">{t('observatory.depends_on')}</span></span><span className="font-medium">{data.components.find(c=>c.id===edge.target)?.name}</span><span className="block text-xs text-muted-foreground">{edge.relationship_type||'UNVERIFIED_RELATIONSHIP'} · {t('observatory.not_certified')}</span></li>)}</ul>
      {data.edges.length===0&&<p className="text-sm text-muted-foreground">{t('observatory.no_edges')}</p>}
    </section>
    <p className="text-xs text-muted-foreground">{t('observatory.scope_note')}</p>
  </main>;
}
