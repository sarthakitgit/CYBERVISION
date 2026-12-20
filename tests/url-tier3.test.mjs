import test from "node:test";
import assert from "node:assert/strict";
import {riskSeries,canonicalSnapshotURL,selectSnapshot,compareIcon} from "../lib/url-tier3.ts";
import {historicalScreenshot,imageFormat,fetchIcon} from "../worker/url-visual.ts";
const uuid="12345678-1234-1234-1234-123456789abc";
const record=(url,time="2026-01-01T00:00:00Z",visibility="public")=>({task:{url,uuid,time,visibility},page:{url:"https://example.com/?private=redacted"}});
test("screenshot selects only exact public URL and valid UUID, newest first",()=>{
 const result=selectSnapshot({results:[record("https://example.com/other"),record("https://example.com/","2026-01-02T00:00:00Z","unlisted"),record("https://example.com/"),record("https://example.com/","2026-01-03T00:00:00Z")]}, "https://example.com/");
 assert.equal(result.date,"2026-01-03T00:00:00Z");assert.equal(result.final,"https://example.com/?…");
 assert.equal(selectSnapshot({results:[record("https://example.com/path")]}, "https://example.com/"),null);
 assert.equal(canonicalSnapshotURL("https://example.com/?token=secret"),null);assert.equal(canonicalSnapshotURL("https://example.com/#secret"),null);
});
test("provider receives hostname only and screenshot image is PNG from same fixed host",async()=>{
 const calls=[];
 const r=await historicalScreenshot(new URL("https://example.com/path"),AbortSignal.timeout(500),async address=>{
  calls.push(address);
  return calls.length===1?Response.json({results:[record("https://example.com/path")]}):new Response(Uint8Array.from([137,80,78,71,13,10,26,10,0]),{headers:{"content-type":"image/png"}});
 });
 assert.equal(r.status,"Historical public capture");assert.match(r.image,/^data:image\/png;base64,/);
 assert.equal(calls[1],"https://urlscan.io/screenshots/"+uuid+".png");assert.ok(!calls[0].includes("/path"));
});
test("invalid screenshot image and absence explicit not fake",async()=>{
 const r=await historicalScreenshot(new URL("https://example.com"),AbortSignal.timeout(500),async address=>address.includes("search")?Response.json({results:[record("https://example.com/")]}):new Response("<html>",{headers:{"content-type":"image/png"}}));
 assert.equal(r.image,undefined);assert.match(r.status,/unavailable/i);
 const missing=await historicalScreenshot(new URL("https://example.com"),AbortSignal.timeout(500),async()=>Response.json({results:[]}));
 assert.match(missing.status,/No exact/);
});
test("image signatures and favicon private target rejection",async()=>{
 assert.equal(imageFormat(Buffer.from([137,80,78,71,13,10,26,10])),"png");
 assert.equal(imageFormat(Buffer.from("<svg>")),null);
 assert.equal(await fetchIcon(new URL("http://127.0.0.1/favicon.ico"),AbortSignal.timeout(200)),null);
});
test("brand exact match distinguishes own domain and foreign domain",()=>{
 const refs=[{brand:"Google",domain:"google.com",hash:"abc"}];
 assert.deepEqual(compareIcon("www.google.com","abc",refs),{matches:["Google"],foreign:[],coverage:1});
 assert.deepEqual(compareIcon("notgoogle.com","abc",refs).foreign,["Google"]);
 assert.deepEqual(compareIcon("example.com","def",refs).matches,[]);
});
test("risk trend uses only actual stored points for requested domain, chronological",()=>{
 const row=(date,domain,score,coverage)=>({date,rows:{Domain:domain,"Heuristic score":score,"Provider coverage":coverage,"Risk assessment":"Review recommended"}});
 const points=riskSeries([row("2026-01-02","example.com","25 / 100","3 / 3"),row("2026-01-01","example.com","0 / 100","0 / 3"),row("2026-01-03","elsewhere.com","50 / 100","3 / 3"),row("2026-01-04","example.com","101 / 100","1 / 3")],"example.com");
 assert.deepEqual(points.map(p=>[p.score,p.coverage]),[[0,0],[25,3]]);
});
