import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
export const token=()=>randomBytes(32).toString('base64url')
export const hash=s=>createHash('sha256').update(s).digest('hex')
export const now=()=>Date.now()
export class RequestError extends Error {
  constructor(status,message){super(message);this.status=status}
}
export function ensure(ok,code=400,message='参数不正确'){
  if(!ok) throw new RequestError(code,message)
}
export function open(file){
  mkdirSync(dirname(file),{recursive:true,mode:0o700})
  const db=new DatabaseSync(file)
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,role TEXT DEFAULT 'user',banned INTEGER DEFAULT 0,created INTEGER);
  CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,user INTEGER REFERENCES users(id),digest TEXT UNIQUE,device TEXT,expires INTEGER);
  CREATE TABLE IF NOT EXISTS codes(email TEXT,purpose TEXT,digest TEXT,expires INTEGER,tries INTEGER,PRIMARY KEY(email,purpose));
  CREATE TABLE IF NOT EXISTS api_keys(id TEXT PRIMARY KEY,user INTEGER REFERENCES users(id),digest TEXT UNIQUE,name TEXT,prefix TEXT,created INTEGER);
  CREATE TABLE IF NOT EXISTS wallets(user INTEGER PRIMARY KEY REFERENCES users(id),balance INTEGER NOT NULL DEFAULT 0 CHECK(balance>=0),credits INTEGER NOT NULL DEFAULT 0 CHECK(credits>=0)) STRICT;
  CREATE TABLE IF NOT EXISTS wallet_transactions(id INTEGER PRIMARY KEY,user INTEGER REFERENCES users(id),amount INTEGER,credits INTEGER,reason TEXT,ref TEXT,time INTEGER,UNIQUE(reason,ref)) STRICT;
  CREATE TABLE IF NOT EXISTS plans(id TEXT PRIMARY KEY,title TEXT,cost INTEGER,credits INTEGER,active INTEGER) STRICT;
  CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,user INTEGER REFERENCES users(id),kind TEXT,amount INTEGER,status TEXT,created INTEGER,idem TEXT,UNIQUE(user,idem)) STRICT;
  CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY,order_id TEXT UNIQUE REFERENCES orders(id),amount INTEGER,status TEXT,time INTEGER) STRICT;
  CREATE TABLE IF NOT EXISTS api_channels(id TEXT PRIMARY KEY,enabled INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS models(id TEXT PRIMARY KEY,channel TEXT REFERENCES api_channels(id),upstream TEXT,enabled INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS model_prices(model TEXT PRIMARY KEY,version INTEGER,rate TEXT);
  CREATE TABLE IF NOT EXISTS price_history(id INTEGER PRIMARY KEY,model TEXT,rate TEXT,prev INTEGER,status TEXT,time INTEGER);
  CREATE TABLE IF NOT EXISTS usage_records(id TEXT PRIMARY KEY,user INTEGER REFERENCES users(id),model TEXT,snapshot TEXT,input INTEGER,output INTEGER,cached INTEGER,amount INTEGER,cost INTEGER,state TEXT,created INTEGER,idem TEXT,UNIQUE(user,idem)) STRICT;
  CREATE TABLE IF NOT EXISTS audit_logs(id INTEGER PRIMARY KEY,actor INTEGER,event TEXT,detail TEXT,time INTEGER);
  CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY,value TEXT);
  CREATE INDEX IF NOT EXISTS usage_user ON usage_records(user,created);
  CREATE INDEX IF NOT EXISTS wallet_user ON wallet_transactions(user,time);
  CREATE INDEX IF NOT EXISTS orders_user ON orders(user,created);
  CREATE INDEX IF NOT EXISTS price_model ON price_history(model,id);`)
  const one=(sql,...args)=>db.prepare(sql).get(...args)
  const all=(sql,...args)=>db.prepare(sql).all(...args)
  const run=(sql,...args)=>db.prepare(sql).run(...args)
  const tx=fn=>{
    db.exec('BEGIN IMMEDIATE')
    try{const val=fn();db.exec('COMMIT');return val}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  const audit=(actor,event,detail)=>run('INSERT INTO audit_logs(actor,event,detail,time) VALUES(?,?,?,?)',actor,event,String(detail),now())
  const set=(name,value)=>run('INSERT OR REPLACE INTO settings VALUES(?,?)',name,String(value))
  const setting=(name,def='')=>one('SELECT value FROM settings WHERE name=?',name)?.value??def
  function move(user,cash,credits,reason,ref){
    ensure([cash,credits].every(Number.isSafeInteger))
    const w=one('SELECT * FROM wallets WHERE user=?',user)
    ensure(w&&w.balance+cash>=0&&w.credits+credits>=0,402,'余额不足')
    ensure([w.balance+cash,w.credits+credits].every(Number.isSafeInteger))
    run('UPDATE wallets SET balance=balance+?, credits=credits+? WHERE user=?',cash,credits,user)
    run('INSERT INTO wallet_transactions(user,amount,credits,reason,ref,time) VALUES(?,?,?,?,?,?)',user,cash,credits,reason,ref,now())
  }
  return {db,one,all,run,tx,audit,set,setting,move}
}
