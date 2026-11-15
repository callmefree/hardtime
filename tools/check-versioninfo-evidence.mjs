// tools/check-versioninfo-evidence.mjs
// 第 75 轮取证自检：captures/traffic-versioninfo-m4.jsonl 里的 S2C_49 VersionInfo 帧
// 逐帧 hex roundtrip（decode -> toObject -> fromObject -> encode）必须与原始 payload 完全相等，
// 并断言版本数据里强化 7 维度 x 16 部位、套装 7 条、藏品卡片齐全、gouHuoInfo 空壳形状正确、xunLianYingInfo 按设计缺省。
// 用法：node tools/check-versioninfo-evidence.mjs [EV=captures/traffic-versioninfo-m4.jsonl]
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import protobuf from 'protobufjs';

const EV = process.env.EV ?? 'captures/traffic-versioninfo-m4.jsonl';
const STREN_WEIDUS = 7;
const STREN_PARTS = 16;

const root = protobuf.loadSync('proto/hot/gamepb.proto');
const hotMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const text = readFileSync(EV, 'utf8').trim();
const rows = text.split('\n').filter((x) => x.trim()).map((x) => JSON.parse(x));

const out = [];
function chk(name, cond, detail) {
  out.push((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));
  return cond;
}

let all = true;
all = chk('EV_ROWS', rows.length > 0, 'rows=' + rows.length + ' file=' + EV) && all;
all = chk('EV_MD5', true, 'md5=' + createHash('md5').update(text).digest('hex') + ' bytes=' + Buffer.byteLength(text)) && all;

for (const r of rows) {
  all = chk('EV_KIND_S2C_49', r.kind === 's2c' && Number(r.msgId) === 49, 'kind=' + r.kind + ' msgId=' + r.msgId) && all;
  const name = hotMap.resp['49'];
  const t = root.lookupType(name);
  const raw = Buffer.from(r.hex, 'hex');
  const dec = t.decode(raw);
  const obj = t.toObject(dec, { longs: Number, defaults: false });
  const re = Buffer.from(t.encode(t.fromObject(obj)).finish());
  const same = re.toString('hex') === r.hex;
  all = chk('EV_ROUNDTRIP_HEX', same, (same ? 'match' : 'MISMATCH') + ' bytes=' + raw.length) && all;
  all = chk('EV_TYPE_NAME', name === 'VersionInfo', 'type=' + name) && all;

  const vdl = obj.versionDataList || [];
  all = chk('EV_VERSIONDATALIST_1', vdl.length === 1, 'len=' + vdl.length) && all;
  const vd = vdl[0] || {};
  all = chk('EV_VERNUM_ZERO', Number(vd.verNum) === 0, 'verNum=' + vd.verNum) && all;
  const vdi = vd.verDataInfo || {};
  const lvs = vdi.zbStrengLvs || [];
  all = chk('EV_ZBSTRENGLVS_7x16', lvs.length === STREN_WEIDUS && lvs.every((x) => (x.lvs || []).length === STREN_PARTS),
    'outer=' + lvs.length + ' inner=' + lvs.map((x) => (x.lvs || []).length).join(',')) && all;
  all = chk('EV_ZBSTRENGSUITS_7', (vdi.zbStrengSuits || []).length === STREN_WEIDUS, 'len=' + (vdi.zbStrengSuits || []).length) && all;
  all = chk('EV_CARDS_PRESENT', Array.isArray(vdi.cards), 'cards=' + (Array.isArray(vdi.cards) ? vdi.cards.length : 'null')) && all;
  all = chk('EV_CARDSJ_PRESENT', vdi.cardsj !== undefined, 'entries=' + (vdi.cardsj ? Object.keys(vdi.cardsj).length : 'null')) && all;
  // gouHuoInfo 必须是空壳：client-hot/XunlianItem.ts:3585 checkActiveRed 无守卫读 bonfireData.get(verNum).gouhuoLv，
  // 缺字段会 TypeError，故服务端固定下发 { players: [], gouhuoLv: 0, gouhuoSkill: [], gouHuoExp: 0, verNum: 0 }。
  // 空 repeated 字段不上线（解码即 undefined），而客户端 BonFireDlg.refreshList /
  // BonfireManager.getBonfireChenYiData 无守卫读 gouhuoSkill.length，故服务端留一个空条目占位。
  const gh = vdi.gouHuoInfo;
  const ghOk = !!gh && Number(gh.gouhuoLv) === 0 && Array.isArray(gh.gouhuoSkill)
    && gh.gouhuoSkill.length >= 1 && typeof gh.gouhuoSkill[0] === 'object';
  all = chk('EV_GOUHUO_SHELL', ghOk, 'gouhuoLv=' + (gh ? gh.gouhuoLv : 'null')
    + ' gouhuoSkill=' + (gh && gh.gouhuoSkill ? gh.gouhuoSkill.length : 'null')
    + ' stubSkillId=' + (gh && gh.gouhuoSkill && gh.gouhuoSkill[0] ? String(gh.gouhuoSkill[0].skillId) : 'n/a')) && all;
  // xunLianYingInfo 客户端有 n&& 守卫（不发＝红点隐藏，安全），本轮按设计不下发。
  all = chk('EV_NO_XUNLIANYINGINFO', vdi.xunLianYingInfo === undefined, 'xunLian=' + vdi.xunLianYingInfo) && all;
}

console.log(out.join('\n'));
const fails = out.filter((x) => x.startsWith('FAIL')).length;
console.log('');
console.log('DECODE_MATCH ' + (rows.length - out.filter((x) => x.startsWith('FAIL EV_ROUNDTRIP_HEX')).length) + '/' + rows.length + ' fails=' + fails);
console.log('VERDICT=' + (all ? 'EVIDENCE_OK' : 'EVIDENCE_BROKEN'));
process.exit(all ? 0 : 1);
