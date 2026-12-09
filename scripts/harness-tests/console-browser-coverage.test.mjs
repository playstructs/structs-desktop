// Dispatcher presence audit; behavioral/native acceptance is checked separately.
import fs from 'node:fs';import assert from 'node:assert/strict';
const source=fs.readFileSync('src-tauri/src/mcp/web_board.rs','utf8'),services=fs.readFileSync('frontend/console/services.js','utf8'),main=fs.readFileSync('src-tauri/src/main.rs','utf8');
const handler=main.split('generate_handler![')[1].split('])')[0];
const registered=new Set([...handler.matchAll(/::([a-z][a-z0-9_]+)\s*,/g)].map(m=>m[1]));
const dispatcher=source.split('async fn board_invoke(')[1].split('\n        other => (')[0];
const routed=new Set([...dispatcher.matchAll(/^        ("[^"]+"(?: \| "[^"]+")*) =>/gm)].flatMap(m=>[...m[1].matchAll(/"([^"]+)"/g)].map(n=>n[1])));
const refusals=new Set([...source.split('const WEB_REFUSED:')[1].split('\n];')[0].matchAll(/\("([^"]+)"/g)].map(m=>m[1]));
// All command-like literals, including ternaries/variables, not just read('…').
const used=new Set([...services.matchAll(/'([a-z][a-z0-9_]+)'/g)].map(m=>m[1]).filter(c=>registered.has(c)));
// Dynamically composed commands in the service adapter.
for(const command of ['crew_grant','crew_revoke','sound_import','sound_export'])used.add(command);
assert.ok(used.size>100,'Command extraction unexpectedly empty');
assert.deepEqual([...used].filter(command=>!routed.has(command)&&!refusals.has(command)),[],'Missing browser dispatch or explicit refusal');
console.log('Console browser coverage: '+used.size+' registered command names have dispatch or an explicit refusal (presence only).');
