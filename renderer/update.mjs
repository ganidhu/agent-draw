import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";

const REPO="ganidhu/agent-draw",ROOT="https://github.com/"+REPO+"/releases/download/";
const here=path.dirname(fileURLToPath(import.meta.url));
const sha=b=>createHash("sha256").update(b).digest("hex");
const MAX_ASSET=50*1024*1024;
export function platformName(platform=process.platform,arch=process.arch){
  if(platform==="darwin"&&arch==="arm64")return "macos-arm64";
  if(platform==="linux"&&arch==="x64")return "linux-x86_64";
  throw new Error("no prebuilt release for "+platform+"/"+arch);
}
function version(v){
  const m=String(v).match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  if(!m)throw new Error("invalid release version "+v);
  const nums=m.slice(1).map(Number);
  if(nums.some(x=>!Number.isSafeInteger(x)))throw new Error("invalid release version");
  return nums;
}
export function newer(latest,current){
  const a=version(latest),b=version(current);
  for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i];
  return false;
}
export function selectAssets(release,platform){
  version(release.tag_name);
  if(release.draft||release.prerelease)throw new Error("latest release is not stable");
  const name="agent-draw-"+platform+".tar.gz";
  const expected=[name,"SHA256SUMS.txt"].map(n=>{
    const found=release.assets.filter(a=>a.name===n);
    if(found.length!==1)throw new Error("release lacks unique asset "+n);
    const asset=found[0],url=ROOT+release.tag_name+"/"+n;
    if(asset.browser_download_url!==url||!Number.isInteger(asset.size)||asset.size<=0||asset.size>MAX_ASSET)throw new Error("unexpected release asset "+n);
    return asset;
  });
  return {tag:release.tag_name,name,archive:expected[0],manifest:expected[1]};
}
export function verifyArchive(archive,manifest,asset){
  const lines=String(manifest).split(/\r?\n/).map(s=>s.match(/^([0-9a-f]{64})\s+\*?(\S+)$/i)).filter(Boolean).filter(m=>m[2]===asset.name);
  if(lines.length!==1||sha(archive)!==lines[0][1].toLowerCase())throw new Error("release checksum mismatch");
  if(asset.digest&&asset.digest!=="sha256:"+sha(archive))throw new Error("GitHub asset digest mismatch");
  if(archive.length!==asset.size)throw new Error("release asset size mismatch");
}
async function fetchBytes(url,max,accept="application/octet-stream"){
  const response=await fetch(url,{headers:{"User-Agent":"agent-draw-updater","Accept":accept,"Cache-Control":"no-cache"},signal:AbortSignal.timeout(120000)});
  if(!response.ok)throw new Error("download failed: HTTP "+response.status);
  const reader=response.body.getReader(),chunks=[];let total=0;
  try{
    while(true){const {value,done}=await reader.read();if(done)break;total+=value.length;if(total>max)throw new Error("download exceeds size limit");chunks.push(Buffer.from(value))}
    return Buffer.concat(chunks,total);
  }finally{await reader.cancel().catch(()=>{})}
}
function run(cmd,args,options={}){
  const r=spawnSync(cmd,args,{encoding:"utf8",timeout:120000,...options});
  if(r.error||r.status!==0)throw new Error(cmd+" failed: "+(r.error?.message||r.stderr||r.status));return r.stdout||"";
}
export function validateTarList(list,prefix){
  const paths=list.trim().split(/\r?\n/);
  if(!paths.length||paths.length>10000)throw new Error("invalid archive file count");
  for(const file of paths){
    const segments=file.split("/");
    if(segments[0]!==prefix||segments.includes("..")||file.startsWith("/")||file.includes("\\")||/[\x00-\x1f]/.test(file))throw new Error("unsafe archive path");
  }
  if(!paths.includes(prefix+"/draw")||!paths.includes(prefix+"/install-prebuilt.sh"))throw new Error("incomplete release archive");
}
export async function updateCLI(current){
  const platform=platformName();
  const release=JSON.parse((await fetchBytes("https://api.github.com/repos/"+REPO+"/releases/latest?cache_bust="+Date.now(),2*1024*1024,"application/vnd.github+json")).toString("utf8"));
  if(!newer(release.tag_name,current)){console.log("Agent Draw "+current+" is already up to date.");return}
  const a=selectAssets(release,platform);
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"agent-draw-update-"));
  try{
    const archive=await fetchBytes(a.archive.browser_download_url,MAX_ASSET);
    const manifest=await fetchBytes(a.manifest.browser_download_url,128*1024);
    if(a.manifest.digest&&a.manifest.digest!=="sha256:"+sha(manifest))throw new Error("manifest digest mismatch");
    verifyArchive(archive,manifest.toString("utf8"),a.archive);
    const file=path.join(temp,a.name),prefix=a.name.replace(/\.tar\.gz$/,"");
    fs.writeFileSync(file,archive,{mode:0o600});
    validateTarList(run("tar",["-tzf",file]),prefix);
    const verbose=run("tar",["-tvzf",file]).trim().split(/\r?\n/);
    if(verbose.some(l=>!["d","-"].includes(l[0])))throw new Error("archive contains unsupported links or special files");
    run("tar",["-xzf",file,"-C",temp]);
    const folder=path.join(temp,prefix),installer=path.join(folder,"install-prebuilt.sh");
    const nativeOnly=!fs.existsSync(path.join(here,"..","node_modules",".bin","mmdc"));
    console.log("Installing verified Agent Draw "+a.tag+"...");
    run("/bin/sh",[installer,...(nativeOnly?["--native-only"]:[])],{cwd:folder,stdio:"inherit"});
    console.log("Updated to "+a.tag+".");
  }finally{fs.rmSync(temp,{recursive:true,force:true})}
}
