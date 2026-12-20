#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export VITE_HULAB=true
out=dist/hulab
rm -rf "$out"
mkdir -p "$out"
for target in domain path; do
  base=/
  if [[ $target == path ]]; then base=/stock/; fi
  STOCK_BASE=$base ./node_modules/.bin/vite build
  mv client/dist "$out/$target"
  node -e '
    const {readFileSync,existsSync}=require("node:fs"), assert=require("node:assert/strict");
    const [dir,base]=process.argv.slice(1);
    const m=JSON.parse(readFileSync(dir+"/manifest.webmanifest"));
    for (const key of ["id","scope","start_url"]) assert.equal(m[key],base);
    assert.equal(m.display,"standalone");
    assert(existsSync(dir+"/sw.js"));
    for (const i of m.icons) assert(i.src.startsWith(base)&&existsSync(dir+"/"+i.src.slice(base.length)));
  ' "$out/$target" "$base"
done
./node_modules/.bin/esbuild server/src/app.ts --bundle --platform=node --format=esm --target=node22 \
  --banner:js="import {createRequire as makeRequire} from 'node:module';const require=makeRequire(import.meta.url);" \
  --outfile="$out/app.mjs"
node --input-type=module <<'NODE'
import {startServer} from './dist/hulab/app.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
const dataDir=mkdtempSync(tmpdir()+'/stock-build-');
process.env.ACCESS_PASSWORD=randomBytes(24).toString('hex');
const {server,dbManager}=await startServer({host:'127.0.0.1',port:31689,dataDir,clientDistDir:dataDir+'/empty'});
try {
  const api='http://127.0.0.1:31689/api/';
  assert.equal((await fetch(api+'items')).status,401);
  const {token}=await (await fetch(api+'auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:process.env.ACCESS_PASSWORD})})).json();
  assert(token);
  for(const path of ['dashboard','items/template.xlsx']){
    assert.equal((await fetch(api+path,{headers:{Authorization:'Bearer '+token}})).status,200);
  }
} finally {
  server.close();
  dbManager.close();
  rmSync(dataDir,{recursive:true,force:true});
}
NODE
