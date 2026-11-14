import { registerBundle, requireModule } from './systemjs-lite.mjs';
const A = '/workspace/.tmp/yxmxt/app-assets';
registerBundle(`${A}/assets/src/chunks/bundle.js`);
registerBundle(`${A}/assets/assets/script/index.js`);
const loader = requireModule('cjs-loader.mjs').default;
const gm = requireModule('gamepb.js');
console.log('gamepb exports:', Object.keys(gm), 'meta:', gm.__cjsMetaURL);
console.log('loader registry keys:', Object.keys(loader._registry));
