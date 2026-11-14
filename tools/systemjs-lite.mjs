// systemjs-lite.mjs — 40 行级 SystemJS 兼容加载器，只为在 Node 里跑客户端自己那份
// protobuf 运行时与 gamepb 静态 schema（保证编解码与客户端字节级一致）。
//
// 客户端 bundle 形如：
//   System.register("chunks:///_virtual/<name>", [deps], (exports, context) => ({setters, execute}))
// 依赖名是 "./x.js" 这种相对名，基准是 chunks:///_virtual/。
// 只实现 instantiate + setters + execute + meta.url，够用即可。

import fs from 'node:fs';

const BASE = 'chunks:///_virtual/';
const registry = new Map(); // url -> { name, deps, declare }
const instances = new Map(); // url -> exports object

function toUrl(name) {
  if (name.startsWith('chunks://')) return name;
  return new URL(name, BASE).href;
}

globalThis.System = {
  // 两种调用形态都要吃：System.register(name, deps, declare) 与匿名
  // System.register(deps, declare)（bundle 头部的 chunk 包装用的就是后者）。
  register(name, deps, declare) {
    if (typeof name !== 'string') {
      // chunk 外层包装：execute 里只做内层 System.register，直接就地跑掉。
      const decl = deps({}, { meta: { url: BASE } });
      if (decl && typeof decl.execute === 'function') decl.execute();
      return;
    }
    registry.set(toUrl(name), { name, deps, declare });
  },
};

/** 只做注册（不执行），把 bundle 文本喂进来即可。 */
export function registerBundle(file) {
  const text = fs.readFileSync(file, 'utf8');
  // eslint-disable-next-line no-new-func
  new Function(text)();
  return registry.size;
}

export function listModules() {
  return [...registry.keys()];
}

/** 实例化一个模块（递归装依赖），返回它的 exports 对象。 */
export function requireModule(name) {
  const url = toUrl(name);
  const hit = instances.get(url);
  if (hit) return hit;
  const entry = registry.get(url);
  if (!entry) throw new Error(`module not registered: ${name} (${url})`);

  const exportsObj = Object.create(null);
  instances.set(url, exportsObj);
  const exportFn = (key, value) => {
    // SystemJS 的 exports(name, value) 会回传 value，客户端代码依赖这个返回值
    // （例如 `const url = t("__cjsMetaURL", meta.url)`），必须如实返回。
    if (typeof key === 'object' && key !== null) {
      Object.assign(exportsObj, key);
      return key;
    }
    exportsObj[key] = value;
    return value;
  };
  exportFn.__proto__ = null;

  const decl = entry.declare(exportFn, { meta: { url } });
  const depExports = (entry.deps ?? []).map((dep) => (dep ? requireModule(dep) : undefined));
  (decl.setters ?? []).forEach((set, i) => {
    if (depExports[i] !== undefined && typeof set === 'function') set(depExports[i]);
  });
  if (typeof decl.execute === 'function') decl.execute();
  return exportsObj;
}
