import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDesign, renderDesign, squarify } from "./design.mjs";
import fs from "node:fs";
const board = fs.readFileSync(new URL("../examples/merge.board",import.meta.url),"utf8");
const map = fs.readFileSync(new URL("../examples/context.treemap",import.meta.url),"utf8");
const table = fs.readFileSync(new URL("../examples/invoices.table",import.meta.url),"utf8");

test("board renders branch dependencies and computes progress",()=>{
  const d=parseDesign(board,"board");assert.equal(d.steps.length,7);assert.equal(d.edges.length,6);
  assert.equal(d.steps.at(-1).id,"main");
  const {svg}=renderDesign(board,"board",{show:"progress"});
  assert.match(svg,/29%/);assert.match(svg,/ui → combine/);assert.match(svg,/chats → combine/);
  assert.doesNotMatch(svg,/NaN|undefined/);
});
test("board orders arbitrary declarations and rejects cycles and missing nodes",()=>{
  assert.deepEqual(parseDesign("board: Test\nstep c | C\nstep a | A\nstep b | B\na -> b -> c","board").steps.map(s=>s.id),["a","b","c"]);
  assert.throws(()=>parseDesign("board: Test\nstep a | A\nstep b | B\na -> b -> a","board"),/cycle/);
  assert.throws(()=>parseDesign("board: Test\nstep a | A\na -> nope","board"),/line 3/);
  assert.throws(()=>parseDesign("board: Test\nstep a | A\na -> a","board"),/cycle/);
});
test("default sequence and explicit label escaping",()=>{
  const d=parseDesign("board: Test\nstep one | A\\|B | agent=Team\nstep two | B","board");
  assert.equal(d.steps[0].title,"A|B");assert.equal(d.edges.length,1);
  const r=renderDesign("board: <script>\nstep a | <img src=x> & x","board");
  assert.match(r.svg,/&lt;script&gt;/);assert.doesNotMatch(r.svg,/<script>|<img/);
});
test("treemap areas are proportional and boxes never overlap",()=>{
  const items=[{title:"a",value:40},{title:"b",value:30},{title:"c",value:20},{title:"d",value:10}];
  const rects=squarify(items,0,0,600,400);
  assert.equal(rects.length,4);
  for(const a of rects){
    assert.ok(Math.abs(a.w*a.h/240000-a.value/100)<1e-10);
    assert.ok(a.x>=0&&a.y>=0&&a.x+a.w<=600.00001&&a.y+a.h<=400.00001);
    for(const b of rects.filter(b=>b!==a))assert.ok(Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)<1e-8||Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)<1e-8);
  }
});
test("treemap validates values and exports readable tiles",()=>{
  assert.throws(()=>parseDesign("treemap: A\nitem: Zero | 0","treemap"),/line 2/);
  assert.throws(()=>parseDesign("treemap: A\nitem: NaN | Infinity","treemap"),/line 2/);
  const d=parseDesign(map,"treemap");assert.equal(d.items.length,10);
  assert.equal(d.items.find(x=>x.title==="Chat").value,30900);
  assert.match(renderDesign(map,"treemap",{show:"total"}).svg,/158k total/);
});
test("grouped table validates columns and derives totals",()=>{
  const d=parseDesign(table,"table");assert.equal(d.groups.length,3);
  const r=renderDesign(table,"table",{show:"totals"});assert.match(r.svg,/\$1,890/);assert.match(r.svg,/\$5,500/);assert.match(r.svg,/\$3,260/);
  assert.throws(()=>parseDesign("table: T\ncolumns: Name | Amt\ntotal: Amt | USD\nrow: X | bad","table"),/line 4/);
  assert.throws(()=>parseDesign("table: T\ncolumns: Name | Amt\nrow: X","table"),/line 3/);
});
test("themes and size limit stay consistent",()=>{
  for(const [src,mode] of [[board,"board"],[map,"treemap"],[table,"table"]]){
    for(const theme of ["dark","light"]){
      const r=renderDesign(src,mode,{theme,width:400,transparent:true});
      assert.ok(Math.max(r.width,r.height)<=400);assert.doesNotMatch(r.svg,/NaN|undefined|Infinity/);
      assert.match(r.svg,/fill="none"/);assert.equal(r.svg,renderDesign(src,mode,{theme,width:400,transparent:true}).svg);
    }
  }
});
test("table decimal cents and negative rows sum exactly",()=>{
  const s="table: T\ncolumns: Name | Amount\ntotal: Amount | USD\ngroup: Paid | passed\nrow: A | 0.10\nrow: B | 0.20\nrow: Refund | -0.03";
  assert.match(renderDesign(s,"table",{show:"totals"}).svg,/\$0\.27/);
  assert.throws(()=>parseDesign("table: T\ncolumns: A | B\ntotal: A\nrow: 3 | x","table"),/must be last/);
  assert.throws(()=>parseDesign("table: T\ncolumns: A | B\ntotal: B\nrow: X | 1.234","table"),/two decimal/);
});
test("invalid width fails rather than producing malformed SVG",()=>{
  assert.throws(()=>renderDesign(board,"board",{width:"bad"}),/width/);
  assert.throws(()=>renderDesign(board,"board",{width:-1}),/width/);
});
test("native SVG embeds the bundled variable typeface",()=>{
  const r=renderDesign(board,"board");
  assert.match(r.svg,/@font-face\{font-family:Inter/);
  assert.match(r.svg,/font-weight:100 900/);
  assert.match(r.svg,/data:font\/woff2;base64,/);
  assert.match(r.svg,/font-variant-numeric:tabular-nums/);
});

test("all native modes share dark default, explicit light overrides",()=>{
  for(const [src,mode] of [[board,"board"],[map,"treemap"],[table,"table"]]){
    const plain=src.replace(/^theme:.*\n/m,"");
    assert.equal(parseDesign(plain,mode).theme,"dark");
    assert.match(renderDesign(plain,mode).svg,/fill="#141414"/);
    assert.match(renderDesign(plain,mode,{theme:"light"}).svg,/fill="#f5f5f6"/);
  }
});

test("native modes are minimal by default; all optional elements opt in",()=>{
  const minimal=renderDesign(board,"board").svg;
  assert.match(minimal,/Dashboard refresh/);
  assert.doesNotMatch(minimal,/Dashboard design approved|29%|Passed|Priority|active-row/);
  const rich=renderDesign(board,"board",{show:"all"}).svg;
  assert.match(rich,/Dashboard design approved/);assert.match(rich,/29%/);assert.match(rich,/Passed/);assert.match(rich,/Priority/);
  const m=renderDesign(map,"treemap").svg;
  assert.doesNotMatch(m,/158k total|30.9k · chat/);
  assert.match(renderDesign(map,"treemap",{show:"all"}).svg,/158k total/);
  const t=renderDesign(table,"table").svg;
  assert.match(t,/Harbor Foods/);assert.doesNotMatch(t,/\$1,890|\$5,500|\$3,260/);
  assert.match(renderDesign(table,"table",{show:"all"}).svg,/\$1,890/);
});
test("DSL directives and CLI override visibility sequentially",()=>{
  const b=board.replace("board: Viyana release plan","board: Viyana release plan\nshow: all\nhide: progress, metadata");
  let s=renderDesign(b,"board").svg;
  assert.match(s,/Passed/);assert.doesNotMatch(s,/29%|Priority/);
  s=renderDesign(b,"board",{show:"progress",hide:"status,details"}).svg;
  assert.match(s,/29%/);assert.doesNotMatch(s,/Passed|Dashboard design approved/);
  assert.throws(()=>renderDesign(board,"board",{show:"notreal"}),/unknown board component/);
  assert.throws(()=>parseDesign("table: T\nshow: progress\ncolumns: X | Y\nrow: 1 | 2","table"),/line 2/);
});
test("visibility removes unused layout space",()=>{
  const minimal=renderDesign(board,"board"),rich=renderDesign(board,"board",{show:"all"});
  assert.ok(minimal.height<rich.height);
  assert.doesNotMatch(renderDesign(board,"board",{hide:"title,connectors,labels,frame"}).svg,/>Dashboard refresh<| → /);
});

test("status pills use equal intrinsic padding rather than wrapping safety margin",()=>{
  const r=renderDesign("board: Status pills\nshow: status\nstep a | A | status=passed\nstep b | B | status=blocked\nstep c | C | status=next","board");
  for(const [label,expected] of [["Passed",66.28],["Blocked",70.48],["Next",51.52]]) {
    const match=[...r.svg.matchAll(/<g transform="translate\([^"]+\)"><rect[^>]+width="([\d.]+)"[^>]*>.*?<text[^>]+>([^<]+)<\/text><\/g>/g)].find(m=>m[2]===label);
    assert.ok(match,label);assert.ok(Math.abs(Number(match[1])-expected)<.2,label+" padding");
  }
});
