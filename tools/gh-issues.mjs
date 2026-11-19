#!/usr/bin/env node
// 把 docs/github-issues/*.md 批量建成 GitHub Issue（幂等：按标题去重）。
// 用法：
//   node tools/gh-issues.mjs --dry-run     只打印将要做什么
//   node tools/gh-issues.mjs               真建
// 凭证：$GITHUB_TOKEN 或 ~/.dsh/secrets/github_pat（600）
// 依赖：Node 18+ 内置 fetch；走 https_proxy 环境变量（如有）。
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIR = join(ROOT, 'docs', 'github-issues');
const REPO = process.env.GH_REPO || 'callmefree/hardtime';
const DRY = process.argv.includes('--dry-run');

const LABEL_COLORS = {
  blocked: 'd73a4a', protocol: '5319e7', device: '0e8a16', acceptance: 'fbca04',
};

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  const p = join(homedir(), '.dsh', 'secrets', 'github_pat');
  if (existsSync(p)) return readFileSync(p, 'utf8').trim();
  throw new Error('no token: set GITHUB_TOKEN or ~/.dsh/secrets/github_pat');
}
const TOK = token();

async function api(method, path, body) {
  const r = await fetch('https://api.github.com' + path, {
    method,
    headers: {
      authorization: 'Bearer ' + TOK,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'user-agent': 'hardtime-gh-issues',
      'x-github-api-version': '2022-11-28',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  if (!r.ok) throw new Error(method + ' ' + path + ' -> ' + r.status + ' ' + (json && json.message ? json.message : text.slice(0, 200)));
  return json;
}

// 解析草稿：标题/标签来自文件顶部 HTML 注释，正文去掉注释与首个 H1（避免与 issue 标题重复）
function parse(file) {
  const raw = readFileSync(join(DIR, file), 'utf8');
  const m = raw.match(/^<!--([\s\S]*?)-->/);
  const meta = m ? m[1] : '';
  const title = (meta.match(/标题：(.+)/) || [])[1];
  const labels = ((meta.match(/建议标签：(.+)/) || [])[1] || '').split(',').map(s => s.trim()).filter(Boolean);
  let body = raw.slice(m ? m[0].length : 0).trim();
  body = body.replace(/^#\s+.+\n+/, '');        // 去掉与标题重复的 H1
  if (!title) throw new Error(file + ': 缺标题');
  return { file, title: title.trim(), labels, body };
}

const files = readdirSync(DIR).filter(f => f.endsWith('.md') && f !== 'README.md').sort();
const drafts = files.map(parse);

// 既有 issue（含已关闭），用于按标题去重
const existing = [];
for (let page = 1; page <= 10; page++) {
  const rows = await api('GET', '/repos/' + REPO + '/issues?state=all&per_page=100&page=' + page);
  if (!rows.length) break;
  existing.push(...rows.filter(r => !r.pull_request));
  if (rows.length < 100) break;
}
const byTitle = new Map(existing.map(i => [i.title, i]));

// 既有标签
const haveLabels = new Set((await api('GET', '/repos/' + REPO + '/labels?per_page=100')).map(l => l.name));

const plan = [];
for (const d of drafts) {
  const hit = byTitle.get(d.title);
  plan.push({ ...d, exists: hit || null });
}

console.log('repo=' + REPO + ' drafts=' + drafts.length + ' existing_issues=' + existing.length + (DRY ? ' [DRY-RUN]' : ''));
const needLabels = new Set();
for (const p of plan) for (const l of p.labels) if (!haveLabels.has(l)) needLabels.add(l);

if (needLabels.size) {
  console.log('创建标签: ' + [...needLabels].join(', '));
  if (!DRY) {
    for (const name of needLabels) {
      const color = LABEL_COLORS[name] || (name.startsWith('family:') ? 'c5def5' : 'ededed');
      await api('POST', '/repos/' + REPO + '/labels', { name, color, description: name.startsWith('family:') ? '硬阻塞族：' + name.slice(7) : undefined });
    }
  }
}

let created = 0, skipped = 0;
for (const p of plan) {
  if (p.exists) {
    skipped++;
    console.log('SKIP  #' + p.exists.number + ' ' + p.title);
    continue;
  }
  if (DRY) { console.log('WOULD #? ' + p.title + '  [' + p.labels.join(', ') + ']'); continue; }
  const issue = await api('POST', '/repos/' + REPO + '/issues', { title: p.title, body: p.body, labels: p.labels });
  created++;
  console.log('NEW   #' + issue.number + ' ' + p.title + '  ' + issue.html_url);
}
console.log('done: created=' + created + ' skipped=' + skipped);
