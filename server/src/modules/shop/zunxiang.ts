// P5-3 / §22.3：zunXiangData 配置的懒加载缓存（原 index.ts 顶层，逐字下沉）。
// 初始化时机不变：首次调用 zunXiangIds() 时读表；读表失败回退 ['1']，与迁移前一致。
import { readFileSync } from 'node:fs';

let _zunXiangIds: string[] | null = null;
/** zunXiangData 配置里的尊享档位 id（客户端会按 id 回查该表） */
export function zunXiangIds(): string[] {
  if (_zunXiangIds) return _zunXiangIds;
  try {
    const raw = readFileSync(new URL('../../../data/config/zunXiangData.txt', import.meta.url).pathname, 'utf8');
    _zunXiangIds = raw.split('\n').filter((l) => l.trim()).slice(2).map((l) => l.split('`')[0].trim()).filter(Boolean);
  } catch {
    _zunXiangIds = ['1'];
  }
  return _zunXiangIds;
}
