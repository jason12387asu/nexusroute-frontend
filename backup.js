import {backup, DatabaseSync} from 'node:sqlite'
import {randomBytes,createCipheriv,createDecipheriv,randomUUID} from 'node:crypto'
import {mkdir,open,stat,unlink,copyFile} from 'node:fs/promises'
import {constants,createReadStream,createWriteStream} from 'node:fs'
import {join,resolve} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {fileURLToPath} from 'node:url'
function keyOf(value){
  if(!/^[0-9a-f]{64}$/i.test(value||'')||new Set(value).size<8)throw Error('Use a separate 32-byte random hex BACKUP_KEY')
  return Buffer.from(value,'hex')
}
export async function snapshot(db,dir,key){
  const secret=keyOf(key)
  await mkdir(dir,{recursive:true,mode:0o700})
  const name=join(dir,Date.now()+'-'+randomUUID())
  const tmp=name+'.partial'
  await backup(db,tmp)
  try{
    const nonce=randomBytes(12)
    const cipher=createCipheriv('aes-256-gcm',secret,nonce)
    const out=createWriteStream(name+'.enc',{flags:'wx',mode:0o600})
    out.write(nonce)
    await pipeline(createReadStream(tmp),cipher,out)
    const fh=await open(name+'.enc','a')
    try{await fh.write(cipher.getAuthTag());await fh.sync()}finally{await fh.close()}
    return name+'.enc'
  }finally{await unlink(tmp)}
}
export async function restore(source,target,key){
  const size=(await stat(source)).size
  if(size<29)throw Error('Invalid archive')
  const fh=await open(source,'r'),nonce=Buffer.alloc(12),tag=Buffer.alloc(16)
  try{await fh.read(nonce,0,12,0);await fh.read(tag,0,16,size-16)}finally{await fh.close()}
  const decipher=createDecipheriv('aes-256-gcm',keyOf(key),nonce)
  decipher.setAuthTag(tag)
  const tmp=target+'.'+randomUUID()
  try{
    await pipeline(createReadStream(source,{start:12,end:size-17}),decipher,createWriteStream(tmp,{flags:'wx',mode:0o600}))
    const db=new DatabaseSync(tmp)
    try{
      if(db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw Error('Invalid database')
      db.exec("DELETE FROM sessions; DELETE FROM codes; UPDATE purchases SET state='review' WHERE state IN ('queued','sending');")
    }finally{db.close()}
    await copyFile(tmp,target,constants.COPYFILE_EXCL)
  }finally{await unlink(tmp).catch(()=>{})}
}
export function schedule(d,env){
  if(!env.BACKUP_KEY)return ()=>{}
  keyOf(env.BACKUP_KEY)
  let busy=false
  const run=async()=>{
    if(busy)return
    busy=true
    try{await snapshot(d.db,env.BACKUP_DIR||'backups',env.BACKUP_KEY);d.audit(null,'备份完成','')}
    catch{d.audit(null,'备份失败','请检查存储空间及权限')}
    finally{busy=false}
  }
  const timer=setInterval(run,86400000)
  return ()=>clearInterval(timer)
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [op,src,dst]=process.argv.slice(2)
  if(op==='restore'&&src&&dst)await restore(src,dst,process.env.BACKUP_KEY)
  else if(op==='save'){
    const db=new DatabaseSync(process.env.DB_FILE||'data/che.sqlite',{readOnly:true})
    try{console.log(await snapshot(db,process.env.BACKUP_DIR||'backups',process.env.BACKUP_KEY))}finally{db.close()}
  }else throw Error('Use save or restore <archive> <new-db-path>')
}
