import fs from 'node:fs';
const src = process.argv[2] || '/workspace/.tmp/batch25e/world-clean-867b.json';
const world = JSON.parse(fs.readFileSync(src, 'utf8'));
const players = world.players || [];
let ultHit = 0, ztHit = 0, lockHit = 0, equipHit = 0, detail = [];
for (const p of players) {
  const ub = p.guild?.ultBuff; if (ub && (ub.buff && Object.keys(ub.buff).length)) { ultHit++; detail.push(p.id + ' ultBuff ' + JSON.stringify(ub.buff)); }
  const tt = p.zhantuan?.talentTotal; const spent = p.zhantuan?.talents ? Object.values(p.zhantuan.talents).reduce((s,v)=>s+Number(v||0),0) : 0;
  if (tt != null || spent > 20) { ztHit++; detail.push(p.id + ' talentTotal=' + tt + ' spent=' + spent); }
  const locks = p.shenqiCoreLock ? Object.values(p.shenqiCoreLock).filter(v=>Number(v)).length : 0; if (locks) lockHit++;
  const eq = p.shenqiCoreEquip ? Object.values(p.shenqiCoreEquip).filter(Boolean).length : 0; if (eq) equipHit++;
}
console.log('players=' + players.length);
console.log('ultBuff(nonempty) players=' + ultHit);
console.log('zhantuan talentTotal/spent>20 players=' + ztHit);
console.log('locked cores players=' + lockHit + ' equipped players=' + equipHit);
for (const d of detail.slice(0,20)) console.log(' ' + d);
console.log('DRY-RUN migrate needed: ultBuff hydrate lazy(0), talentTotal default0(0), lock/equip keep(0)');
console.log('src=' + src);
