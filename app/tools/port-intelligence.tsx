"use client";
import { useContext, useEffect, useRef, useState } from "react";
import { AppContext, DataTable, ImportBox, Notice, ReportActions, friendly, report, type Report } from "../common";
import { agentRequest } from "../../lib/local-ports";
import { binding, comparableScans, compareScans, listenerTable, readListeners, type ListenerSnapshot } from "../../lib/port-intelligence";
import { csvText } from "../../lib/url-tier2";

export function PortDownloads({item}: {item: Report}) {
  const [busy,setBusy]=useState(false);
  const {notify}=useContext(AppContext);
  const rows=[["CYBERVISION",item.title],["Date",item.date],...Object.entries(item.rows),[],...(item.table||[])];
  function csv(){
    const url=URL.createObjectURL(new Blob([csvText(rows)],{type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a");link.href=url;link.download="cybervision-ports.csv";link.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  async function pdf(){
    setBusy(true);
    try {
      const {jsPDF}=await import("jspdf");const doc=new jsPDF();
      let y=15;doc.setFontSize(10);
      for(const row of rows) {
        const text=row.join(" | ").replace(/[\u0000-\u001f]/g," ");
        for(const line of doc.splitTextToSize(text,180)) {
          if(y>280){doc.addPage();y=15;}
          doc.text(line,15,y);y+=5;
        }
      }
      doc.save("cybervision-ports.pdf");
    }catch(e){notify(friendly(e));}finally{setBusy(false);}
  }
  return <div className="actions"><button onClick={csv}>Download CSV</button><button disabled={busy} onClick={()=>void pdf()}>{busy?"Preparing PDF…":"Download PDF"}</button></div>;
}

export function Listeners({session,connect}: {session?: {code:string;expires:number};connect:()=>void}) {
  const [snapshot,setSnapshot]=useState<ListenerSnapshot>();
  const [source,setSource]=useState("");
  const [item,setItem]=useState<Report>();
  const [authorized,setAuthorized]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [filter,setFilter]=useState("All");
  const [search,setSearch]=useState("");
  const [importing,setImporting]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
  useEffect(()=>{setAuthorized(false);pending.current?.abort();},[session]);
  function show(result: ListenerSnapshot, kind: string){
    setSnapshot(result);setSource(kind);setFilter("All");setSearch("");
    setItem(report("ports", "Local socket inventory",{
      Source:kind, Platform:result.platform, Captured:new Date(result.at).toISOString(),
      Scope:"Account-visible TCP listening / UDP bound sockets", Entries:String(result.rows.length),
      Truncated:result.truncated?"Yes":"No", "All-interface bindings":String(result.rows.filter(r=>binding(r.address)==="All interfaces").length)
    },listenerTable(result.rows)));
  }
  async function refresh(){
    if(!session||session.expires<=Date.now()||!authorized||pending.current)return;
    const c=new AbortController();pending.current=c;setBusy(true);setError("");
    const timer=setTimeout(()=>c.abort(),15000);
    try {
      const response=await agentRequest("listeners",session.code,{authorized:true},c.signal);
      const raw=await response.text();if(raw.length>1024*1024)throw Error("Listener response too large.");
      if(!c.signal.aborted)show(readListeners(JSON.parse(raw)),"Live local agent");
    } catch(e){setError(friendly(e)+" Start the latest agent with --listeners, or import a listener report.");}
    finally{clearTimeout(timer);pending.current=null;setBusy(false);setAuthorized(false);}
  }
  const rows=snapshot?.rows.filter(r=>(filter==="All"||r.protocol===filter||filter==="All interfaces"&&binding(r.address)==="All interfaces")&&
    [r.address,r.port,r.pid,r.process,binding(r.address)].join(" ").toLowerCase().includes(search.toLowerCase()))||[];
  return <section className="panel portIntel">
    <div className="portRow"><h2>Listening services</h2>{snapshot&&<span className="portProtocol">{source}</span>}</div>
    <p>Account-visible TCP listeners and UDP bound sockets. No remote connections.</p>
    <div className="actions">{!session&&<button onClick={connect}>Connect agent</button>}<button onClick={()=>setImporting(v=>!v)}>{importing?"Hide import":"Import listener report"}</button></div>
    <details><summary>Enable listener inventory</summary><p>Install psutil: <code>python -m pip install psutil</code>. Restart the latest agent with <code>--vercel --listeners</code>. If pairing is blocked, use <code>--listener-report</code> and import its JSON output. OS permissions may hide sockets or processes.</p></details>
    {session&&<><label className="check"><input type="checkbox" checked={authorized} onChange={e=>setAuthorized(e.target.checked)}/> I authorize reading local socket metadata.</label><button className="primary" onClick={()=>void refresh()} disabled={!authorized||busy}>{busy?"Reading…":"Refresh inventory"}</button></>}
    <Notice>{error}</Notice>
    {importing&&<ImportBox label="Listener snapshot JSON" accept=".json,application/json,.txt" placeholder='{"version":1,"at":...,"rows":[...]}' submit="Review snapshot" onRead={s=>show(readListeners(JSON.parse(s)),"Imported snapshot")}/>}
    {snapshot&&<>
      <div className="portRow portIntelSummary"><strong>{snapshot.rows.length} observed sockets</strong><span>{new Date(snapshot.at).toLocaleString()}</span></div>
      {snapshot.truncated&&<p>Only the first 1,024 entries are shown.</p>}
      <div className="filters">{["All","TCP","UDP","All interfaces"].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f}</button>)}</div>
      <input aria-label="Search listening sockets" placeholder="Search port, address or process" value={search} onChange={e=>setSearch(e.target.value)}/>
      {rows.length?<DataTable key={filter+search+snapshot.at} data={listenerTable(rows)}/>:<p>No matching observed sockets.</p>}
      <div className="portTip"><div><strong>Binding review</strong><p>{snapshot.rows.filter(r=>binding(r.address)==="All interfaces").length} sockets bind all interfaces. Firewall rules and routing determine actual reachability. UDP binding does not prove a remotely reachable service.</p></div></div>
      {item&&<><ReportActions item={item}/><PortDownloads item={item}/></>}
    </>}
  </section>;
}

export function PortChanges({current}: {current?: Report}) {
  const {reports}=useContext(AppContext);
  const options=comparableScans(reports,current);
  const [chosen,setChosen]=useState("");
  const [baseline,setBaseline]=useState("");
  const latest=options.find(r=>r.id===chosen)||options[0];
  const matches=latest?options.filter(r=>compareScans(r,latest)!==null):[];
  const previous=matches.find(r=>r.id===baseline)||matches[0];
  const changes=previous&&latest?compareScans(previous,latest):null;
  const newOpen=changes?.filter(c=>c.change==="Newly open").length||0;
  return <section className="panel portIntel"><h2>Compare scans</h2><p>Complete scans of this device with matching ports and timeout. Save reports to keep history on this browser.</p>
    {options.length>0&&<div className="portCompare"><label>Latest scan<select value={latest?.id||""} onChange={e=>{setChosen(e.target.value);setBaseline("");}}>{options.map(r=><option key={r.id} value={r.id}>{new Date(r.date).toLocaleString()} · {r.rows.Checked} checked</option>)}</select></label><label>Previous scan<select disabled={!matches.length} value={previous?.id||""} onChange={e=>setBaseline(e.target.value)}>{!matches.length&&<option value="">No matching saved scan</option>}{matches.map(r=><option key={r.id} value={r.id}>{new Date(r.date).toLocaleString()}</option>)}</select></label></div>}
    {changes===null?<p>Run and save two complete scans using the same settings to compare.</p>:<>
      <div className="portTip"><div><strong>{newOpen} newly open · {changes.length} changes</strong><p>Review unexpected changes. An open port is not proof of a vulnerability.</p></div></div>
      {changes.length?<DataTable key={latest?.id+":"+previous?.id} data={[["Port","Previous","Latest","Change"],...changes.map(c=>[String(c.port),c.previous,c.latest,c.change])]}/>:<p>No state changes observed.</p>}
    </>}
  </section>;
}
