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
    assert.match(renderDesign(plain,mode).svg,/fill="#19191b"/);
    assert.match(renderDesign(plain,mode,{theme:"light"}).svg,/fill="#f4f4f5"/);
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

const layouts=[
  ["delegation","team.delegation"],
  ["tree","agents.tree"],
  ["kanban","tasks.kanban"],
  ["resources","workspace.resources"]
];
test("four new layouts render both themes with finite geometry",()=>{
  for(const [mode,file] of layouts){
    const source=fs.readFileSync(new URL("../examples/"+file,import.meta.url),"utf8");
    for(const theme of ["dark","light"]){
      const result=renderDesign(source,mode,{theme,show:"all"});
      assert.ok(result.width>0&&result.height>0,mode);
      assert.match(result.svg,/Viyana/);
      assert.doesNotMatch(result.svg,/NaN|undefined|Infinity/);
      assert.match(result.svg,new RegExp(theme==="dark"?"#19191b":"#f4f4f5"));
      const bare=renderDesign(source,mode,{hide:"all"}).svg;
      assert.doesNotMatch(bare,/<text |<path d=/);
    }
  }
});
test("delegation validates owner/agent edges and safely escapes labels",()=>{
  assert.throws(()=>parseDesign("delegation: X\nowner x | Owner\nagent a | Agent","delegation"),/requires an owner/);
  assert.throws(()=>parseDesign("delegation: X\nowner x | Owner\nowner y | Other\nx -> y","delegation"),/owner -> agent/);
  assert.throws(()=>parseDesign("delegation: X\nowner x | Owner\nagent a | Agent | progress=101\nx -> a","delegation"),/0–100/);
  const src="delegation: X\nowner x | <script>\nagent a | Agent | color=#123456 | status=running | detail=Private detail\nx -> a";
  const minimal=renderDesign(src,"delegation").svg,rich=renderDesign(src,"delegation",{show:"all"}).svg;
  assert.match(minimal,/&lt;script&gt;/);assert.doesNotMatch(minimal,/<script>|Private detail|Running|#123456/);
  assert.match(rich,/Private detail|Running/);
});
test("tree rejects cycles, disconnected roots and multiple parents",()=>{
  assert.throws(()=>parseDesign("tree: X\nnode a | A\nnode b | B","tree"),/one root/);
  assert.throws(()=>parseDesign("tree: X\nnode a | A\nnode b | B\na -> b -> a","tree"),/cycle/);
  assert.throws(()=>parseDesign("tree: X\nnode a | A\nnode b | B\nnode c | C\na -> c\nb -> c","tree"),/one parent/);
});
test("kanban validates items, status and hex colors",()=>{
  assert.throws(()=>parseDesign("kanban: X\ncard: A","kanban"),/define a column/);
  assert.throws(()=>parseDesign("kanban: X\ncolumn: Done | bogus","kanban"),/invalid column status/);
  assert.throws(()=>parseDesign("kanban: X\ncolumn: Done | color=url(bad)","kanban"),/hex color|#RRGGBB/);
  const s="kanban: X\ncolumn: Done | passed\ncard: Task | detail=More info";
  assert.doesNotMatch(renderDesign(s,"kanban").svg,/More info/);
  assert.match(renderDesign(s,"kanban",{show:"details"}).svg,/More info/);
});
test("resources groups and icon visibility are configurable",()=>{
  assert.throws(()=>parseDesign("resources: X\nitem: Orphan","resources"),/define a group/);
  const source="resources: X\ngroup: Tools\nitem: Search | icon=ZZ | detail=Read notes";
  assert.doesNotMatch(renderDesign(source,"resources").svg,/>ZZ<|Read notes/);
  assert.match(renderDesign(source,"resources",{show:"icons,details"}).svg,/>ZZ<|Read notes/);
});

test("compact tree status badges use centered vector marks, not font glyphs",()=>{
  const source="tree: Demo\nshow: icons,status,colors\nhide: labels\nnode root | Lead\nnode a | A | status=passed\nroot -> a";
  const svg=renderDesign(source,"tree").svg;
  const m=svg.match(/<rect x="([\d.]+)" y="([\d.]+)" width="21" height="21" rx="6"[^>]*\/><g data-status-mark="passed" transform="translate\(([\d.]+) ([\d.]+)\)/);
  assert.ok(m,"badge includes centered path");
  assert.equal(Number(m[3]),Number(m[1])+10.5);
  assert.equal(Number(m[4]),Number(m[2])+10.5);
  assert.match(svg,/M -4.8 .2 L -1.2 3.8 L 4.8 -3.8/);
  assert.doesNotMatch(svg,/>✓<|>●</);
});

test("workflow connections reflect status without overstating incomplete links",()=>{
  const src="board: Demo\nstep a | A | status=passed\nstep b | B | status=passed\nstep c | C | status=next\nstep d | D | status=idle\na -> b -> c -> d";
  const rich=renderDesign(src,"board",{show:"status"}).svg;
  const getStroke=(svg,from,to)=>svg.match(new RegExp('<path d="[^"]+" stroke="([^"]+)"[^>]*><title>'+from+' → '+to+'</title>'))?.[1];
  assert.equal(getStroke(rich,"a","b"),"#45d483");
  assert.equal(getStroke(rich,"b","c"),"#a49bff");
  assert.notEqual(getStroke(rich,"c","d"),"#508cc4");
  assert.equal(getStroke(renderDesign(src,"board").svg,"a","b"),"#508cc4");
});

test("checklist has centered task marks, no dependency rail, and optional statuses",()=>{
  const s="checklist: Release\ntask: One | status=passed\ntask: Two | status=blocked | detail=Waiting\ntask: Three";
  const plain=renderDesign(s,"checklist").svg,rich=renderDesign(s,"checklist",{show:"details,progress,status"}).svg;
  assert.match(plain,/data-status-mark="passed"/);assert.match(plain,/data-status-mark="blocked"/);
  assert.doesNotMatch(plain,/Waiting|Passed|1\/3/);
  assert.match(rich,/Waiting/);assert.match(rich,/1\/3/);
  assert.throws(()=>parseDesign("checklist: X\ntask: X | status=invalid","checklist"),/invalid status/);
});
test("board width accounts for long titles",()=>{
  const title="An extended workflow heading with more words";
  assert.match(renderDesign("board: "+title+"\nstep a | A","board").svg,new RegExp(">"+title+"<"));
});

import {isFlowchart,portraitAlternative,resizeFlowSvg,paddedBounds,MAX_ASPECT} from "./flow-layout.mjs";
import {platformName,newer,selectAssets,verifyArchive,validateTarList} from "./update.mjs";
import {createHash} from "node:crypto";
test("wide flowcharts are reoriented and padded with an enforceable ratio",()=>{
  const src="---\ntitle: Example\n---\nflowchart LR; A-->B";
  assert.ok(isFlowchart(src));assert.match(portraitAlternative(src),/flowchart TB/);
  assert.equal(portraitAlternative("flowchart TB; A-->B"),null);
  assert.equal(isFlowchart("sequenceDiagram\nA->>B: hi"),false);
  const svg='<svg width="900" height="200" viewBox="-4 -4 900 200"></svg>';
  const fit=resizeFlowSvg(svg),wide=resizeFlowSvg(svg,{wide:true});
  assert.ok(fit.width/fit.height<=MAX_ASPECT);
  assert.ok(wide.width/wide.height>MAX_ASPECT);
  assert.ok(fit.padded.x<=-36);
  assert.ok(resizeFlowSvg(svg,{width:300}).width<=300);
  assert.throws(()=>paddedBounds({w:10,h:10,x:0,y:0},{padding:201}),/padding/);
});
test("updater rejects unsafe versions, platforms, manifests or archive paths",()=>{
  assert.equal(platformName("darwin","arm64"),"macos-arm64");
  assert.throws(()=>platformName("linux","arm64"),/no prebuilt/);
  assert.ok(newer("v0.2.1","0.2.0"));assert.equal(newer("v0.2.0","0.2.0"),false);
  const b=Buffer.from("fixture"),digest=createHash("sha256").update(b).digest("hex"),name="agent-draw-linux-x86_64.tar.gz";
  const url="https://github.com/ganidhu/agent-draw/releases/download/v0.2.1/";
  const asset={name,size:b.length,digest:"sha256:"+digest,browser_download_url:url+name};
  const release={tag_name:"v0.2.1",assets:[asset,{name:"SHA256SUMS.txt",size:100,browser_download_url:url+"SHA256SUMS.txt"}]};
  assert.equal(selectAssets(release,"linux-x86_64").name,name);
  assert.throws(()=>selectAssets({...release,tag_name:"../../x"},"linux-x86_64"),/version/);
  verifyArchive(b,digest+"  "+name,asset);
  assert.throws(()=>verifyArchive(Buffer.from("changed"),digest+"  "+name,asset),/checksum/);
  const prefix="agent-draw-linux-x86_64";
  validateTarList(prefix+"/\n"+prefix+"/draw\n"+prefix+"/install-prebuilt.sh",prefix);
  assert.throws(()=>validateTarList(prefix+"/../evil",prefix),/unsafe archive/);
});

import {balancedHorizontalSpacing} from "./flow-layout.mjs";
test("responsive horizontal flowcharts keep LR and RL directions",()=>{
  assert.ok(balancedHorizontalSpacing("flowchart LR; A-->B",{w:900,h:220}).nodeSpacing>34);
  assert.ok(balancedHorizontalSpacing("graph RL; A-->B",{w:900,h:220}));
  assert.equal(balancedHorizontalSpacing("flowchart TB; A-->B",{w:900,h:220}),null);
  assert.equal(balancedHorizontalSpacing("flowchart LR; A-->B",{w:400,h:300}),null);
});

import {parseSimpleHorizontalFlow,renderSimpleHorizontalFlow} from "./design.mjs";
test("native horizontal flow aligns simple DAGs, keeps direction, and preserves labels",()=>{
  const src='---\ntitle: Demo\n---\nflowchart LR\n  a("You")\n  b("Agent")\n  c("Engine")\n  d("Saved")\n  a -->|small change| c\n  b -.-> c\n  c -->|in background| d\n  classDef tone_accent fill:#262626,stroke:#666666,color:#f2f2f2,stroke-width:1px;\n  class a,b tone_accent;';
  const d=parseSimpleHorizontalFlow(src),r=renderSimpleHorizontalFlow(src);
  assert.equal(d.direction,"LR");assert.equal(d.ranks.get("a"),d.ranks.get("b"));assert.equal(d.ranks.get("d"),2);
  assert.ok(r.width/r.height<=1.8);assert.match(r.svg,/in background/);assert.match(r.svg,/small change/);
  assert.doesNotMatch(r.svg,/NaN|undefined/);
  assert.ok(renderSimpleHorizontalFlow(src,{theme:"light"}).svg.includes("#f5f5f6"));
  assert.equal(renderSimpleHorizontalFlow(src.replace("flowchart LR","flowchart TB")),null);
  assert.equal(renderSimpleHorizontalFlow(src+"\n  subgraph X"),null);
  assert.equal(renderSimpleHorizontalFlow(src+"\n  d --> a"),null);
  assert.equal(renderSimpleHorizontalFlow(src+"\n  a --> d"),null);
});

const setup=fs.readFileSync(new URL("../examples/server-setup.decision",import.meta.url),"utf8");
const sizing=fs.readFileSync(new URL("../examples/server-sizing.research",import.meta.url),"utf8");
test("decision derives its total from the selected options",()=>{
  assert.match(renderDesign(setup,"decision").svg,/>~\$49</);
  const cheap=setup.replace(/ \| selected=yes/g,"").replace(/(Medium.*)/,"$1 | selected=yes").replace(/(DuoPlus.*)/,"$1 | selected=yes");
  assert.match(renderDesign(cheap,"decision").svg,/>~\$27</);
  assert.match(renderDesign("decision: D\ngroup: G\noption: A | price=4.99 | selected=yes","decision").svg,/>\$4\.99</);
});
test("decision requires one selection per group and valid prices",()=>{
  assert.throws(()=>parseDesign("decision: D\ngroup: G\noption: A | price=1","decision"),/line 2.*exactly one/);
  assert.throws(()=>parseDesign("decision: D\ngroup: G\noption: A | price=x","decision"),/line 3/);
  assert.throws(()=>parseDesign("decision: D\noption: A | price=1","decision"),/group first/);
});
test("research shows meters and rejects impossible ones",()=>{
  const {svg}=renderDesign(sizing,"research");
  assert.match(svg,/3\.5 \/ 8 GB/);assert.match(svg,/data-status-mark="running"/);assert.doesNotMatch(svg,/NaN|undefined/);
  assert.throws(()=>parseDesign("research: R\nstep: A | meter=9/8","research"),/line 2/);
});
test("pop-up cards are transparent around the shell unless a background is given",()=>{
  for(const [src,mode] of [[setup,"decision"],[sizing,"research"]]){
    assert.match(renderDesign(src,mode).svg,/<\/defs><rect x="0" y="0"[^>]*fill="none"/);
    assert.match(renderDesign(src,mode,{bg:"#123456"}).svg,/fill="#123456"/);
  }
});
test("every native mode shares the shell, and hiding the frame removes it",()=>{
  for(const [src,mode] of [[board,"board"],[map,"treemap"],[table,"table"]]){
    assert.match(renderDesign(src,mode).svg,/url\(#lift\)/);
    assert.doesNotMatch(renderDesign(src,mode,{hide:"frame"}).svg,/url\(#lift\)/);
  }
});
test("message cards render every example and validate their lines",()=>{
  for(const [file,mode] of [["docs.update","update"],["launch.verdict","verdict"],["launch.plan","plan"],["reply.draft","draft"]]){
    const src=fs.readFileSync(new URL("../examples/"+file,import.meta.url),"utf8");
    for(const theme of ["dark","light"])assert.doesNotMatch(renderDesign(src,mode,{theme}).svg,/NaN|undefined|Infinity/);
  }
  assert.match(renderDesign("update: U\nmonths: Nov | 3 | $1","update").svg,/>Nov<[\s\S]*>Dec<[\s\S]*>Jan</);
  assert.throws(()=>parseDesign("verdict: V\nrow: A | state=maybe","verdict"),/line 2/);
  assert.throws(()=>parseDesign("update: U\nmonths: Foo | 3 | $1","update"),/line 2/);
});
test("the ten new cards render, compute their values and reject bad input",()=>{
  const out={};
  for(const [file,mode] of [["cleanup.approval","approval"],["upgrade.changes","changes"],["sizing.evidence","evidence"],["session.handoff","handoff"],["memory.fit","fit"],["login.blast","blast"],["services.uptime","uptime"],["traffic.heatmap","heatmap"],["signup.funnel","funnel"],["sprint.week","week"]]){
    const src=fs.readFileSync(new URL("../examples/"+file,import.meta.url),"utf8");
    for(const theme of ["dark","light"]){out[mode]=renderDesign(src,mode,{theme}).svg;assert.doesNotMatch(out[mode],/NaN|undefined|Infinity/,mode)}
  }
  assert.match(out.fit,/4\.5 GB spare[\s\S]*0\.5 GB spare[\s\S]*1\.5 GB short/);
  assert.match(out.funnel,/70% lost[\s\S]*50% lost[\s\S]*83% lost/);
  assert.match(out.uptime,/29 of 30 days ok/);assert.match(out.uptime,/28 of 30 days ok/);
  assert.equal((out.week.match(/data-clash="true"/g)||[]).length,2);
  assert.match(out.week,/Wed 11:00: Review overlaps Interview/);
  for(const [mode,line] of [["fit","option: A | x"],["funnel","stage: A | 1\nstage: B | 2"],["heatmap","row: A | 1"],["week","event: Mon | 10:00-09:00 | A"],["uptime","service: A | ?"],["blast","center: A"],["changes","row: A | was=1"]])
    assert.throws(()=>parseDesign(mode+": T\n"+line,mode),new RegExp("line|requires"),mode);
});
test("build, tracker and correction cards render and validate",()=>{
  const out={};
  for(const [file,mode] of [["release.build","build"],["client.tracker","tracker"],["audio.correction","correction"]]){
    out[mode]=renderDesign(fs.readFileSync(new URL("../examples/"+file,import.meta.url),"utf8"),mode).svg;
    assert.doesNotMatch(out[mode],/NaN|undefined|Infinity/);
  }
  assert.match(out.build,/data-status-mark="running"/);assert.match(out.tracker,/1 of 4 done/);
  assert.match(out.correction,/line-through[\s\S]*Now correct/);
  assert.throws(()=>parseDesign("correction: C\nwas: A","correction"),/requires now/);
});
