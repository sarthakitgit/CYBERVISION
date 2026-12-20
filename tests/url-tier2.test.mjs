import test from "node:test";
import assert from "node:assert/strict";
import { assessURL,csvCell,csvText,parseURLList } from "../lib/url-tier2.ts";
import { inspectTLS } from "../worker/url-intelligence.ts";
test("explainable scoring reflects only available evidence",()=>{
 const r=assessURL({"VirusTotal":"Match: 2 malicious, 0 suspicious","Google Safe Browsing":"No match","URLhaus":"Unavailable","Domain age":"5 days","Brand checks":"Hostname resembles paypal","TLS status":"Invalid: Expired"});
 assert.equal(r.score,90);assert.equal(r.coverage,2);assert.equal(r.status,"Reputation match");assert.equal(r.signals.reduce((n,s)=>n+s.points,0),90);
});
test("missing data and no match are different and not safe claims",()=>{
 assert.equal(assessURL({}).status,"Limited evidence");assert.equal(assessURL({"URLhaus":"No match"}).status,"No detected match");
 assert.equal(assessURL({"SSRF protection":"Blocked: private"}).status,"Blocked / restricted");
 assert.equal(assessURL({"Redirect trace":"Blocked or unresolved destination"}).blocked,true);
 assert.equal(assessURL({"TLS status":"Valid certificate (not a safety guarantee)"}).score,0);
});
test("CSV quotes commas and escapes spreadsheet formulas",()=>{
 assert.equal(csvCell('=HYPERLINK("x")'),'"\'=HYPERLINK(""x"")"');
 assert.equal(csvCell('  +3'),'"\'  +3"');
 assert.equal(csvText([["a,b","c"]]),'"a,b","c"');
});
test("bulk CSV import recognizes URL column, quoted commas and duplicates",()=>{
 assert.deepEqual(parseURLList('name,url\nA,"https://example.com/a,b"\nB,"https://example.com/a,b"\nC,https://example.org',true),["https://example.com/a,b","https://example.org"]);
 assert.deepEqual(parseURLList("a.com\r\na.com\nb.com"),["a.com","b.com"]);
 assert.throws(()=>parseURLList('"a',true));
});
test("TLS inspector never connects to private or unsupported targets",async()=>{
 const signal=AbortSignal.timeout(1000);
 assert.equal((await inspectTLS(new URL("https://127.0.0.1"),"127.0.0.1",signal))["TLS status"],"Unavailable");
 assert.equal((await inspectTLS(new URL("https://example.com"),"169.254.169.254",signal))["TLS status"],"Unavailable");
 assert.match((await inspectTLS(new URL("http://example.com"),"8.8.8.8",signal))["TLS status"],/Not applicable/);
});
