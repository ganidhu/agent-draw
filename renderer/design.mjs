// A small, deterministic SVG renderer for structured diagrams. Never executes DSL text.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";

export const palettes = {
  dark: { page:"#141414", card:"#0e0e0e", surface:"#1b1b1b", border:"#303030", muted:"#a3a3a3", ink:"#f2f2f2", line:"#508cc4", blue:"#70b8ff", green:"#72d39a", amber:"#f3bb6b", red:"#ff8585", purple:"#b59ae7", cyan:"#69cbd9", track:"#292929" },
  light: { page:"#f5f5f6", card:"#ffffff", surface:"#f4f4f6", border:"#e3e3e7", muted:"#61616b", ink:"#212127", line:"#5985b5", blue:"#1763a6", green:"#24794b", amber:"#945b12", red:"#b33b3b", purple:"#7251a8", cyan:"#206e80", track:"#e9e9ed" },
};
const FONT = "Inter, Arial, Helvetica, sans-serif";
const FONT_BYTES = fs.readFileSync(new URL("./fonts/inter-latin.woff2", import.meta.url)).toString("base64");
const METRICS = JSON.parse(fs.readFileSync(new URL("./fonts/inter-metrics.json", import.meta.url), "utf8"));
export const fontCSS = "@font-face{font-family:Inter;src:url(data:font/woff2;base64,"+FONT_BYTES+") format('woff2');font-weight:100 900;font-style:normal;font-display:swap;}";
const MAX_STEPS=100, MAX_ITEMS=250, MAX_ROWS=200, MAX_COLS=8;
const statuses = { passed:["Passed","green"], running:["Running","blue"], blocked:["Blocked","amber"], failed:["Failed","red"], next:["Next","purple"], idle:["Idle","muted"] };
const categories = { system:"muted", prompt:"muted", chat:"purple", project:"purple", tools:"cyan", tool:"cyan", file:"blue", files:"blue", result:"amber", results:"amber", output:"amber", other:"muted" };
const escape = s => String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&apos;");
const num = x => Number(x.toFixed(3));
const rect = (x,y,w,h,fill,stroke="none",r=0,extra="") => '<rect x="'+num(x)+'" y="'+num(y)+'" width="'+num(Math.max(w,0))+'" height="'+num(Math.max(h,0))+'" rx="'+r+'" fill="'+fill+'" stroke="'+stroke+'" '+extra+'/>';
const text = (x,y,s,p,size=13,weight=400,extra="") => '<text x="'+num(x)+'" y="'+num(y)+'" fill="'+p+'" font-family="Inter, Arial, Helvetica, sans-serif" font-size="'+size+'" font-weight="'+weight+'" '+extra+'>'+escape(s)+'</text>';
const line = (x1,y1,x2,y2,p,extra="") => '<path d="M '+num(x1)+' '+num(y1)+' L '+num(x2)+' '+num(y2)+'" fill="none" stroke="'+p+'" '+extra+'/>';
const circle=(x,y,r,fill,stroke="none")=>'<circle cx="'+num(x)+'" cy="'+num(y)+'" r="'+r+'" fill="'+fill+'" stroke="'+stroke+'"/>';
const tint=(c,alpha="20",bg="#0e0e0e")=>{
  const a=parseInt(alpha,16)/255;
  return "#"+[1,3,5].map(i=>Math.round(parseInt(c.slice(i,i+2),16)*a+parseInt(bg.slice(i,i+2),16)*(1-a)).toString(16).padStart(2,"0")).join("");
};
function bad(n,msg){throw new Error("line "+n+": "+msg)}
function parts(s) { // Pipes delimit values; backslash escapes a literal pipe/backslash.
  let a=[], cur="";
  for(let i=0;i<s.length;i++){
    if(s[i]==="\\" && (s[i+1]==="|" || s[i+1]==="\\"))cur+=s[++i];
    else if(s[i]==="|"){a.push(cur.trim());cur=""}
    else cur+=s[i];
  }
  a.push(cur.trim());return a;
}
function attributes(fields,n,allowed){
  const o={};
  for(const f of fields){
    const m=f.match(/^([a-z]+)=(.*)$/i);if(!m||!allowed.includes(m[1]))bad(n,"unknown attribute '"+f+"'; use "+allowed.join(", "));
    if(Object.hasOwn(o,m[1]))bad(n,"duplicate attribute "+m[1]);
    o[m[1]]=m[2].trim();
  }return o;
}
function required(s,n,label){if(!s)bad(n,"missing "+label);if(s.length>500)bad(n,label+" exceeds 500 characters");return s}
function value(s,n){
  const m=s.match(/^(\d+(?:\.\d+)?|\.\d+)\s*([kmb])?$/i);
  if(!m)bad(n,"expected a positive numeric value, e.g. 14.8k");
  const v=Number(m[1])*({k:1e3,m:1e6,b:1e9}[m[2]?.toLowerCase()]||1);
  if(!Number.isFinite(v)||v<1e-6||v>1e15)bad(n,"value outside supported range");
  return v;
}
function formatValue(n){return n>=1e9?compact(n/1e9)+"b":n>=1e6?compact(n/1e6)+"m":n>=1e3?compact(n/1e3)+"k":compact(n)}
function compact(n){return String(Number(n.toFixed(1)))}
function normalizeType(source,mode){
  const first=source.split(/\r?\n/).find(l=>l.trim()&&!l.trim().startsWith("#"))?.trim();
  if(!first)throw new Error("empty design");
  if(!first.startsWith(mode+":"))throw new Error("first line must start with "+mode+":");
}
// The data is always parsed and validated. Visibility changes presentation only.
const components={
  checklist:{defaults:["title","frame","rows","icons"],all:["title","frame","rows","icons","status","details","progress","dividers","colors"]},
  delegation:{defaults:["title","frame","labels","connectors"],all:["title","frame","labels","connectors","avatars","icons","status","details","progress","colors"]},
  tree:{defaults:["title","frame","labels","connectors"],all:["title","frame","labels","connectors","icons","status","details","progress","colors"]},
  kanban:{defaults:["title","frame","headers","rows"],all:["title","frame","headers","rows","counts","status","details","icons","colors"]},
  research:{defaults:["title","frame","rows","icons","details","meters"],all:["title","frame","rows","icons","details","meters"]},
  decision:{defaults:["title","frame","total","options","details","warnings","risk"],all:["title","frame","total","options","details","warnings","risk"]},
  ...Object.fromEntries(["update","verdict","plan","draft","approval","changes","evidence","handoff","fit","blast","uptime","heatmap","funnel","week","build","tracker","correction"].map(k=>[k,{defaults:["title","frame","blocks"],all:["title","frame","blocks"]}])),
  resources:{defaults:["title","frame","headers","items","labels"],all:["title","frame","headers","items","labels","icons","details","colors","counts"]},
  board:{defaults:["title","frame","connectors","labels"],all:["title","frame","connectors","labels","icons","status","progress","details","agents","timings","metadata","chips","avatars","highlights","dividers"]},
  treemap:{defaults:["title","frame","tiles","labels","values","borders"],all:["title","frame","tiles","labels","values","categories","colors","total","borders"]},
  table:{defaults:["title","frame","headers","groups","rows"],all:["title","frame","headers","groups","rows","counts","totals","avatars","dividers","colors"]}
};
const aliases={detail:"details",agent:"agents",time:"timings",meta:"metadata",icon:"icons",highlight:"highlights",status_badges:"status"};
function setVisibility(d,operation,list,line){
  const names=list.split(/[\s,|]+/).filter(Boolean).map(x=>aliases[x.toLowerCase()]||x.toLowerCase());
  if(!names.length)bad(line,operation+" requires component names, all or none");
  for(const name of names){
    if(name==="all"){for(const k of components[d.type].all)operation==="show"?d.visible.add(k):d.visible.delete(k);continue}
    if(name==="none"){if(operation==="show")d.visible.clear();continue}
    if(!components[d.type].all.includes(name))bad(line,"unknown "+d.type+" component "+name+"; use "+components[d.type].all.join(", "));
    operation==="show"?d.visible.add(name):d.visible.delete(name);
  }
}
const extraModes=new Set(["delegation","tree","kanban","resources","checklist","research","decision","update","verdict","plan","draft","approval","changes","evidence","handoff","fit","blast","uptime","heatmap","funnel","week","build","tracker","correction"]);
function layoutAttrs(fields,n,allowed){
  const at=attributes(fields,n,allowed);
  for(const [key,v] of Object.entries(at))required(v,n,key);
  if(at.color&&!/^#[0-9a-f]{6}$/i.test(at.color))bad(n,"color must be #RRGGBB");
  if(at.status&&!Object.hasOwn(statuses,at.status))bad(n,"invalid status "+at.status);
  if(at.progress!==undefined&&(!/^\d{1,3}$/.test(at.progress)||Number(at.progress)>100))bad(n,"progress must be 0–100");
  return {...at,progress:at.progress===undefined?null:Number(at.progress)};
}
function layoutLine(d,s,key,rest,n){
  if(briefModes.has(d.type))return briefLine(d,key,rest,n);
  if(d.type==="research")return researchLine(d,key,rest,n);
  if(d.type==="decision")return decisionLine(d,key,rest,n);
  if(d.type==="checklist"){
    if(key!=="task"&&key!=="item")bad(n,"use task: Label | status=passed");
    if(d.items.length>=120)bad(n,"max 120 tasks");
    const [label,...fields]=parts(rest),at=layoutAttrs(fields,n,["status","detail","color"]);
    d.items.push({label:required(label,n,"task label"),...at,status:at.status||"idle"});return;
  }
  if(d.type==="tree"||d.type==="delegation"){
    const m=s.match(/^(node|owner|agent)\s+(.+)$/);
    if(m){
      const [role,content]=m.slice(1);
      if((d.type==="tree"&&role!=="node")||(d.type==="delegation"&&role==="node"))bad(n,"wrong node type for "+d.type);
      if(d.nodes.length>=60)bad(n,"max 60 nodes");
      const [id,label,...fields]=parts(content);
      if(!/^[A-Za-z][\w-]{0,63}$/.test(id))bad(n,"invalid node ID");
      if(d.nodes.some(x=>x.id===id))bad(n,"duplicate node "+id);
      const at=layoutAttrs(fields,n,["status","detail","icon","progress","color"]);
      d.nodes.push({id,role,label:required(label,n,"label"),...at,line:n});return;
    }
    if(s.includes("->")){
      const ids=s.split("->").map(x=>x.trim());
      if(ids.some(id=>!/^[A-Za-z][\w-]{0,63}$/.test(id)))bad(n,"invalid dependency");
      for(let j=1;j<ids.length;j++){if(d.edges.length>=120)bad(n,"max 120 connections");d.edges.push({from:ids[j-1],to:ids[j],line:n})}
      return;
    }
  }else{
    const kan=d.type==="kanban";
    if(key===(kan?"column":"group")){
      if(d.lanes.length>=12)bad(n,"max 12 groups");
      const [label,...fields]=parts(rest);
      let status="idle";
      if(kan&&fields.length&&!fields[0].includes("="))status=fields.shift();
      if(!Object.hasOwn(statuses,status))bad(n,"invalid column status");
      const at=layoutAttrs(fields,n,kan?["color"]:["color","columns","layout"]);
      if(at.columns&&!/^[1-4]$/.test(at.columns))bad(n,"columns must be 1–4");
      if(at.layout&&!["cards","icons"].includes(at.layout))bad(n,"layout must be cards or icons");
      d.lanes.push({label:required(label,n,"group label"),status,...at,items:[]});return;
    }
    if(key===(kan?"card":"item")){
      if(!d.lanes.length)bad(n,"define a "+(kan?"column":"group")+" first");
      if(d.lanes.reduce((sum,x)=>sum+x.items.length,0)>=120)bad(n,"max 120 items");
      const [label,...fields]=parts(rest);
      const at=layoutAttrs(fields,n,["status","icon","color","detail"]);
      d.lanes.at(-1).items.push({label:required(label,n,"item label"),...at});return;
    }
  }
  bad(n,"unexpected "+d.type+" directive");
}
function quantity(v,n,label){
  if(!/^\d+(?:\.\d{1,2})?$/.test(v)||Number(v)>1e12)bad(n,label+" must be a plain number with at most two decimals");
  return Number(v);
}
function researchLine(d,key,rest,n){
  if(key!=="step")bad(n,"use step: Label | status=passed");
  if(d.items.length>=40)bad(n,"max 40 steps");
  const [label,...fields]=parts(rest),at=attributes(fields,n,["status","detail","meter","unit"]);
  for(const v of Object.values(at))required(v,n,"attribute");
  const status=at.status||"idle";if(!Object.hasOwn(statuses,status))bad(n,"invalid status "+status);
  let meter=null;
  if(at.meter!==undefined){
    const [value,max,...extra]=at.meter.split("/");
    if(max===undefined||extra.length)bad(n,"meter uses used/capacity, e.g. meter=3.5/8");
    meter={value:quantity(value,n,"meter"),max:quantity(max,n,"meter")};
    if(!meter.max||meter.value>meter.max)bad(n,"meter value must be between 0 and a positive capacity");
  }else if(at.unit)bad(n,"unit requires meter");
  d.items.push({label:required(label,n,"step label"),status,detail:at.detail||"",meter,unit:at.unit||""});
}
function decisionLine(d,key,rest,n){
  if(key==="currency"){
    if(d.currency)bad(n,"duplicate currency");
    if(!/^[A-Z]{3}$/.test(rest))bad(n,"currency must be an ISO code");
    d.currency=rest;return;
  }
  if(key==="per"||key==="risk"){
    if(d[key])bad(n,"duplicate "+key);
    d[key]=required(rest,n,key);return;
  }
  if(key==="group"){
    if(d.lanes.length>=8)bad(n,"max 8 groups");
    d.lanes.push({label:required(rest,n,"group label"),items:[],line:n});return;
  }
  if(key!=="option")bad(n,"unexpected decision directive");
  const group=d.lanes.at(-1);if(!group)bad(n,"define a group first");
  if(group.items.length>=8)bad(n,"max 8 options per group");
  const [label,...fields]=parts(rest),at=attributes(fields,n,["price","approx","detail","warn","selected"]);
  for(const v of Object.values(at))required(v,n,"attribute");
  for(const k of ["approx","selected"])if(at[k]!==undefined&&!["yes","no"].includes(at[k]))bad(n,k+" must be yes or no");
  if(at.price===undefined)bad(n,"missing price");
  group.items.push({label:required(label,n,"option label"),cents:Math.round(quantity(at.price,n,"price")*100),approx:at.approx==="yes",selected:at.selected==="yes",detail:at.detail||"",warn:at.warn||""});
}
// Agent message cards: ordered blocks, shown in the order written.
const briefModes=new Set(["update","verdict","plan","draft","approval","changes","evidence","handoff","fit","blast","uptime","heatmap","funnel","week","build","tracker","correction"]);
// Chart-like modes accept their own directives besides title, section, note and next.
const chartKeys={fit:["need","option"],blast:["center","direct","indirect"],uptime:["service"],heatmap:["cols","row"],funnel:["stage"],week:["event"],correction:["was","now"]};
const DAYS=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const tones={good:"green",warn:"amber",bad:"red",info:"blue",muted:"muted"};
function count(v,n,label){
  if(!/^\d+(?:\.\d+)?$/.test(v||"")||Number(v)>1e12)bad(n,label+" must be a plain non-negative number");
  return Number(v);
}
function clock(v,n){
  const m=/^([01]?\d|2[0-4]):([0-5]\d)$/.exec(v);
  if(!m||Number(m[1])*60+Number(m[2])>1440)bad(n,"use 24-hour times, e.g. 09:00-10:30");
  return Number(m[1])*60+Number(m[2]);
}
function chartLine(d,key,rest,n){
  const a=parts(rest),has=k=>d.items.some(b=>b.kind===k),of=k=>d.items.filter(b=>b.kind===k).length;
  const need=(len,use)=>{if(a.length<len[0]||a.length>len[1]||!a[0])bad(n,use)};
  if(key==="need"){need([2,3],"need: 3.5 | GB | caption");if(has(key))bad(n,"duplicate need");d.items.push({kind:key,value:count(a[0],n,"need"),unit:required(a[1],n,"unit"),text:a[2]||""})}
  else if(key==="option"){need([2,2],"option: Label | 8");if(of(key)>=12)bad(n,"max 12 options");d.items.push({kind:key,text:a[0],value:count(a[1],n,"capacity")})}
  else if(key==="center"){need([1,1],"center: Label");if(has(key))bad(n,"duplicate center");d.items.push({kind:key,text:a[0]})}
  else if(key==="direct"||key==="indirect"){need([1,1],key+": Label");if(of(key)>=8)bad(n,"max 8 "+key+" items");d.items.push({kind:key,text:a[0]})}
  else if(key==="service"){
    need([2,2],"service: Label | ....!..x (. ok, ! degraded, x down, - no data)");
    const days=a[1].replace(/\s/g,"");
    if(!/^[.!x-]{1,90}$/.test(days))bad(n,"days use . ! x - (1 to 90)");
    if(of(key)>=12)bad(n,"max 12 services");d.items.push({kind:key,text:a[0],days});
  }else if(key==="cols"){need([2,16],"cols: A | B | C (2-16)");if(has(key))bad(n,"duplicate cols");d.items.push({kind:key,names:a})}
  else if(key==="row"){
    const head=d.items.find(b=>b.kind==="cols");if(!head)bad(n,"define cols before rows");
    const values=(a[1]||"").split(/[\s,]+/).filter(Boolean).map(v=>count(v,n,"cell"));
    if(values.length!==head.names.length)bad(n,"row needs "+head.names.length+" values");
    if(of("cells")>=20)bad(n,"max 20 rows");d.items.push({kind:"cells",text:required(a[0],n,"row label"),values});
  }else if(key==="stage"){
    need([2,2],"stage: Label | 1200");const value=count(a[1],n,"stage value");
    const last=d.items.filter(b=>b.kind===key).at(-1);
    if(last&&value>last.value)bad(n,"funnel stages cannot grow");
    if(of(key)>=10)bad(n,"max 10 stages");d.items.push({kind:key,text:a[0],value});
  }else if(key==="was"||key==="now"){
    if(has(key))bad(n,"duplicate "+key);d.items.push({kind:key,text:required(rest,n,key)});
  }else{
    need([3,3],"event: Mon | 09:00-10:30 | Label");
    const day=DAYS.indexOf(a[0]),times=a[1].split("-");
    if(day<0||times.length!==2)bad(n,"event: Mon | 09:00-10:30 | Label");
    const from=clock(times[0].trim(),n),to=clock(times[1].trim(),n);
    if(to<=from)bad(n,"event must end after it starts");
    if(of("event")>=40)bad(n,"max 40 events");d.items.push({kind:"event",day,from,to,text:required(a[2],n,"event label")});
  }
}
const rowStates={done:["passed","blue"],yes:["passed","green"],no:["failed","red"],warn:["blocked","amber"],todo:[null,"muted"],running:["running","blue"]};
const MONTHS=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function briefLine(d,key,rest,n){
  if(d.items.length>=60)bad(n,"max 60 lines");
  if(chartKeys[d.type]?.includes(key))return chartLine(d,key,rest,n);
  if(["section","note","next","text"].includes(key)){d.items.push({kind:key,text:required(rest,n,key)});return}
  const [first,...fields]=parts(rest);
  if(key==="hero"){
    if(fields.length>1)bad(n,"hero: Value | caption");
    d.items.push({kind:key,text:required(first,n,"hero value"),caption:fields[0]||""});return;
  }
  if(key==="months"){
    const [count,each,...extra]=fields,start=MONTHS.indexOf(first);
    if(start<0||!/^\d{1,2}$/.test(count||"")||Number(count)<1||Number(count)>24||extra.length)bad(n,"months: Jan | 10 | $300 (1-24 months)");
    d.items.push({kind:key,start,count:Number(count),each:required(each,n,"amount per month")});return;
  }
  if(key==="row"){
    const at=attributes(fields,n,["detail","value","state","tag","was","tone"]);
    if(at.tone&&!Object.hasOwn(tones,at.tone))bad(n,"tone must be "+Object.keys(tones).join(", "));
    if(at.was&&!at.value)bad(n,"was requires value");
    for(const v of Object.values(at))required(v,n,"attribute");
    if(at.state&&!Object.hasOwn(rowStates,at.state))bad(n,"state must be "+Object.keys(rowStates).join(", "));
    d.items.push({kind:key,text:required(first,n,"row label"),detail:at.detail||"",value:at.value||"",state:at.state||"",tag:at.tag||"",was:at.was||"",tone:at.tone||""});return;
  }
  bad(n,"use hero, section, row, months, text, note or next"+(chartKeys[d.type]?", or "+chartKeys[d.type].join(", "):""));
}
function validateLayout(d){
  if(briefModes.has(d.type)){
    if(!d.items.length)throw new Error(d.type+" requires content");
    for(const key of chartKeys[d.type]||[]){
      if(key!=="indirect"&&key!=="direct"&&!d.items.some(b=>b.kind===(key==="row"?"cells":key)))throw new Error(d.type+" requires "+key);
    }
    if(d.type==="blast"&&!d.items.some(b=>b.kind==="direct"||b.kind==="indirect"))throw new Error("blast requires direct or indirect items");
    return;
  }
  if(d.type==="research"){if(!d.items.length)throw new Error("research requires steps");return}
  if(d.type==="decision"){
    if(!d.lanes.length)throw new Error("decision requires groups");
    for(const g of d.lanes)if(g.items.filter(o=>o.selected).length!==1)bad(g.line,"each group needs exactly one option with selected=yes");
    return;
  }
  if(d.type==="checklist"){if(!d.items.length)throw new Error("checklist requires tasks");return}
  if(d.type==="kanban"||d.type==="resources"){
    if(!d.lanes.length)throw new Error(d.type+" requires groups");
    return;
  }
  if(!d.nodes.length)throw new Error(d.type+" requires nodes");
  const ids=new Map(d.nodes.map(n=>[n.id,n])),parents=new Map(),pairs=new Set();
  for(const e of d.edges){
    const a=ids.get(e.from),b=ids.get(e.to),k=e.from+"->"+e.to;
    if(!a||!b)bad(e.line,"unknown dependency "+k);
    if(pairs.has(k))bad(e.line,"duplicate dependency "+k);
    if(d.type==="delegation"&&(a.role!=="owner"||b.role!=="agent"))bad(e.line,"connect owner -> agent");
    if(parents.has(e.to))bad(e.line,"a node may have only one parent");
    parents.set(e.to,e.from);pairs.add(k);
  }
  if(d.type==="delegation"){
    if(!d.nodes.some(n=>n.role==="owner"))throw new Error("delegation requires an owner");
    for(const n of d.nodes)if(n.role==="agent"&&!parents.has(n.id))bad(n.line,"agent requires an owner");
  }else{
    topological(d.nodes,d.edges);
    const roots=d.nodes.filter(n=>!parents.has(n.id));
    if(roots.length!==1)throw new Error("tree requires exactly one root");
    d.root=roots[0].id;
  }
}
export function parseDesign(source,mode){
  if(!Object.hasOwn(components,mode))throw new Error("unknown layout "+mode);
  normalizeType(source,mode);
  const d={type:mode,title:"",theme:"dark",visible:new Set(components[mode].defaults),steps:[],edges:[],meta:[],items:[],columns:[],groups:[],nodes:[],lanes:[],total:null,avatar:null};
  let group=null;const seen=new Set();
  for(const [i,raw] of source.split(/\r?\n/).entries()){
    const n=i+1,s=raw.trim();if(!s||s.startsWith("#"))continue;
    const colon=s.indexOf(":"),key=colon<0?"":s.slice(0,colon).trim(),rest=colon<0?"":s.slice(colon+1).trim();
    if(key===mode){if(d.title)bad(n,"duplicate title");d.title=required(rest,n,"title");continue}
    if(key==="theme"){if(seen.has(key))bad(n,"duplicate theme");if(!palettes[rest])bad(n,"theme must be light or dark");d.theme=rest;seen.add(key);continue}
    if(key==="show"||key==="hide"){setVisibility(d,key,rest,n);continue}
    if(extraModes.has(mode)){layoutLine(d,s,key,rest,n);continue}
    if(mode==="board"){
      if(s.startsWith("step ")){
        if(d.steps.length>=MAX_STEPS)bad(n,"too many steps");
        const a=parts(s.slice(5)),id=a.shift(),title=required(a.shift(),n,"step title");
        if(!/^[A-Za-z][\w-]{0,63}$/.test(id))bad(n,"invalid step ID");
        if(d.steps.some(x=>x.id===id))bad(n,"duplicate step "+id);
        const at=attributes(a,n,["status","agent","detail","time"]);
        const status=at.status||"idle";if(!statuses[status])bad(n,"invalid status "+status);
        for(const v of Object.values(at))required(v,n,"attribute");
        d.steps.push({id,title,status,agent:at.agent||"",detail:at.detail||"",time:at.time||"",line:n});continue;
      }
      if(key==="meta"){
        const [label,v,...extra]=parts(rest);if(extra.length||d.meta.length>=8)bad(n,"meta uses label | value (max 8)");
        d.meta.push({label:required(label,n,"meta label"),value:required(v,n,"meta value")});continue;
      }
      if(s.includes("->")){
        const ids=s.split("->").map(x=>x.trim());
        if(ids.some(id=>!/^[A-Za-z][\w-]{0,63}$/.test(id)))bad(n,"invalid dependency; use a -> b");
        for(let j=1;j<ids.length;j++){if(d.edges.length>=300)bad(n,"too many dependencies");d.edges.push({from:ids[j-1],to:ids[j],line:n})}continue;
      }
    } else if(mode==="treemap"&&key==="item"){
      if(d.items.length>=MAX_ITEMS)bad(n,"too many tiles");
      const [title,v,...a]=parts(rest);const at=attributes(a,n,["kind"]);
      d.items.push({title:required(title,n,"tile label"),value:value(v||"",n),kind:required(at.kind||"other",n,"kind")});continue;
    } else if(mode==="table"){
      if(key==="columns"){
        if(d.columns.length)bad(n,"duplicate columns");
        d.columns=parts(rest);if(d.columns.length<2||d.columns.length>MAX_COLS||d.columns.some(x=>!x)||new Set(d.columns).size!==d.columns.length)bad(n,"use 2–8 unique column names");continue;
      }
      if(key==="total"){
        if(d.total)bad(n,"duplicate total");
        const [column,currency,...extra]=parts(rest);
        if(extra.length||!column)bad(n,"total: Column | USD");
        if(currency&&!/^[A-Z]{3}$/.test(currency))bad(n,"currency must be an ISO code");
        try{if(currency)new Intl.NumberFormat("en-US",{style:"currency",currency})}catch{bad(n,"invalid currency")}
        d.total={column,currency:currency||""};continue;
      }
      if(key==="avatar"){if(d.avatar)bad(n,"duplicate avatar column");d.avatar=rest;continue}
      if(key==="group"){
        const [name,tone,...extra]=parts(rest);if(extra.length||d.groups.length>=50)bad(n,"group: Label | status");
        if(!statuses[tone||"idle"])bad(n,"invalid group status");
        group={name:required(name,n,"group label"),status:tone||"idle",rows:[],line:n};d.groups.push(group);continue;
      }
      if(key==="row"){
        if(!d.columns.length)bad(n,"define columns before rows");
        if(!group){group={name:"",status:"idle",rows:[],line:n};d.groups.push(group)}
        const row=parts(rest);if(row.length!==d.columns.length)bad(n,"row must have "+d.columns.length+" values");
        if(d.groups.reduce((v,g)=>v+g.rows.length,0)>=MAX_ROWS)bad(n,"too many rows");
        group.rows.push({cells:row,line:n});continue;
      }
    }
    bad(n,"unexpected "+mode+" directive");
  }
  if(!d.title)throw new Error("missing "+mode+" title");
  if(extraModes.has(mode)){validateLayout(d);return d}
  if(mode==="board"){
    if(!d.steps.length)throw new Error("board requires at least one step");
    if(!d.edges.length) for(let i=1;i<d.steps.length;i++)d.edges.push({from:d.steps[i-1].id,to:d.steps[i].id,line:d.steps[i].line});
    const ids=new Map(d.steps.map(s=>[s.id,s]));
    const pairs=new Set();
    for(const e of d.edges){if(!ids.has(e.from)||!ids.has(e.to))bad(e.line,"unknown dependency "+e.from+" -> "+e.to);
      const k=e.from+"->"+e.to;if(pairs.has(k))bad(e.line,"duplicate dependency "+k);pairs.add(k)}
    d.steps=topological(d.steps,d.edges);
  }
  if(mode==="treemap"&&!d.items.length)throw new Error("treemap requires at least one item");
  if(mode==="table"){
    if(!d.columns.length||!d.groups.some(g=>g.rows.length))throw new Error("table requires columns and rows");
    if(d.avatar&&!d.columns.includes(d.avatar))throw new Error("unknown avatar column "+d.avatar);
    if(d.total){
      const col=d.columns.indexOf(d.total.column);if(col<0)throw new Error("unknown total column "+d.total.column);
      if(col!==d.columns.length-1)throw new Error("total column must be last");
      d.total.index=col;
      for(const g of d.groups)for(const r of g.rows){
        const v=r.cells[col];
        if(!/^-?\d+(?:\.\d{1,2})?$/.test(v)||!Number.isFinite(Number(v))||Math.abs(Number(v))>1e12)bad(r.line,"total column requires plain numeric values with at most two decimal places");
        const cents=Math.round(Number(v)*100);
        if(!Number.isSafeInteger(cents))bad(r.line,"numeric value exceeds safe range");
        r.amount=cents;
      }
      for(const g of d.groups)if(!Number.isSafeInteger(g.rows.reduce((a,r)=>a+r.amount,0)))bad(g.line,"group total exceeds safe range");
    }
  }
  return d;
}
export function topological(nodes,edges){
  const remaining=new Map(nodes.map(x=>[x.id,0])),next=new Map(nodes.map(x=>[x.id,[]]));
  for(const e of edges){remaining.set(e.to,remaining.get(e.to)+1);next.get(e.from).push(e.to)}
  const ordered=[];const done=new Set();
  while(ordered.length<nodes.length){
    const n=nodes.find(x=>!done.has(x.id)&&remaining.get(x.id)===0);if(!n)throw new Error("dependencies contain a cycle");
    ordered.push(n);done.add(n.id);
    for(const v of next.get(n.id))remaining.set(v,remaining.get(v)-1)
  }return ordered;
}
// Fit glyphs conservatively so labels do not overflow their allocated space.
function measured(s,size=13){return Array.from(s).reduce((a,c)=>a+(METRICS[c.codePointAt(0)]??(c.codePointAt(0)>0x2e80?1.05:.62)),0)*size*1.05}
function fit(s,width,size=13){
  if(measured(s,size)<=width)return s;
  if(measured("…",size)>width)return "";
  let out="";
  for(const c of s){if(measured(out+c+"…",size)>width)break;out+=c;}
  return out+"…";
}
function wrap(s,width,size=13,maxLines=4){
  const words=s.split(/\s+/),out=[];let l="";
  for(let w of words){
    if(l&&measured(l+" "+w,size)>width){out.push(l);l=""}
    while(w&&measured(w,size)>width){
      let part="";
      for(const c of w){if(part&&measured(part+c,size)>width)break;part+=c}
      if(!part)break;
      out.push(part);w=w.slice(part.length)
    }
    if(w)l+=(l?" ":"")+w;
  }
  if(l)out.push(l);
  if(out.length>maxLines){out.length=maxLines;out[maxLines-1]=fit(out[maxLines-1]+"…",width,size)}
  return out;
}
function badge(x,y,status,p){
  const [label,color]=statuses[status],c=p[color];
  // Unlike wrapped labels, a pill needs snug intrinsic sizing, not the
  // conservative 5% width allowance. Account for the SVG letter spacing.
  const padding=7,textX=18,textAdvance=measured(label,12)/1.05-Array.from(label).length*.12;
  const w=textX+textAdvance+padding;
  return {width:w,svg:rect(x,y,w,23,tint(c,"17",p.card),"none",6)+circle(x+padding+3,y+11.5,3,c)+text(x+textX,y+16.5,label,c,12,500)};
}
function avatar(x,y,agent,p,override){
  const hues=["blue","purple","cyan","amber","green"],v=Array.from(agent).reduce((a,c)=>Math.imul(a^c.codePointAt(0),16777619)>>>0,2166136261);
  const c=override||p[hues[v%hues.length]];
  return rect(x,y,22,22,tint(c,"20",p.card),"none",7)+text(x+11,y+15,Array.from(agent)[0]?.toUpperCase()||"?",c,11,550,'text-anchor="middle"');
}
function svgRoot(w,h,p,body,title,opts={}){
  if(opts.bodyOnly)return {w,h,body};
  const max=Number(opts.width||0);if(!Number.isFinite(max)||max<0||!Number.isInteger(max))throw new Error("width must be a nonnegative integer");// crop trims that many units from every side, so pop-up cards end at their own edge.
  const crop=opts.crop||0,vw=w-crop*2,vh=h-crop*2,scale=max>0?Math.min(1,max/Math.max(vw,vh)):1;
  const realW=Math.max(1,Math.floor(vw*scale)),realH=Math.max(1,Math.floor(vh*scale));
  const bg=opts.transparent?"none":opts.bg||p.page;
  if(bg!=="none"&&!/^#[0-9a-f]{3}([0-9a-f]{3})?([0-9a-f]{2})?$/i.test(bg)&&!/^transparent$/i.test(bg))throw new Error("custom design background must be a hex color or transparent");
  return {width:realW,height:realH,svg:'<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="'+escape(title)+'" width="'+realW+'" height="'+realH+'" viewBox="'+crop+' '+crop+' '+vw+' '+vh+'" font-family="'+FONT+'"><title>'+escape(title)+'</title><defs><style>'+fontCSS+'text{font-variant-numeric:tabular-nums;letter-spacing:-0.12px}</style></defs>'+rect(0,0,w,h,bg)+body+'</svg>'};
}
function board(d,p,opts){
  const on=k=>d.visible.has(k);
  const index=new Map(d.steps.map((s,i)=>[s.id,i]));
  const routed=on("connectors")?d.edges.map(e=>({...e,a:index.get(e.from),b:index.get(e.to)})).sort((a,b)=>a.a-b.a||a.b-b.b):[];
  const ends=[];
  for(const e of routed){
    if(e.b===e.a+1){e.lane=0;continue}
    let lane=ends.findIndex(end=>end<=e.a);if(lane<0)lane=ends.length;
    ends[lane]=e.b;e.lane=lane+1;
  }
  if(ends.length>30)throw new Error("board is too wide with simultaneous dependencies; split it into smaller boards");
  const rail=on("connectors")?ends.length*12+30:0;
  const textDemand=Math.max(0,...d.steps.flatMap(s=>[on("labels")?measured(s.title,15):0,on("details")?measured(s.detail,13):0,on("agents")?measured(s.agent,12):0]));
  const statusSpace=on("status")?110:18;
  const headingWidth=on("title")?Math.min(600,measured(d.title,20))+(on("progress")?220:56)+(on("icons")?42:0):0;
  const width=Math.max(on("progress")?440:300,rail+statusSpace+Math.min(430,textDemand)+68,headingWidth);
  const tx=26+rail,titleWidth=width-tx-statusSpace-18;
  const header=on("title")||on("icons")||on("progress");
  const headingLines=on("title")?wrap(d.title,width-(on("icons")?68:26)-(on("progress")?185:26),20,4):[];
  let y=header?(on("progress")?85:66)+Math.max(0,headingLines.length-1)*24:25;
  const rows=d.steps.map(s=>{
    const titleLines=on("labels")?wrap(s.title,titleWidth,15,3):[];
    const detailLines=on("details")&&s.detail?wrap(s.detail,titleWidth,13,4):[];
    const supporting=[on("agents")?s.agent:"",on("timings")?s.time:""].filter(Boolean).join(" · ");
    const h=Math.max(32,12+titleLines.length*19+detailLines.length*17+(supporting?16:0));
    const row={s,y,h,cy:y+17,titleLines,detailLines,supporting};y+=h+4;return row;
  });
  const meta=on("metadata")?d.meta:[];
  let h=y+20+meta.length*26+(meta.length?18:0);
  const agents=on("chips")?[...new Set(d.steps.map(s=>s.agent).filter(Boolean))]:[];
  const chips=[];let cx=26,cy=h;
  for(const a of agents){
    const name=fit(a,136,13),cw=(on("avatars")?38:20)+measured(name,13);
    if(cx+cw>width-26){cx=26;cy+=31}
    chips.push({a,name,x:cx,y:cy,w:cw});cx+=cw+7;
  }
  if(chips.length)h=cy+46;
  const passed=d.steps.filter(s=>s.status==="passed").length,percent=Math.round(passed/d.steps.length*100);
  let body=on("frame")?rect(12,12,width-24,h-24,p.card,p.border,15):"";
  if(on("highlights"))body+='<defs><linearGradient id="active-row"><stop offset="0" stop-color="'+tint(p.blue,"16",p.card)+'"/><stop offset="1" stop-color="'+p.surface+'"/></linearGradient></defs>';
  const titleX=on("icons")?68:26;
  if(on("icons"))body+=rect(26,26,30,30,tint(p.blue,"20",p.card),"none",9)+rect(35,35,12,12,p.blue,"none",3);
  if(on("title"))headingLines.forEach((l,i)=>{body+=text(titleX,46+i*24,l,p.ink,20,550)});
  if(on("progress")){
    body+=rect(width-172,34,100,7,p.track,"none",4)+rect(width-172,34,percent,7,p.green,"none",4)+text(width-26,42,percent+"%",p.muted,13,450,'text-anchor="end"');
    body+=text(titleX,64+Math.max(0,headingLines.length-1)*24,passed+" of "+d.steps.length+" complete",p.muted,12);
  }
  if(header&&on("dividers"))body+=line(26,y-10,width-26,y-10,p.border);
  const rootX=38;
  for(const e of routed){
    const a=rows[e.a].cy,b=rows[e.b].cy,c=rootX+e.lane*12;
    const from=d.steps[e.a].status,to=d.steps[e.b].status;
    const inactive=tint(p.muted,"70",p.card);
    const stroke=on("status")?(to==="passed"?(from==="passed"?p.green:inactive):to==="idle"?inactive:p[statuses[to][1]]):p.line;
    body+='<path d="M '+rootX+' '+a+' C '+rootX+' '+(a+10)+' '+c+' '+(a+9)+' '+c+' '+(a+16)+' L '+c+' '+(b-16)+' C '+c+' '+(b-6)+' '+rootX+' '+(b-8)+' '+rootX+' '+b+'" stroke="'+stroke+'" stroke-width="1.6" fill="none" stroke-linecap="round" opacity="0.88"><title>'+escape(e.from+" → "+e.to)+'</title></path>';
  }
  for(const row of rows){
    const s=row.s,col=on("status")?p[statuses[s.status][1]]:p.blue;
    if(on("highlights")&&s.status==="running")body+=rect(tx-8,row.y-1,width-tx-12,row.h,"url(#active-row)",tint(p.blue,"80",p.card),8);
    if(on("connectors"))body+=circle(rootX,row.cy,4,col,p.card);
    let ty=row.y+20;
    for(const l of row.titleLines){body+=text(tx,ty,l,p.ink,15,500);ty+=19}
    for(const l of row.detailLines){body+=text(tx,ty,l,p.muted,13);ty+=17}
    if(row.supporting)body+=text(tx,ty,fit(row.supporting,titleWidth,12),p.muted,12);
    if(on("status")){const b=badge(0,row.y+5,s.status,p);body+='<g transform="translate('+(width-26-b.width)+' 0)">'+b.svg+'</g>'}
  }
  let my=y+10;
  if(meta.length&&on("dividers"))body+=line(26,my,width-26,my,p.border);
  my+=23;
  const ml=Math.min(152,Math.floor(width*.35));
  for(const m of meta){body+=text(26,my,fit(m.label,ml-8,13),p.muted,13)+text(26+ml,my,fit(m.value,width-ml-52,14),p.ink,14,500);my+=26}
  for(const c of chips){
    body+=rect(c.x,c.y,c.w,26,p.surface,p.border,13);
    if(on("avatars"))body+=avatar(c.x+2,c.y+2,c.a,p);
    body+=text(c.x+(on("avatars")?30:10),c.y+17,c.name,p.ink,13,450);
  }
  return svgRoot(width,h,p,body,d.title,opts);
}
// Squarified, area-proportional treemap; deterministic order for equal values.
export function squarify(items,x,y,w,h){
  const sum=items.reduce((a,i)=>a+i.value,0);
  if(!Number.isFinite(sum)||sum<=0)throw new Error("invalid tile sum");
  const todo=items.map((i,j)=>({...i,order:j,area:i.value/sum*w*h})).sort((a,b)=>b.area-a.area||a.order-b.order);
  const rects=[];
  const worst=(row,side)=>{
    const s=row.reduce((a,i)=>a+i.area,0),areas=row.map(i=>i.area),max=Math.max(...areas),min=Math.min(...areas);
    return Math.max(side*side*max/(s*s),s*s/(side*side*min));
  };
  let row=[];
  while(todo.length){
    const side=Math.min(w,h);
    if(side<1e-8){break}
    if(!row.length||worst([...row,todo[0]],side)<=worst(row,side)){row.push(todo.shift());continue}
    layout();
  }if(row.length&&w>1e-8&&h>1e-8)layout();
  return rects;
  function layout(){
    const area=row.reduce((a,i)=>a+i.area,0);
    if(w>=h){const rw=Math.min(w,area/h);let cy=y;for(const i of row){const rh=i.area/rw;rects.push({...i,x,y:cy,w:rw,h:rh});cy+=rh}x+=rw;w-=rw}
    else{const rh=Math.min(h,area/w);let cx=x;for(const i of row){const rw=i.area/rh;rects.push({...i,x:cx,y,w:rw,h:rh});cx+=rw}y+=rh;h-=rh}
    row=[];
  }
}
function treemap(d,p,opts){
  const on=k=>d.visible.has(k),w=680,h=on("title")||on("total")?460:425,sum=d.items.reduce((a,i)=>a+i.value,0);
  let body=on("frame")?rect(12,12,w-24,h-24,p.card,p.border,14):"";
  if(on("title"))body+=text(28,42,fit(d.title,on("total")?480:w-56,20),p.ink,20,550);
  if(on("total"))body+=text(w-30,42,formatValue(sum)+" total",p.muted,14,450,'text-anchor="end"');
  const top=on("title")||on("total")?58:23;
  const tiles=squarify(d.items,24,top,w-48,h-top-28);
  for(const t of tiles){
    const gap=Math.min(2,t.w/3,t.h/3),x=t.x+gap/2,y=t.y+gap/2,tw=t.w-gap,th=t.h-gap;
    if(tw<=0||th<=0)continue;
    const col=on("colors")?p[categories[t.kind.toLowerCase()]||"muted"]:p.muted,r=Math.min(10,tw/4,th/4);
    const label=[on("labels")?t.title:"",on("values")?formatValue(t.value):"",on("categories")?t.kind:""].filter(Boolean).join(" · ");
    body+='<g>'+ (label?'<title>'+escape(label)+'</title>':"");
    if(on("tiles"))body+=rect(x,y,tw,th,on("colors")?tint(col,"20",p.card):p.surface,on("borders")?tint(col,"50",p.card):"none",r);
    if(tw>42&&th>26){
      let ty=y+18;
      if(on("labels"))for(const l of wrap(t.title,tw-16,14,th>55?2:1)){body+=text(x+8,ty,l,on("colors")?col:p.ink,14,500);ty+=17}
      const secondary=[on("values")?formatValue(t.value):"",on("categories")?t.kind:""].filter(Boolean).join(" · ");
      if(secondary&&ty+2<y+th)body+=text(x+8,ty,fit(secondary,tw-16,12),p.muted,12,400);
    }
    body+='</g>';
  }
  return svgRoot(w,h,p,body,d.title,opts);
}
function fmtAmount(cents,total){const n=cents/100;return total.currency?new Intl.NumberFormat("en-US",{style:"currency",currency:total.currency,maximumFractionDigits:2,minimumFractionDigits:0}).format(n):new Intl.NumberFormat("en-US",{maximumFractionDigits:2}).format(n)}
function table(d,p,opts){
  const on=k=>d.visible.has(k);
  const numericWidth=d.total?Math.max(150,...d.groups.flatMap(g=>[g.rows.reduce((a,r)=>a+r.amount,0),...g.rows.map(r=>r.amount)]).map(v=>fmtAmount(v,d.total).length*9+36)):150;
  const w=Math.max(540,d.columns.length*numericWidth+56);
  const start=on("title")?60:28;
  let y=start+(on("headers")?28:0);
  const h=y+d.groups.reduce((a,g)=>a+(g.name&&on("groups")?33:0)+(on("rows")?g.rows.length*36:0)+6,0)+25;
  let b=on("frame")?rect(12,12,w-24,h-24,p.card,p.border,14):"";
  if(on("title"))b+=text(28,42,fit(d.title,w-56,20),p.ink,20,550);
  const left=28,cw=(w-56)/d.columns.length;
  if(on("headers"))d.columns.forEach((c,i)=>{const numeric=d.total&&i===d.total.index;b+=text(left+i*cw+(numeric?cw-8:8),start+12,fit(c,cw-16,13),p.muted,13,450,numeric?'text-anchor="end"':"")});
  for(const g of d.groups){
    if(g.name&&on("groups")){
      const color=on("colors")?p[statuses[g.status][1]]:p.muted,sum=d.total?g.rows.reduce((a,r)=>a+r.amount,0):0;
      b+=rect(left,y,w-left*2,28,on("colors")?tint(color,"16",p.card):p.surface,"none",6);
      if(on("colors"))b+=circle(left+12,y+14,3,color);
      b+=text(left+(on("colors")?23:8),y+19,fit(g.name,cw*1.2,14),color,14,500);
      if(on("counts"))b+=text(left+cw*1.35,y+19,String(g.rows.length),p.muted,13);
      if(d.total&&on("totals"))b+=text(w-left-8,y+19,fmtAmount(sum,d.total),p.ink,14,500,'text-anchor="end"');
      y+=33;
    }
    if(on("rows"))for(const row of g.rows){
      row.cells.forEach((v,i)=>{
        const x=left+i*cw+8;
        if(d.total&&i===d.total.index)b+=text(x+cw-16,y+23,fmtAmount(row.amount,d.total),p.ink,15,450,'text-anchor="end"');
        else if(on("avatars")&&d.avatar===d.columns[i]&&v)b+=avatar(x,y+6,v,p)+text(x+29,y+23,fit(v,cw-43,15),p.ink,15,400);
        else b+=text(x,y+23,fit(v,cw-16,15),p.ink,15,400)
      });
      if(on("dividers"))b+=line(left,y+35,w-left,y+35,p.border,'opacity=".45"');
      y+=36;
    }
    y+=6;
  }
  return svgRoot(w,h,p,b,d.title,opts);
}
// Vector marks use a centered 12×12 coordinate system. No font glyphs,
// text baselines, or platform-dependent fallback fonts participate.
function statusMark(cx,cy,status,color,scale=1){
  const strokes={
    passed:'<path d="M -4.8 .2 L -1.2 3.8 L 4.8 -3.8"/>',
    failed:'<path d="M -3.7 -3.7 L 3.7 3.7 M 3.7 -3.7 L -3.7 3.7"/>',
    running:'<circle cx="0" cy="0" r="4.6" stroke-dasharray="21 8" transform="rotate(-65)"/>',
    blocked:'<path d="M 0 -4 L 0 .6"/><circle cx="0" cy="3.6" r=".9" fill="currentColor" stroke="none"/>',
    next:'<path d="M -4 0 H 4 M 1 -3 L 4 0 L 1 3"/>',
    idle:'<circle cx="0" cy="-3.8" r="1" fill="currentColor" stroke="none"/><circle cx="0" cy="0" r="1" fill="currentColor" stroke="none"/><circle cx="0" cy="3.8" r="1" fill="currentColor" stroke="none"/>'
  };
  return '<g data-status-mark="'+status+'" transform="translate('+num(cx)+' '+num(cy)+') scale('+scale+')" color="'+color+'" fill="none" stroke="'+color+'" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+strokes[status]+'</g>';
}
function contrastInk(hex){
  const channels=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  const l=.2126*channels[0]+.7152*channels[1]+.0722*channels[2];
  return l>.179?"#141414":"#ffffff";
}
function miniIcon(x,y,label,p,color=p.muted){
  const initials=fit(label||"•",22,11);
  return rect(x,y,28,28,tint(color,"18",p.card),tint(color,"45",p.card),7)+text(x+14,y+18,initials,color,11,650,'text-anchor="middle"');
}
function checklist(d,p,opts){
  const on=k=>d.visible.has(k),iconSpace=on("icons")?34:0,statusSpace=on("status")?112:0;
  const content=Math.max(200,...d.items.map(t=>Math.max(measured(t.label,15),on("details")?measured(t.detail||"",13):0)));
  const w=Math.ceil(Math.max(320,Math.min(640,content+iconSpace+statusSpace+60),on("title")?Math.min(640,measured(d.title,20)+64):0));
  const width=w-60-iconSpace-statusSpace,heading=on("title")?wrap(d.title,w-52,20,4):[];
  const header=heading.length?34+heading.length*24:on("progress")?34:24;
  let y=header+(on("progress")?21:0),body="";
  const complete=d.items.filter(t=>t.status==="passed").length;
  if(on("title"))heading.forEach((l,i)=>{body+=text(26,40+i*24,l,p.ink,20,550)});
  if(on("progress")){
    const ratio=complete/d.items.length;
    body+=rect(26,header-3,w-140,5,p.track,"none",3)+rect(26,header-3,(w-140)*ratio,5,p.green,"none",3)+text(w-26,header+4,complete+"/"+d.items.length,p.muted,12,450,'text-anchor="end"');
  }
  if(on("rows"))for(const task of d.items){
    const col=layoutColor(d,task,p,p[statuses[task.status][1]]);
    const labels=wrap(task.label,width,15,4),details=on("details")&&task.detail?wrap(task.detail,width,13,4):[];
    const h=Math.max(38,14+labels.length*19+details.length*16),cy=y+18;
    if(task.status==="running")body+=rect(18,y,w-36,h-2,p.surface,"none",10);
    if(on("icons")){
      const filled=task.status==="passed";
      body+=rect(27,cy-11,22,22,filled?col:p.tile,filled?col:p.ring,7);
      if(task.status!=="idle")body+=statusMark(37.5,cy+.5,task.status,filled?contrastInk(col):col,.95);
    }
    let ty=y+23;const tx=27+iconSpace;
    for(const l of labels){body+=text(tx,ty,l,p.ink,15,450);ty+=19}
    for(const l of details){body+=text(tx,ty,l,p.muted,13,400);ty+=16}
    if(on("status")){const b=badge(0,y+6,task.status,p);body+='<g transform="translate('+(w-26-b.width)+' 0)">'+b.svg+'</g>'}
    if(on("dividers"))body+=line(26,y+h,w-26,y+h,p.border);
    y+=h;
  }
  const height=Math.max(90,y+26);
  if(on("frame"))body=rect(12,12,w-24,height-24,p.card,p.border,14)+body;
  return svgRoot(w,height,p,body,d.title,opts);
}
// Research and decision cards: a tinted shell carrying the title, with a raised
// white panel inside. Radii are concentric: 22 shell, 16 panel, 10 rows.
const softPalettes={
  light:{page:"#ffffff",shell:"#f4f4f5",card:"#ffffff",ring:"#e6e6e8",surface:"#f2f2f4",strong:"#e4e4e7",tile:"#ffffff",ink:"#18181b",muted:"#6e6e76",blue:"#3d6dff",green:"#23875a",amber:"#b26a00",red:"#cf3b40",purple:"#5b4fe0",shadow:".09"},
  dark:{page:"#0a0a0b",shell:"#19191b",card:"#0d0d0d",ring:"#2a2a2d",surface:"#18181a",strong:"#262629",tile:"#1c1c1f",ink:"#ededed",muted:"#8f8f8f",blue:"#5b8cff",green:"#45d483",amber:"#f7b955",red:"#ff6166",purple:"#a49bff",shadow:".5"},
};
// Native modes use the soft surface; the flowchart renderer keeps `palettes`.
const nativePalettes=Object.fromEntries(["light","dark"].map(k=>{
  const soft=softPalettes[k];
  return [k,{...palettes[k],...soft,border:soft.ring,track:soft.strong}];
}));
function softShell(d,w,panelHeight,titleLines,p){
  const top=titleLines.length?26+titleLines.length*20:6,h=top+panelHeight+18;
  let b='<defs><filter id="lift" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="#000000" flood-opacity="'+p.shadow+'"/></filter></defs>';
  b+=rect(12,12,w-24,h-24,p.shell,"none",22);
  titleLines.forEach((l,i)=>{b+=text(34,38+i*20,l,p.ink,14,550)});
  b+=rect(18,top,w-36,panelHeight,p.card,p.ring,16,'filter="url(#lift)"');
  return {top,height:h,svg:b};
}
function research(d,p,opts){
  const on=k=>d.visible.has(k),w=480,x=24,rw=w-48,tx=on("icons")?x+46:x+12,width=w-tx-100;
  const title=on("title")?wrap(d.title,w-68,14,3):[];
  const rows=(on("rows")?d.items:[]).map(step=>{
    const labels=wrap(step.label,width,14,3),meter=on("meters")?step.meter:null;
    const details=on("details")&&step.detail?wrap(step.detail,width,12.5,4):[];
    return {step,meter,labels,details,h:Math.max(44,18+labels.length*18+details.length*17)};
  });
  const panel=12+rows.reduce((a,r)=>a+r.h+4,0)-(rows.length?4:0);
  const frame=softShell(d,w,Math.max(56,panel),title,p);
  let y=frame.top+6,body=on("frame")?frame.svg:title.map((l,i)=>text(34,38+i*20,l,p.ink,14,550)).join("");
  for(const {step,meter,labels,details,h} of rows){
    const col=p[statuses[step.status][1]]||p.muted,cy=y+h/2;
    if(step.status==="running")body+=rect(x,y,rw,h,p.surface,"none",10);
    if(meter)body+=rect(x,y,rw,h,p.surface,"none",10)+rect(x,y,rw*meter.value/meter.max,h,p.strong,"none",10);
    if(on("icons")){
      body+=rect(x+11,cy-11,22,22,p.tile,p.ring,7);
      if(step.status!=="idle")body+=statusMark(x+22,cy,step.status,col,.85);
    }
    let ty=y+(h-(labels.length*18+details.length*17))/2+13;
    for(const l of labels){body+=text(tx,ty,l,step.status==="idle"?p.muted:p.ink,14,500);ty+=18}
    for(const l of details){body+=text(tx,ty,l,p.muted,12.5);ty+=17}
    if(meter)body+=text(w-x-12,cy+5,meter.value+" / "+meter.max+(step.unit?" "+step.unit:""),p.ink,13,500,'text-anchor="end"');
    y+=h+4;
  }
  return svgRoot(w,frame.height,p,body,d.title,opts);
}
function decisionMoney(cents,approx,currency){
  const digits=cents%100?2:0;
  const s=new Intl.NumberFormat("en-US",{style:"currency",currency:currency||"USD",minimumFractionDigits:digits,maximumFractionDigits:digits}).format(cents/100);
  return (approx?"~":"")+s;
}
// A static snapshot of one choice per group. The total is always derived here.
function decision(d,p,opts){
  const on=k=>d.visible.has(k),w=480,x=24,rw=w-48;
  const title=on("title")?wrap(d.title,w-68,14,3):[];
  const top=title.length?26+title.length*20:6;
  let y=top+6,body="";
  if(on("total")){
    const picked=d.lanes.map(g=>g.items.find(o=>o.selected));
    const sum=decisionMoney(picked.reduce((a,o)=>a+o.cents,0),picked.some(o=>o.approx),d.currency);
    body+=text(x+14,y+40,sum,p.ink,34,600,'style="letter-spacing:-1px"');
    if(d.per)body+=text(x+14+measured(sum,34),y+40,"per "+d.per,p.muted,13);
    y+=54;
  }
  if(on("options"))for(const g of d.lanes){
    y+=8;
    body+=text(x+12,y+14,fit(g.label,rw-24,12),p.muted,12,500);
    y+=24;
    for(const o of g.items){
      const price=decisionMoney(o.cents,o.approx,d.currency),width=rw-72-measured(price,14);
      const labels=wrap(o.label,width,14,2);
      const notes=[...(on("details")&&o.detail?wrap(o.detail,width,12.5,3).map(l=>[l,p.muted]):[]),...(on("warnings")&&o.warn?wrap(o.warn,width,12.5,3).map(l=>[l,p.amber]):[])];
      const text_h=labels.length*18+notes.length*17,h=Math.max(44,18+text_h),cy=y+h/2;
      body+='<g data-selected="'+o.selected+'">';
      if(o.selected)body+=rect(x,y,rw,h,p.strong,"none",10);
      body+=o.selected?rect(x+11,cy-11,22,22,p.blue,p.blue,7)+statusMark(x+22,cy,"passed","#ffffff",.95):rect(x+11,cy-11,22,22,p.tile,p.ring,7);
      let ty=y+(h-text_h)/2+13;
      for(const l of labels){body+=text(x+46,ty,l,p.ink,14,500);ty+=18}
      for(const [l,c] of notes){body+=text(x+46,ty,l,c,12.5);ty+=17}
      body+=text(w-x-12,cy+5,price,p.ink,14,o.selected?600:450,'text-anchor="end"')+'</g>';
      y+=h+4;
    }
  }
  if(on("risk")&&d.risk){
    const lines=wrap(d.risk,rw-44,12.5,6),h=20+lines.length*18;
    y+=8;
    body+=rect(x,y,rw,h,tint(p.amber,"16",p.card),"none",10)+statusMark(x+18,y+19,"blocked",p.amber,.9);
    lines.forEach((l,i)=>{body+=text(x+34,y+23+i*18,l,p.ink,12.5)});
    y+=h+4;
  }
  const frame=softShell(d,w,Math.max(56,y+2-top),title,p);
  const head=on("frame")?frame.svg:title.map((l,i)=>text(34,38+i*20,l,p.ink,14,550)).join("");
  return svgRoot(w,frame.height,p,head+body,d.title,opts);
}
function brief(d,p,opts){
  const w=480,x=24,rw=w-48,title=d.visible.has("title")?wrap(d.title,w-68,14,3):[];
  const top=title.length?26+title.length*20:6;
  let y=top+6,body="",step=0;
  // A tracker counts its own finished requests.
  if(d.type==="tracker"&&d.visible.has("blocks")){
    const rows=d.items.filter(b=>b.kind==="row"),done=rows.filter(b=>b.state==="done").length;
    if(rows.length){body+=text(x+12,y+20,done+" of "+rows.length+" done",p.muted,13,500);y+=28}
  }
  let drawn=false;
  for(const b of d.visible.has("blocks")?d.items:[]){
    if(["center","direct","indirect"].includes(b.kind)){
      if(drawn)continue;drawn=true;
      const c=d.items.find(v=>v.kind==="center"),cx=w/2,cy=y+150;
      body+=circle(cx,cy,140,tint(p.muted,"08",p.card),p.ring)+circle(cx,cy,88,p.surface,p.ring)+circle(cx,cy,42,tint(p.blue,"20",p.card));
      wrap(c.text,76,12,3).forEach((l,i,a)=>{body+=text(cx,cy+4+(i-(a.length-1)/2)*15,l,p.ink,12,600,'text-anchor="middle"')});
      for(const [kind,radius,color,turn] of [["direct",88,p.amber,-.5],["indirect",140,p.muted,.2]]){
        const list=d.items.filter(v=>v.kind===kind);
        list.forEach((v,i)=>{
          const angle=turn+i*2*Math.PI/list.length,px=cx+radius*Math.cos(angle),py=cy+radius*Math.sin(angle);
          const label=fit(v.text,120,12),lw=measured(label,12)+26,lx=Math.max(x,Math.min(x+rw-lw,px-lw/2));
          body+=rect(lx,py-12,lw,24,p.tile,p.ring,12)+circle(lx+11,py,3.5,color)+text(lx+19,py+4,label,p.ink,12,500);
        });
      }
      y+=304;
      body+=text(x+12,y+12,"Amber: directly affected. Grey: indirectly.",p.muted,12);y+=20;
      continue;
    }
    if(b.kind==="was"||b.kind==="now"){
      const now=b.kind==="now",lines=wrap(b.text,rw-28,13.5,8),h=34+lines.length*20;
      y+=6;
      body+=rect(x,y,rw,h,now?tint(p.green,"16",p.card):p.surface,"none",10)+text(x+14,y+20,now?"Now correct":"Said before",now?p.green:p.muted,12,600);
      lines.forEach((l,i)=>{body+=text(x+14,y+42+i*20,l,now?p.ink:p.muted,13.5,now?550:400,now?"":'text-decoration="line-through"')});
      y+=h+2;continue;
    }
    if(b.kind==="event"){
      if(drawn)continue;drawn=true;
      const events=d.items.filter(v=>v.kind==="event"),days=Math.max(5,...events.map(v=>v.day+1));
      const first=Math.floor(Math.min(...events.map(v=>v.from))/60),last=Math.ceil(Math.max(...events.map(v=>v.to))/60);
      const left=x+38,cw=(rw-42)/days,hour=Math.min(38,380/(last-first)),top0=y+24;
      for(let k=0;k<days;k++)body+=text(left+k*cw+cw/2,y+15,DAYS[k],p.muted,12,500,'text-anchor="middle"');
      for(let h=first;h<=last;h++){const gy=top0+(h-first)*hour;body+=line(left,gy,x+rw-4,gy,p.ring)+text(left-6,gy+4,String(h).padStart(2,"0"),p.muted,10.5,400,'text-anchor="end"')}
      for(let k=0;k<days;k++){
        // Overlapping events share the column side by side and turn red.
        const list=events.filter(v=>v.day===k).sort((a,b)=>a.from-b.from),lanes=[],placed=[];
        for(const v of list){let lane=lanes.findIndex(end=>end<=v.from);if(lane<0)lane=lanes.length;lanes[lane]=v.to;placed.push({v,lane})}
        for(const {v,lane} of placed){
          const clash=list.some(o=>o!==v&&o.from<v.to&&v.from<o.to),lw=(cw-4)/lanes.length;
          const ex=left+k*cw+2+lane*lw,ey=top0+(v.from/60-first)*hour,eh=Math.max(14,(v.to-v.from)/60*hour-2);
          body+='<g data-clash="'+clash+'"><title>'+escape(v.text)+'</title>'+rect(ex,ey+1,lw-2,eh,tint(clash?p.red:p.blue,"28",p.card),"none",6)+text(ex+4,ey+12,fit(v.text,lw-8,10.5),p.ink,10.5,550)+'</g>';
        }
      }
      y=top0+(last-first)*hour+10;
      // Narrow lanes truncate names, so spell out each clash in full.
      const time=m=>String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0");
      const sorted=[...events].sort((a,b)=>a.day-b.day||a.from-b.from);
      for(const [i,one] of sorted.entries())for(const two of sorted.slice(i+1)){
        if(one.day!==two.day||two.from>=one.to)continue;
        const note=DAYS[one.day]+" "+time(two.from)+": "+one.text+" overlaps "+two.text;
        for(const l of wrap(note,rw-24,12.5,2)){body+=text(x+12,y+14,l,p.red,12.5,500);y+=18}
      }
      continue;
    }
    if(b.kind==="hero"){
      const size=measured(b.text,32)>rw-24?22:32;
      for(const l of wrap(b.text,rw-24,size,2)){body+=text(x+12,y+size+4,l,p.ink,size,600,'style="letter-spacing:-.8px"');y+=size+8}
      if(b.caption)y+=6;
      if(b.caption)for(const l of wrap(b.caption,rw-24,13,3)){body+=text(x+12,y+12,l,p.muted,13);y+=18}
      y+=8;
    }else if(b.kind==="section"){
      y+=8;body+=text(x+12,y+13,fit(b.text,rw-24,12),p.muted,12,500);y+=22;
    }else if(b.kind==="row"){
      const value=fit(b.value,130,14),was=fit(b.was,100,13),tag=fit(b.tag,100,12),tagW=tag?measured(tag,12)+16:0;
      const right=(value?measured(value,14)+12:0)+(tag?tagW+10:0)+(was?measured(was,13)+28:0);
      const lead=b.state||d.type==="plan",tx=lead?x+46:x+12,width=x+rw-12-right-tx;
      const labels=wrap(b.text,width,14,3),details=b.detail?wrap(b.detail,width,12.5,5):[];
      const th=labels.length*18+details.length*17,h=Math.max(40,18+th),cy=y+h/2;
      if(d.type==="plan")step++;
      if(lead){
        const [mark,tone]=rowStates[b.state||"todo"],solid=b.state==="done";
        body+=rect(x+11,cy-11,22,22,solid?p.blue:p.tile,solid?p.blue:p.ring,7);
        if(mark)body+=statusMark(x+22,cy,mark,solid?"#ffffff":p[tone],.9);
        else if(d.type==="plan")body+=text(x+22,cy+4,String(step),p.muted,12,600,'text-anchor="middle"');
      }
      let ty=y+(h-th)/2+13;
      for(const l of labels){body+=text(tx,ty,l,p.ink,14,500);ty+=18}
      for(const l of details){body+=text(tx,ty,l,p.muted,12.5);ty+=17}
      let rx=x+rw-12;
      if(value){body+=text(rx,cy+5,value,p.ink,14,600,'text-anchor="end"');rx-=measured(value,14)+10}
      if(was){
        body+=text(rx,cy+4,"→",p.muted,12,400,'text-anchor="end"');rx-=20;
        body+=text(rx,cy+5,was,p.muted,13,400,'text-anchor="end" text-decoration="line-through"');rx-=measured(was,13)+10;
      }
      const tc=p[tones[b.tone||"muted"]];
      if(tag)body+=rect(rx-tagW,cy-11,tagW,22,b.tone&&b.tone!=="muted"?tint(tc,"18",p.card):p.surface,"none",11)+text(rx-tagW/2,cy+4,tag,tc,12,550,'text-anchor="middle"');
      y+=h+2;
    }else if(b.kind==="months"){
      const cols=Math.min(b.count,5),gap=6,cw=(rw-16-gap*(cols-1))/cols;
      y+=4;
      for(let i=0;i<b.count;i++){
        const cx=x+8+(i%cols)*(cw+gap),cyy=y+Math.floor(i/cols)*48;
        body+=rect(cx,cyy,cw,42,p.surface,"none",9)+text(cx+cw/2,cyy+17,MONTHS[(b.start+i)%12],p.muted,11.5,500,'text-anchor="middle"')+text(cx+cw/2,cyy+33,fit(b.each,cw-6,13),p.ink,13,600,'text-anchor="middle"');
      }
      y+=Math.ceil(b.count/cols)*48+4;
    }else if(b.kind==="need"){
      body+=text(x+12,y+18,fit((b.text||"Needed")+": "+b.value+" "+b.unit,rw-24,13),p.muted,13);y+=28;
    }else if(b.kind==="option"){
      const need=d.items.find(v=>v.kind==="need"),max=Math.max(need.value,...d.items.filter(v=>v.kind==="option").map(v=>v.value))||1;
      const spare=Math.round((b.value-need.value)*100)/100,tone=spare<0?p.red:spare<b.value*.2?p.amber:p.green,bw=rw-24;
      body+=text(x+12,y+16,fit(b.text,bw-130,14),p.ink,14,500)+text(x+rw-12,y+16,Math.abs(spare)+" "+need.unit+(spare<0?" short":" spare"),tone,13,550,'text-anchor="end"');
      body+=rect(x+12,y+27,bw,8,p.surface,"none",4)+rect(x+12,y+27,bw*b.value/max,8,p.strong,"none",4)+rect(x+11+bw*need.value/max,y+23,2,16,p.ink,"none",1);
      y+=50;
    }else if(b.kind==="stage"){
      const all=d.items.filter(v=>v.kind==="stage"),i=all.indexOf(b),prev=all[i-1];
      body+=rect(x,y,rw,40,p.surface,"none",10);
      if(b.value)body+=rect(x,y,Math.max(20,rw*b.value/(all[0].value||1)),40,p.strong,"none",10);
      const shown=new Intl.NumberFormat("en-US").format(b.value),lost=prev&&prev.value?Math.round((1-b.value/prev.value)*100)+"% lost":"";
      body+=text(x+12,y+25,fit(b.text,rw-200,14),p.ink,14,500)+text(x+rw-12,y+25,shown,p.ink,14,600,'text-anchor="end"');
      if(lost)body+=text(x+rw-22-measured(shown,14),y+25,lost,p.red,12,500,'text-anchor="end"');
      y+=44;
    }else if(b.kind==="service"){
      const n=b.days.length,gap=n>45?1:3,cw=(rw-24-gap*(n-1))/n,ok=[...b.days].filter(c=>c===".").length,known=[...b.days].filter(c=>c!=="-").length;
      body+=text(x+12,y+16,fit(b.text,rw-160,14),p.ink,14,500)+text(x+rw-12,y+16,ok+" of "+known+" days ok",p.muted,12,400,'text-anchor="end"');
      [...b.days].forEach((c,i)=>{body+=rect(x+12+i*(cw+gap),y+26,cw,20,{".":p.green,"!":p.amber,x:p.red,"-":p.strong}[c],"none",Math.min(3,cw/2))});
      y+=58;
    }else if(b.kind==="cols"){
      const cw=(rw-72)/b.names.length;
      b.names.forEach((s,i)=>{body+=text(x+64+i*cw+cw/2,y+16,fit(s,cw-2,11.5),p.muted,11.5,500,'text-anchor="middle"')});y+=24;
    }else if(b.kind==="cells"){
      const max=Math.max(1e-9,...d.items.filter(v=>v.values).flatMap(v=>v.values)),cw=(rw-72)/b.values.length;
      body+=text(x+12,y+17,fit(b.text,50,12),p.muted,12);
      b.values.forEach((v,i)=>{body+='<g><title>'+escape(String(v))+'</title>'+rect(x+64+i*cw+2,y,cw-4,26,tint(p.blue,Math.round(20+235*v/max).toString(16).padStart(2,"0"),p.card),"none",6)+'</g>'});
      y+=30;
    }else{
      // text is a message body, note a warning, next the one thing to do.
      const inset=b.kind==="text"?14:34,lines=b.text.split("\\n").flatMap(s=>s?wrap(s,rw-inset-14,13,12):[""]),h=20+lines.length*19;
      y+=6;
      body+=rect(x,y,rw,h,b.kind==="note"?tint(p.amber,"16",p.card):p.surface,"none",10);
      if(b.kind==="note")body+=statusMark(x+18,y+20,"blocked",p.amber,.9);
      if(b.kind==="next")body+=statusMark(x+18,y+20,"next",p.blue,.9);
      lines.forEach((l,i)=>{body+=text(x+inset,y+24+i*19,l,p.ink,13,b.kind==="next"?550:400)});
      y+=h+2;
    }
  }
  const frame=softShell(d,w,Math.max(56,y+4-top),title,p);
  const head=d.visible.has("frame")?frame.svg:title.map((l,i)=>text(34,38+i*20,l,p.ink,14,550)).join("");
  return svgRoot(w,frame.height,p,head+body,d.title,opts);
}
function layoutColor(d,entry,p,fallback=p.muted){
  if(!d.visible.has("colors"))return fallback;
  return entry.color||p[statuses[entry.status||"idle"][1]]||fallback;
}
function robot(x,y,p){
  return '<g fill="none" stroke="'+p+'" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="'+(x+3)+'" y="'+(y+7)+'" width="18" height="13" rx="4"/><path d="M '+(x+12)+' '+(y+7)+' v-4 h-4 M '+x+' '+(y+12)+' v4 M '+(x+24)+' '+(y+12)+' v4"/><circle cx="'+(x+9)+'" cy="'+(y+13)+'" r=".9" fill="'+p+'"/><circle cx="'+(x+15)+'" cy="'+(y+13)+'" r=".9" fill="'+p+'"/></g>';
}
function layoutHeader(d,p,width){
  return d.visible.has("title")?text(24,36,fit(d.title,width-48,20),p.ink,20,550):"";
}
function graphCard(d,p,n,x,y,w,h,owner=false){
  const on=k=>d.visible.has(k),col=layoutColor(d,n,p,p.muted);
  let b=on("frame")?rect(x,y,w,h,owner?p.surface:p.card,p.border,10):"";
  const icon=owner?on("avatars"):on("icons");
  if(icon)b+=owner?avatar(x+12,y+11,n.label,p,on("colors")?n.color:undefined):n.icon?miniIcon(x+10,y+8,n.icon,p,col):robot(x+12,y+10,p.ink);
  let tx=x+(icon?46:14),ty=y+27;
  if(on("labels")){b+=text(tx,ty,fit(n.label,w-(tx-x)-14,14),p.ink,14,500);ty+=20}
  if(on("details")&&n.detail){b+=text(tx,ty,fit(n.detail,w-(tx-x)-12,12),p.muted,12);ty+=17}
  if(on("status")&&n.status){
    const color=layoutColor(d,n,p,p[statuses[n.status][1]]);
    b+=statusMark(tx+5,ty-4,n.status,color,.72)+text(tx+15,ty,statuses[n.status][0],color,12,450)
  }
  if(on("progress")&&n.progress!==null){
    b+=rect(x+12,y+h-9,w-24,3,p.track,"none",2)+rect(x+12,y+h-9,(w-24)*n.progress/100,3,col,"none",2)
  }
  return '<g><title>'+escape(n.label)+'</title>'+b+'</g>';
}
function graphCardHeight(d,n){
  return 20+(d.visible.has("labels")?20:0)+(d.visible.has("details")&&n.detail?17:0)+(d.visible.has("status")&&n.status?17:0)+(d.visible.has("progress")&&n.progress!==null?8:0);
}
function delegation(d,p,opts){
  const on=k=>d.visible.has(k),w=608,left=24,right=368,ow=240,aw=216;
  let y=on("title")?54:24,b=layoutHeader(d,p,w);
  for(const owner of d.nodes.filter(n=>n.role==="owner")){
    const agents=d.edges.filter(e=>e.from===owner.id).map(e=>d.nodes.find(n=>n.id===e.to));
    const ah=Math.max(54,...agents.map(n=>graphCardHeight(d,n)+4)),oh=Math.max(54,graphCardHeight(d,owner)+4);
    const height=Math.max(oh,agents.length*ah+Math.max(0,agents.length-1)*12);
    const oy=y+(height-oh)/2,oyc=oy+oh/2;
    if(on("connectors")&&agents.length){
      const x=(left+ow+right)/2;
      const first=y+ah/2,last=y+(agents.length-1)*(ah+12)+ah/2;
      b+=line(left+ow,oyc,x,oyc,p.line,'stroke-width="1.4"')+line(x,first,x,last,p.line,'stroke-width="1.4"');
      agents.forEach((n,i)=>{const cy=y+i*(ah+12)+ah/2;b+=line(x,cy,right,cy,p.line,'stroke-width="1.4"')})
    }
    b+=graphCard(d,p,owner,left,oy,ow,oh,true);
    agents.forEach((n,i)=>{b+=graphCard(d,p,n,right,y+i*(ah+12),aw,ah)});
    y+=height+24;
  }
  return svgRoot(w,Math.max(150,y-4),p,b,d.title,opts);
}
function tree(d,p,opts){
  const on=k=>d.visible.has(k),children=new Map(d.nodes.map(n=>[n.id,[]])),ids=new Map(d.nodes.map(n=>[n.id,n]));
  for(const e of d.edges)children.get(e.from).push(e.to);
  const sizes=new Map(),pos=new Map(),compact=!on("labels")&&!on("details")&&!on("progress"),gap=compact?34:24,cw=compact?58:142,ch=compact?58:Math.max(56,...d.nodes.map(n=>graphCardHeight(d,n)+5)),rh=ch+45;
  function span(id){const list=children.get(id);const v=Math.max(cw,list.reduce((sum,c)=>sum+span(c),0)+gap*Math.max(0,list.length-1));sizes.set(id,v);return v}
  const w=Math.max(420,span(d.root)+48);
  const top=on("title")?56:24;let deepest=0;
  function place(id,x,depth){const width=sizes.get(id),list=children.get(id);pos.set(id,{x:x+width/2-cw/2,y:top+depth*rh});deepest=Math.max(deepest,depth);
    let cx=x;for(const child of list){place(child,cx,depth+1);cx+=sizes.get(child)+gap}}
  place(d.root,(w-sizes.get(d.root))/2,0);
  let b=layoutHeader(d,p,w);
  if(on("connectors"))for(const [parent,list] of children){
    if(!list.length)continue;
    const a=pos.get(parent),ax=a.x+cw/2,mid=a.y+ch+22.5;
    const centers=list.map(id=>pos.get(id).x+cw/2);
    const stroke='stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
    b+=line(ax,a.y+ch,ax,mid,p.line,stroke);
    b+=line(Math.min(ax,...centers),mid,Math.max(ax,...centers),mid,p.line,stroke);
    for(const id of list){const c=pos.get(id),cx=c.x+cw/2;b+=line(cx,mid,cx,c.y,p.line,stroke)}
  }
  for(const n of d.nodes){
    const a=pos.get(n.id);
    if(!compact){b+=graphCard(d,p,n,a.x,a.y,cw,ch);continue}
    const col=layoutColor(d,n,p,p[statuses[n.status||"idle"][1]]);
    b+='<g><title>'+escape(n.label)+'</title>';
    if(on("frame"))b+=rect(a.x,a.y,cw,ch,n.id===d.root?p.surface:p.card,p.border,8);
    if(on("icons"))b+=n.icon?text(a.x+cw/2,a.y+ch/2+4,fit(n.icon,cw-12,14),p.ink,14,500,'text-anchor="middle"'):robot(a.x+(cw-24)/2,a.y+(ch-24)/2,p.ink);
    if(on("status")&&n.status){
      const bx=a.x+cw-15,by=a.y-5,bs=21;
      b+=rect(bx,by,bs,bs,col,p.page,6)+statusMark(bx+bs/2,by+bs/2,n.status,contrastInk(col),.91);
    }
    b+='</g>';
  }
  return svgRoot(w,top+deepest*rh+ch+24,p,b,d.title,opts);
}
function kanban(d,p,opts){
  const on=k=>d.visible.has(k),cw=278,gap=14,cols=Math.min(3,d.lanes.length),w=48+cols*cw+(cols-1)*gap;
  const top=on("title")?54:24;let b=layoutHeader(d,p,w),y=top;
  for(let k=0;k<d.lanes.length;k+=cols){
    const row=d.lanes.slice(k,k+cols),header=on("headers")?36:8;
    const height=header+Math.max(28,...row.map(g=>on("rows")?g.items.reduce((n,item)=>n+(on("details")&&item.detail?58:40),0):0))+10;
    row.forEach((g,i)=>{
      const x=24+i*(cw+gap),col=layoutColor(d,g,p,p[statuses[g.status][1]]);
      if(on("frame"))b+=rect(x,y,cw,height,p.surface,"none",12);
      if(on("headers")){
        b+=text(x+14,y+23,fit(g.label.toUpperCase(),cw-55,12),on("colors")?col:p.muted,12,500,'letter-spacing=".6"');
        if(on("counts"))b+=text(x+cw-14,y+23,String(g.items.length),p.muted,12,550,'text-anchor="end"')
      }
      let cy=y+header;
      if(on("rows"))for(const item of g.items){
        const h=on("details")&&item.detail?50:32,c=layoutColor(d,{...item,color:item.color||g.color,status:item.status||g.status},p,p[statuses[item.status||g.status][1]]);
        if(on("frame"))b+=rect(x+8,cy,cw-16,h,p.card,p.border,9);
        let lx=x+20;
        if(on("status")){b+=circle(lx+5,cy+16,7,"none",c)+statusMark(lx+5,cy+16,item.status||g.status,c,.67);lx+=21}
        const icon=on("icons")&&item.icon;
        if(icon)b+=text(x+cw-18,cy+21,fit(item.icon,25,12),c,12,550,'text-anchor="end"');
        b+=text(lx,cy+21,fit(item.label,x+cw-lx-(icon?49:18),14),p.ink,14,500);
        if(on("details")&&item.detail)b+=text(lx,cy+38,fit(item.detail,x+cw-lx-18,12),p.muted,12);
        cy+=h+8;
      }
    });
    y+=height+gap;
  }
  return svgRoot(w,y+10,p,b,d.title,opts);
}
function resources(d,p,opts){
  const on=k=>d.visible.has(k),cols=Math.min(3,d.lanes.length),cw=280,gap=14,w=48+cols*cw+(cols-1)*gap;
  let y=on("title")?55:24,b=layoutHeader(d,p,w);
  for(let k=0;k<d.lanes.length;k+=cols){
    const row=d.lanes.slice(k,k+cols),header=on("headers")?40:10,ih=on("details")?58:43;
    const height=header+Math.max(36,...row.map(g=>on("items")?Math.ceil(g.items.length/Number(g.columns||2))*ih:0))+12;
    row.forEach((g,i)=>{
      const x=24+i*(cw+gap);
      if(on("frame"))b+=rect(x,y,cw,height,p.surface,"none",12);
      if(on("headers")){
        b+=text(x+14,y+25,fit(g.label.toUpperCase(),cw-(on("counts")?45:28),12),layoutColor(d,g,p,p.muted),12,500,'letter-spacing=".35"');
        if(on("counts"))b+=text(x+cw-14,y+25,String(g.items.length),p.muted,12,500,'text-anchor="end"')
      }
      if(on("items"))g.items.forEach((item,j)=>{
        const gc=Number(g.columns||2),tw=(cw-24-(gc-1)*10)/gc,tx=x+12+(j%gc)*(tw+10),ty=y+header+Math.floor(j/gc)*ih;
        const c=layoutColor(d,item,p,p.muted),h=ih-8;
        if(g.layout==="icons"&&on("icons")){
          b+='<g><title>'+escape(item.label)+'</title>'+miniIcon(tx+(tw-28)/2,ty+3,item.icon||item.label.slice(0,2),p,c)+'</g>';
          return;
        }
        if(on("frame"))b+=rect(tx,ty,tw,h,p.card,p.border,8);
        let lx=tx+8;
        if(on("icons")&&item.icon){b+=miniIcon(lx,ty+4,item.icon,p,c);lx+=34}
        if(on("labels"))b+=text(lx,ty+22,fit(item.label,tx+tw-lx-6,13),p.ink,13,500);
        if(on("details")&&item.detail)b+=text(lx,ty+39,fit(item.detail,tx+tw-lx-6,11),p.muted,11)
      });
    });y+=height+gap;
  }
  return svgRoot(w,y+10,p,b,d.title,opts);
}

// The CLI emits a small, deterministic subset of Mermaid for simple draw DAGs.
// Render that subset directly for balanced, aligned cards; unsupported Mermaid
// syntax always falls through to the full Mermaid renderer.
export function parseSimpleHorizontalFlow(source){
  const nodes=[],edges=[],colors=new Map(),classes=new Map();
  let title="",direction="",front=false;
  for(const raw of source.split(/\r?\n/)){
    const str=raw.trim();if(!str)continue;
    if(str==="---"){front=!front;continue}
    if(front){const t=str.match(/^title:\s*(.+)$/);if(!t)return null;title=t[1];continue}
    const dir=str.match(/^flowchart\s+(LR|RL)$/);
    if(dir){if(direction)return null;direction=dir[1];continue}
    if(!direction)return null;
    const node=str.match(/^([A-Za-z][\w-]*)\("([^"<>]*)"\)$/);
    if(node){if(nodes.some(n=>n.id===node[1]))return null;nodes.push({id:node[1],label:node[2].replaceAll("#quot;",'"')});continue}
    const edge=str.match(/^([A-Za-z][\w-]*)\s+(-->|-\.->)(?:\|([^|<>]*)\|)?\s+([A-Za-z][\w-]*)$/);
    if(edge){edges.push({from:edge[1],to:edge[4],dotted:edge[2]==="-.->",label:(edge[3]||"").replaceAll("#124;","|")});continue}
    const def=str.match(/^classDef (tone_\w+) fill:(#[\da-f]{6}),stroke:(#[\da-f]{6}),color:(#[\da-f]{6}),stroke-width:1px;$/i);
    if(def){colors.set(def[1],{card:def[2],border:def[3],ink:def[4]});continue}
    const cl=str.match(/^class ([A-Za-z][\w,-]*) (tone_\w+);$/);
    if(cl){for(const id of cl[1].split(","))classes.set(id,cl[2]);continue}
    return null;
  }
  if(front||!direction||nodes.length<2||nodes.length>30||!edges.length||edges.length>60||!colors.size)return null;
  const index=new Map(nodes.map(n=>[n.id,n])),pairs=new Set();
  if([...classes].some(([id,tone])=>!index.has(id)||!colors.has(tone)))return null;
  if(nodes.some(n=>!n.label||measured(n.label,14)>230)||edges.some(e=>!index.has(e.from)||!index.has(e.to)||e.from===e.to||pairs.has(e.from+"->"+e.to)||!pairs.add(e.from+"->"+e.to)))return null;
  let ordered;
  try{ordered=topological(nodes,edges)}catch{return null}
  const ranks=new Map();
  for(const n of ordered){ranks.set(n.id,Math.max(0,...edges.filter(e=>e.to===n.id).map(e=>ranks.get(e.from)+1)))}
  if(edges.some(e=>ranks.get(e.to)-ranks.get(e.from)!==1)||Math.max(...ranks.values())>7)return null;
  return {title,direction,nodes,edges,colors,classes,ranks};
}
export function renderSimpleHorizontalFlow(source,opts={}){
  const d=parseSimpleHorizontalFlow(source);if(!d)return null;
  if(opts.bg&&!/^#[0-9a-f]{3,8}$/i.test(opts.bg)&&opts.bg!=="transparent")return null;
  const p=palettes[opts.theme==="light"?"light":"dark"],pad=Number(opts.padding??32);
  if(!Number.isInteger(pad)||pad<0||pad>200)throw new Error("padding must be 0–200");
  const ranks=Array.from({length:Math.max(...d.ranks.values())+1},()=>[]);
  for(const n of d.nodes)ranks[d.ranks.get(n.id)].push(n);
  const nodeWidth=144,nodeH=50,baseGap=84,header=d.title?64:24;
  const columnGap=ranks.slice(0,-1).map((_,i)=>{
    const widest=Math.max(0,...d.edges.filter(e=>d.ranks.get(e.from)===i).map(e=>measured(e.label,11)));
    return Math.ceil(Math.min(250,Math.max(baseGap,2*widest+64)));
  });
  const w=Math.ceil(Math.max(400,pad*2+ranks.length*nodeWidth+columnGap.reduce((a,b)=>a+b,0),d.title?measured(d.title,20)+pad*2:0));
  const longest=Math.max(...ranks.map(a=>a.length));
  const natural=header+longest*nodeH+Math.max(0,longest-1)*22+32;
  const h=Math.ceil(Math.max(natural,opts.wide?natural:w/1.8));
  const contentH=h-header-28,position=new Map(),used=ranks.length*nodeWidth+columnGap.reduce((a,b)=>a+b,0);
  let x=(w-used)/2;
  for(const [i,row] of ranks.entries()){
    const gap=row.length>1?Math.max(22,Math.min(row.length===longest?95:44,(contentH-row.length*nodeH)/(row.length-1))):0;
    const total=row.length*nodeH+(row.length-1)*gap;
    const sy=header+(contentH-total)/2;
    row.forEach((n,j)=>{
      const px=d.direction==="RL"?w-x-nodeWidth:x,y=sy+j*(nodeH+gap);
      position.set(n.id,{x:px,y,cx:px+nodeWidth/2,cy:y+nodeH/2});
    });
    x+=nodeWidth+(columnGap[i]||0);
  }
  let b=d.title?text(w/2,37,fit(d.title,w-2*pad,20),p.ink,20,500,'text-anchor="middle"'):"";
  const rtl=d.direction==="RL",sign=rtl?-1:1;
  const port=(list,e)=>list.length===1?0:(list.indexOf(e)-(list.length-1)/2)*Math.min(11,32/(list.length-1));
  for(const e of d.edges){
    const a=position.get(e.from),z=position.get(e.to),ax=a.cx+sign*nodeWidth/2,zx=z.cx-sign*nodeWidth/2;
    const outgoing=d.edges.filter(v=>v.from===e.from).sort((l,r)=>position.get(l.to).cy-position.get(r.to).cy);
    const incoming=d.edges.filter(v=>v.to===e.to).sort((l,r)=>position.get(l.from).cy-position.get(r.from).cy);
    const ay=a.cy+port(outgoing,e),zy=z.cy+port(incoming,e);
    const mid=(ax+zx)/2+sign*(port(outgoing,e)-port(incoming,e))*.45;
    const stroke=e.dotted?tint(p.muted,"a0",p.page):p.line,end=zx-sign*6;
    b+='<path d="M '+num(ax)+' '+num(ay)+' H '+num(mid)+' V '+num(zy)+' H '+num(end)+'" stroke="'+stroke+'" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" fill="none" '+(e.dotted?'stroke-dasharray="4 4"':'')+'/>';
    b+='<path d="M '+num(zx)+' '+num(zy)+' L '+num(end)+' '+num(zy-3.5)+' L '+num(end)+' '+num(zy+3.5)+' Z" fill="'+stroke+'"/>';
    if(e.label){
      const fan=outgoing.length>1,tx=fan?(mid+end)/2:(ax+mid)/2,ty=(fan?zy:ay);
      const available=Math.max(16,Math.abs(fan?end-mid:mid-ax)-14);
      const labels=wrap(e.label,available,11,2),lw=Math.max(...labels.map(l=>measured(l,11)/1.05))+10,lh=labels.length*14+4;
      b+='<g><title>'+escape(e.label)+'</title>'+rect(tx-lw/2,ty-lh/2,lw,lh,p.page,"none",5);
      labels.forEach((l,i)=>{b+=text(tx,ty+4-(labels.length-1)*7+i*14,l,p.muted,11,450,'text-anchor="middle"')});
      b+='</g>';
    }
  }
  for(const n of d.nodes){
    const a=position.get(n.id),c=d.colors.get(d.classes.get(n.id))||p;
    b+='<g><title>'+escape(n.label)+'</title>'+rect(a.x,a.y,nodeWidth,nodeH,c.card,c.border,9);
    const ls=wrap(n.label,nodeWidth-24,14,2);
    ls.forEach((l,i)=>{b+=text(a.cx,a.cy-(ls.length-1)*8+5+i*16,l,c.ink,14,500,'text-anchor="middle"')});b+='</g>';
  }
  return svgRoot(w,h,p,b,d.title||"Flowchart",opts);
}

export function renderDesign(source,mode,opts={}){
  const d=parseDesign(source,mode);
  if(opts.show)setVisibility(d,"show",opts.show,"CLI --show");
  if(opts.hide)setVisibility(d,"hide",opts.hide,"CLI --hide");
  const theme=opts.theme==="auto"||!opts.theme?d.theme:opts.theme;
  if(!palettes[theme])throw new Error("invalid theme "+theme);
  const p=nativePalettes[theme];
  // Cards sit on someone else's background: alpha unless --bg is given.
  opts={...opts,transparent:!opts.bg};
  const draw={board,treemap,table,delegation,tree,kanban,resources,checklist,research,decision,update:brief,verdict:brief,plan:brief,draft:brief,approval:brief,changes:brief,evidence:brief,handoff:brief,fit:brief,blast:brief,uptime:brief,heatmap:brief,funnel:brief,week:brief,build:brief,tracker:brief,correction:brief}[mode];
  if(!d.visible.has("frame"))return draw(d,p,opts);
  if(mode==="research"||mode==="decision"||briefModes.has(mode))return draw(d,p,{...opts,crop:12});
  return shelled(d,p,opts,draw);
}
// Draw the mode's content without its own title or outer card, then place it
// in the shared shell and panel.
function shelled(d,p,opts,draw){
  const hidden=new Set(d.visible);hidden.delete("title");
  // In other modes "frame" also styles the inner cards, so it stays.
  if(["board","treemap","table","checklist"].includes(d.type))hidden.delete("frame");
  const inner=draw({...d,visible:hidden},p,{bodyOnly:true});
  const titled=d.visible.has("title");
  const w=Math.ceil(Math.max(inner.w+12,titled?Math.min(560,measured(d.title,14)+72):0));
  const title=titled?wrap(d.title,w-68,14,3):[];
  const panel=inner.h-24,frame=softShell(d,w,panel,title,p);
  const body=frame.svg+'<g transform="translate('+num((w-inner.w)/2)+' '+(frame.top-12)+')">'+inner.body+'</g>';
  return svgRoot(w,frame.height,p,body,d.title,{...opts,crop:12});
}
export function findChrome(config={}){
  const choices=[process.env.PUPPETEER_EXECUTABLE_PATH,config.executablePath,"/usr/bin/chromium","/usr/bin/chromium-browser","/usr/bin/google-chrome","/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);
  return choices.find(c=>fs.existsSync(c));
}
function atomicOutput(file,data){
  const folder=path.dirname(path.resolve(file));const tmp=fs.mkdtempSync(path.join(folder,".draw-output-"));
  try{const p=path.join(tmp,path.basename(file));fs.writeFileSync(p,data);fs.renameSync(p,path.resolve(file));}
  finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
export function writeDesign(source,mode,opts,config={}){
  return writeSvgExport(renderDesign(source,mode,opts),opts,config);
}
export function writeSvgExport(result,opts,config={}){
  const ext=path.extname(opts.out).toLowerCase();
  fs.mkdirSync(path.dirname(opts.out),{recursive:true});
  if(ext===".svg"){atomicOutput(opts.out,result.svg);return result}
  if(![".png",".pdf"].includes(ext))throw new Error("unsupported output extension "+ext);
  // Use Chromium directly, independent of Mermaid/npm. All DSL text is escaped SVG.
  const chrome=findChrome(config);if(!chrome)throw new Error("Chrome not found; set PUPPETEER_EXECUTABLE_PATH");
  const scale=Number(opts.scale||2);if(!Number.isInteger(scale)||scale<1||scale>4)throw new Error("scale must be 1–4");
  if(result.width*result.height*scale*scale>80e6)throw new Error("image too large; use --width or smaller scale");
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"agent-draw-design-"));
  try{
    const html=path.join(tmp,"design.html"),out=path.join(tmp,"rendered"+ext);
    const w=result.width,h=result.height;
    fs.writeFileSync(html,'<!doctype html><meta charset="utf-8"><style>@page{size:'+w+'px '+h+'px;margin:0}html,body{margin:0;width:'+w+'px;height:'+h+'px;overflow:hidden;background:transparent}svg{display:block}</style>'+result.svg);
    const cli=["--headless","--disable-gpu","--hide-scrollbars","--no-first-run","--no-default-browser-check","--disable-background-networking","--disable-dev-shm-usage","--virtual-time-budget=1000","--user-data-dir="+path.join(tmp,"chrome"),...(config.args||[]),"--window-size="+w+","+h];
    if(ext===".png")cli.push("--force-device-scale-factor="+scale,"--default-background-color=00000000","--screenshot="+out);
    else cli.push("--no-pdf-header-footer","--print-to-pdf="+out);
    cli.push("file://"+html);
    const r=spawnSync(chrome,cli,{encoding:"utf8",timeout:120000});
    if(r.error||r.status!==0||!fs.existsSync(out))throw new Error("Chrome export failed: "+(r.error?.message||r.stderr||r.status));
    // Chrome may enforce a minimum browser viewport width/height. Reject instead
    // of silently producing wrong dimensions; SVG/PDF remain available.
    const buf=fs.readFileSync(out);
    if(ext===".png"){
      if(buf.length<24||buf.toString("ascii",1,4)!=="PNG"||buf.readUInt32BE(16)!==w*scale||buf.readUInt32BE(20)!==h*scale)throw new Error("Chrome PNG viewport differed from expected size; export SVG or PDF");
    }else if(buf.toString("ascii",0,5)!=="%PDF-")throw new Error("Chrome did not output a PDF");
    atomicOutput(opts.out,buf);
    return result;
  }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
