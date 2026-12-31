export const MAX_ASPECT=1.8;

// Only consider the top-level Mermaid declaration, not labels or subgraphs.
function flowDeclaration(source){
  let offset=0,frontmatter=false,first=true;
  for(const line of source.split(/(?<=\n)/)){
    const clean=line.trim();
    if(first&&clean==="---"){frontmatter=true;first=false;offset+=line.length;continue}
    if(frontmatter){if(clean==="---")frontmatter=false;offset+=line.length;continue}
    if(!clean||clean.startsWith("%%")){offset+=line.length;continue}
    first=false;
    const m=line.match(/^(\s*(?:flowchart|graph)\b(?:\s+)?)(LR|RL|TB|TD|BT)?\b/i);
    return m?{start:offset+m[1].length,direction:m[2]?.toUpperCase()||"TB"}:null;
  }
  return null;
}
export const isFlowchart=source=>flowDeclaration(source)!==null;
export function balancedHorizontalSpacing(source,bounds){
  const d=flowDeclaration(source);
  if(!d||!["LR","RL"].includes(d.direction)||bounds.w/bounds.h<=MAX_ASPECT)return null;
  return {nodeSpacing:Math.min(160,Math.max(54,Math.ceil(34+(bounds.w/MAX_ASPECT-bounds.h)/2))),rankSpacing:24};
}
export function portraitAlternative(source){
  const d=flowDeclaration(source);
  if(!d||!["LR","RL"].includes(d.direction))return null;
  return source.slice(0,d.start)+"TB"+source.slice(d.start+2);
}
export function flowBounds(svg){
  const root=svg.match(/<svg\b[^>]*>/i)?.[0];
  const vb=root?.match(/\bviewBox\s*=\s*["']([^"']+)["']/i)?.[1]?.trim().split(/[\s,]+/).map(Number);
  if(!root||!vb||vb.length!==4||!vb.every(Number.isFinite)||vb[2]<=0||vb[3]<=0)throw new Error("flowchart renderer returned invalid bounds");
  return {root,x:vb[0],y:vb[1],w:vb[2],h:vb[3]};
}
export function paddedBounds(bounds,{wide=false,padding=32}={}){
  if(!Number.isFinite(padding)||padding<0||padding>200)throw new Error("padding must be 0–200");
  const px=padding,py=Math.max(18,padding*.7);
  const w=Math.ceil(bounds.w+2*px),naturalH=Math.ceil(bounds.h+2*py);
  const h=wide?naturalH:Math.max(naturalH,Math.ceil(w/MAX_ASPECT));
  return {x:bounds.x-(w-bounds.w)/2,y:bounds.y-(h-bounds.h)/2,w,h};
}
export function layoutScore(b){return b.w/b.h>MAX_ASPECT?b.w/b.h/MAX_ASPECT:1}
export function resizeFlowSvg(svg,opts={}){
  const b=flowBounds(svg),p=paddedBounds(b,opts);
  const max=Number(opts.width||0);
  if(!Number.isInteger(max)||max<0)throw new Error("width must be a nonnegative integer");
  const scale=max>0?Math.min(1,max/Math.max(p.w,p.h)):1;
  const width=Math.max(1,Math.floor(p.w*scale)),height=Math.max(1,Math.ceil(p.h*scale));
  const attr=(r,name,val)=>{
    const pattern=new RegExp('\\s'+name+'\\s*=\\s*["\x27][^"\x27]*["\x27]','i');
    return pattern.test(r)?r.replace(pattern,' '+name+'="'+val+'"'):r.replace(/>$/,' '+name+'="'+val+'">');
  };
  let root=attr(b.root,"width",width);
  root=attr(root,"height",height);
  root=attr(root,"viewBox",[p.x,p.y,p.w,p.h].join(" "));
  const bg=opts.background;
  const fill=bg&&bg!=="transparent"&&/^(?:#[0-9a-f]{3,8}|[a-z]+)$/i.test(bg)?'<rect x="'+p.x+'" y="'+p.y+'" width="'+p.w+'" height="'+p.h+'" fill="'+bg+'"/>':"";
  const adjusted=svg.replace(/<marker\b[^>]*id=["'][^"']*point(?:Start|End)[^"']*["'][^>]*>/g,marker=>marker.replace(/markerWidth="([\d.]+)"/,(_,n)=>'markerWidth="'+(Number(n)*.76)+'"').replace(/markerHeight="([\d.]+)"/,(_,n)=>'markerHeight="'+(Number(n)*.76)+'"'));
  return {svg:adjusted.replace(b.root,root+fill),width,height,padded:p};
}
