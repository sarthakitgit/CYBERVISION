import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { readListeners, binding, compareScans, scanMap, comparableScans, importedPortJSON } from "../lib/port-intelligence.ts";

const valid={version:1,at:Date.now(),platform:"Linux",truncated:false,rows:[
  {address:"127.0.0.1",port:80,protocol:"TCP",pid:null,process:null},
  {address:"::",port:53,protocol:"UDP",pid:123,process:"dns"}
]};
test("listener input preserves protocol, unavailable PID and binding scope",()=>{
  assert.deepEqual(readListeners(valid),valid);
  assert.equal(binding("::"),"All interfaces");
  assert.equal(binding("127.0.0.2"),"Loopback");
  assert.equal(binding("192.168.1.2"),"Specific interface");
  for(const row of [{...valid.rows[0],port:0},{...valid.rows[0],protocol:"SCTP"},{...valid.rows[0],pid:-1},{...valid.rows[0],address:"http://example.com"}])
    assert.throws(()=>readListeners({...valid,rows:[row]}));
});
function scan(id,date,states,timeout="500 ms"){
  return {id,date,type:"ports",title:"Local TCP scan · 127.0.0.1",rows:{Status:"Complete",Target:"127.0.0.1 (IPv4 loopback)",Timeout:timeout,Checked:states.length+" of "+states.length},table:[["Port","Service hint","State","Elapsed"],...states.map(([port,state])=>[port+"/tcp","-",state,"1 ms"])]};
}
test("comparison highlights only confirmed closed-to-open and refuses incomparable scans",()=>{
  const a=scan("a","2026-01-01T00:00:00.000Z",[[22,"timeout"],[80,"closed"],[443,"open"]]);
  const b=scan("b","2026-01-02T00:00:00.000Z",[[443,"closed"],[22,"open"],[80,"open"]]);
  assert.deepEqual(compareScans(a,b).map(r=>r.change),["Now observed open","Newly open","Now closed"]);
  assert.equal(compareScans(b,a),null);
  assert.equal(compareScans(a,{...b,rows:{...b.rows,Timeout:"2000 ms"}}),null);
  assert.equal(scanMap({...a,rows:{...a.rows,Status:"Interrupted"}}),null);
  assert.equal(compareScans(a,scan("c",b.date,[[22,"open"],[81,"open"],[443,"open"]])),null);
  assert.deepEqual(comparableScans([a,b],b).map(r=>r.id),["b","a"]);
  const imported=importedPortJSON(JSON.stringify(a));
  assert.equal(imported.rows.Source,"Imported CYBERVISION report");
  assert.equal(scanMap({...a,rows:imported.rows}),null);
});
const python=process.platform==="win32"?"python":"python3";
const canRun=spawnSync(python,["-c","import psutil"]).status===0;
test("listener endpoint requires local origin, code, opt-in and returns owned TCP and UDP sockets",{skip:!canRun,timeout:15000},async t=>{
  const script=[
    "import socket, threading, psutil, cybervision_agent as cv",
    "tcp=socket.socket(); tcp.bind(('127.0.0.1',0)); tcp.listen()",
    "udp=socket.socket(socket.AF_INET,socket.SOCK_DGRAM); udp.bind(('127.0.0.1',0))",
    "off=cv.Agent(cv.VERCEL_SITE,port=0); on=cv.Agent(cv.VERCEL_SITE,port=0,listeners=psutil)",
    "threading.Thread(target=off.serve_forever,daemon=True).start()",
    "print(off.server_port,off.code,on.server_port,on.code,tcp.getsockname()[1],udp.getsockname()[1],flush=True)",
    "on.serve_forever()"
  ].join("\n");
  const child=spawn(python,["-B","-u","-c",script],{cwd:"public",stdio:["ignore","pipe","inherit"]});
  t.after(()=>child.kill());
  const lines=createInterface({input:child.stdout});const [line]=await once(lines,"line");lines.close();
  const [off,offCode,on,code,tcp,udp]=line.split(" ");
  const origin="https://cybervision-sepia.vercel.app";
  const call=(port,token,data,site=origin)=>fetch("http://127.0.0.1:"+port+"/v1/listeners",{method:"POST",headers:{Origin:site,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(data)});
  assert.equal((await call(off,offCode,{authorized:true})).status,403);
  assert.equal((await call(on,code,{authorized:true},"https://example.com")).status,403);
  assert.equal((await call(on,"invalid",{authorized:true})).status,401);
  assert.equal((await call(on,code,{authorized:false})).status,400);
  assert.equal((await call(on,code,{authorized:true,target:"example.com"})).status,400);
  const res=await call(on,code,{authorized:true});assert.equal(res.status,200);
  const snapshot=readListeners(await res.json());
  assert.ok(snapshot.rows.some(r=>r.port===Number(tcp)&&r.protocol==="TCP"&&r.pid===child.pid));
  assert.ok(snapshot.rows.some(r=>r.port===Number(udp)&&r.protocol==="UDP"));
  assert.equal((await call(on,code,{authorized:true})).status,429);
});
