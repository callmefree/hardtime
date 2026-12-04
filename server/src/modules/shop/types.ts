// 商店/拍卖（Shop）域的纯类型定义（r344 Batch 9G S7 第 3 组：从 auction.ts 原样搬出，零运行时代码）。
//
// 为什么单独成文件：`core/deps.ts` 的 `auctionMine / auctionPage` 等字段签名要用 `Listing`，旧写法让
// core 反向 import 实现文件 `modules/shop/auction.ts`。搬完后 core 只依赖纯类型文件；auction.ts 继续
// re-export，既有 import 点（shop/index.ts、index.ts）零改动。
//
// 约束：本文件只放类型，不放常量/函数（Node 的 type stripping 会把整个文件擦成空模块）。

export interface Listing {
  /** 挂牌 id，客户端拿它买卖/下架 */
  id: string;
  sellerId: string;
  tempId: string;
  count: number;
  /** 单价 */
  price: number;
  /** 0 = 金币，1 = 钻石（客户端 AuctionBuyItem 里 type==0 显示金币图标） */
  currency: 0 | 1;
  /** 上架时间（ms） */
  date: number;
}
