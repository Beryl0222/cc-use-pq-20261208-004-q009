import { createHash } from 'node:crypto';
import { openSync, closeSync, fsyncSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { InputError } from './shape.js';

export function stable(value:unknown):string {
  if(Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if(value && typeof value==='object'){
    const obj=value as Record<string,unknown>;
    return '{'+Object.keys(obj).filter(name=>obj[name]!==undefined).sort()
      .map(name=>JSON.stringify(name)+':'+stable(obj[name])).join(',')+'}';
  }
  return JSON.stringify(value) ?? 'null';
}

export function digest(value:unknown) {
  return createHash('sha256').update(stable(value)).digest('hex');
}

export function loadJson(path:string):unknown {
  const input=readFileSync(path,'utf8').replace(/^\ufeff/,'');
  try { return JSON.parse(input) as unknown; }
  catch { throw new InputError('json','无法解析 JSON 文件 '+path); }
}

export function loadLines(path:string):unknown[] {
  const input=readFileSync(path,'utf8').replace(/^\ufeff/,'');
  const rows:unknown[]=[];
  for(const [i,line] of input.split(/\r?\n/).entries()){
    if(!line.trim()) continue;
    try { rows.push(JSON.parse(line) as unknown); }
    catch { throw new InputError('jsonl','无法解析 '+path+' 第 '+(i+1)+' 行'); }
  }
  return rows;
}

export function writeJson(path:string, value:unknown):void {
  const tmp=path+'.'+randomUUID()+'.tmp';
  const fd=openSync(tmp,'wx',0o600);
  try {
    writeFileSync(fd,JSON.stringify(value,null,2)+'\n');
    fsyncSync(fd);
    closeSync(fd);
  } catch(error) {
    try { closeSync(fd); } catch {}
    unlinkSync(tmp);
    throw error;
  }
  try { renameSync(tmp,path); }
  catch(error) { unlinkSync(tmp); throw error; }
  if(process.platform!=='win32'){
    const dir=openSync(dirname(path),'r');
    try { fsyncSync(dir); } finally { closeSync(dir); }
  }
}
