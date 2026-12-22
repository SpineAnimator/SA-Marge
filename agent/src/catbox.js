import path from "node:path";
const ALLOWED_HOST="files.catbox.moe";
const MAX_FILE=128*1024*1024;
export function validateCatboxUrl(input) {
  let url;
  try { url=new URL(input); } catch { throw new Error("Invalid Catbox URL"); }
  if(url.protocol!=="https:"||url.hostname!==ALLOWED_HOST||url.port||url.username||url.password||url.search||url.hash) throw new Error("Only direct HTTPS files.catbox.moe links are allowed");
  const name=path.posix.basename(url.pathname);
  if(!name||name==="/"||name.includes("..")) throw new Error("Catbox URL must point to a file");
  return {url:url.href,filename:name};
}
export async function downloadCatboxFile(input,fetchImpl=fetch) {
  const source=validateCatboxUrl(input);
  const response=await fetchImpl(source.url,{redirect:"manual",signal:AbortSignal.timeout(30000)});
  if(response.status>=300&&response.status<400) throw new Error("Catbox redirects are not accepted");
  if(!response.ok) throw new Error("Catbox download failed with HTTP "+response.status);
  const declared=Number(response.headers.get("content-length")||0);
  if(declared>MAX_FILE) throw new Error("Catbox file exceeds 128 MB");
  const chunks=[];let size=0;
  if(response.body) {
    const reader=response.body.getReader();
    try {
      while(true) {
        const {done,value}=await reader.read();
        if(done) break;
        size+=value.byteLength;
        if(size>MAX_FILE) {await reader.cancel();throw new Error("Catbox file exceeds 128 MB");}
        chunks.push(Buffer.from(value));
      }
    } finally { reader.releaseLock(); }
  } else {
    const data=Buffer.from(await response.arrayBuffer());
    size=data.length;
    if(size>MAX_FILE) throw new Error("Catbox file exceeds 128 MB");
    chunks.push(data);
  }
  if(!size) throw new Error("Catbox file is empty");
  return {...source,data:Buffer.concat(chunks,size)};
}
