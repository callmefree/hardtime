import { registerBundle, requireModule, listModules } from './systemjs-lite.mjs';
const A = '/workspace/.tmp/yxmxt/app-assets';
registerBundle(`${A}/assets/src/chunks/bundle.js`);
registerBundle(`${A}/assets/assets/script/index.js`);
console.log('registered:', listModules().length);
for (const m of ['minimal.js', 'index-minimal.js', 'gamepb.js']) {
  try {
    const e = requireModule(m);
    console.log(`\n== ${m} keys:`, Object.keys(e).slice(0, 8));
    if (e.default) console.log('   default keys:', Object.keys(e.default).slice(0, 10), 'typeof', typeof e.default);
  } catch (err) { console.log(m, 'ERR', err.message); }
}
