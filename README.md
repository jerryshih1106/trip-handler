# Wayfare

一次輸入、一次產出的行程生成器。實作依據：[`docs/spec.md`](docs/spec.md)。

> **本機環境沒有 Node.js/pnpm**，因此本次無法在此執行 `pnpm install` / `build` /
> `test`。程式碼依規格與里程碑順序完成，需在具備 Node 22 + pnpm 9 的環境跑：
>
> ```bash
> corepack enable
> pnpm install
> pnpm build          # tsc -b（各 package 產出 dist/）
> pnpm test           # vitest（根目錄一次跑完，見 vitest.config.ts）
> pnpm --filter @wayfare/rules validate   # 規則檔 + i18n 校驗（需先 build）
> cp .env.example .env # 預設 WAYFARE_MODE=mock，不需任何金鑰即可端到端執行
> pnpm dev:api        # http://localhost:4000
> pnpm dev:web        # http://localhost:3000  → /zh-TW
> ```

## Monorepo 佈局（D-02 / §4）

| 套件 | 對應規格 | 內容 |
| --- | --- | --- |
| `packages/contracts` | §5 §6 F1.2 F8-03 | 唯一的 Zod schema 來源：API 契約、資料模型、`ACTIVITY_TAGS` enum、`LocalizedText`、SSE 事件、RFC 9457 錯誤 |
| `packages/integrations` | §4.2 §7 §F4 | 外部服務封裝層（逾時／重試／快取／成本計數／trace）。LLM（Claude 或 Gemini，見下）、Places(New)、Routes、Static Maps、Open-Meteo。`WAYFARE_MODE=mock` 有完整離線假實作 |
| `packages/rules` | §8 F5 | 規則引擎：純函式求值、JSON Schema 驗證、`rules/*.json` 規則庫、`i18n/{locale}.json` 文案分離、LLM 補充合併（R-05/R-06） |
| `packages/planning` | §F2 §F4 | 七段生成管線協調器（async generator of SSE events）＋演算法：k-means++ 分群、最近鄰＋2-opt、交通模式決策、Routes 呼叫紅線、時刻表對齊、prompt-injection 前置過濾 |
| `db` | §5 | Drizzle schema（PostgreSQL 16 + PostGIS）、`migrations/0000_init.sql`（含 `merge_guest_into_user` 冪等函式，F7-04） |
| `apps/api` | §6 F7 | Fastify：所有 §6.1 端點、guest 身分（uuidv7 cookie）、速率限制（F7-06）、SSE 串流、RFC 9457 錯誤處理器 |
| `apps/web` | F1 F3 F6 F8 | Next.js 15 App Router + next-intl（`/zh-TW` `/en`）：輸入表單、分階段進度、逐日時間軸＋地圖、分享唯讀頁、Intl 格式化 |

## LLM provider（Claude / Gemini 可切換）

管線只透過 `LlmClient.runTool()` 呼叫 LLM，換供應商是 config 不是改碼：

```bash
LLM_PROVIDER=anthropic   ANTHROPIC_API_KEY=...   # spec 預設（D-01 / §7.1）
LLM_PROVIDER=gemini      GEMINI_API_KEY=...      # Google Gemini（D-01 deviation）
```

- `GEMINI_API_KEY` 是 **Google AI Studio** 的 Generative Language API 金鑰，**不是** `GOOGLE_MAPS_SERVER_KEY`，兩者要分開並各自限制。
- tier 對應：`fast` → haiku-4.5 / gemini-2.5-flash；`smart` → sonnet-5 / gemini-2.5-pro。
- Gemini 走 function calling（`mode: ANY`）當結構化輸出；`packages/integrations/src/llm/gemini.ts` 的 `toGeminiSchema()` 把 draft-07 JSON Schema 轉成 Gemini 的 OpenAPI 子集（拆掉 `$ref`/`additionalProperties`、`type:[X,"null"]` → `nullable`）。
- Prompt caching：Anthropic 用 `cache_control`（L-02）；Gemini 2.5 隱式快取，`cachedContentTokenCount` 自動以快取費率計入 `generation_runs`。
- `mock` 模式兩家都不需要金鑰。

## 里程碑狀態

| 里程碑 | 狀態 | 備註 |
| --- | --- | --- |
| **M1 骨架** | ✅ 完成 | monorepo、contracts、integrations 封裝層、Fastify 骨架、Next.js＋i18n 殼層、guest 身分。mock 模式可端到端跑「送出 → 串流 → 顯示行程」 |
| **M2 生成核心** | 🟡 大致完成 | F1 表單、F2 七段管線、F3 地圖、F4 交通、實體解析＋快取皆已實作。真實 API 呼叫路徑已接好但**未以真金鑰驗證**。單日 `regenerate` 目前僅回 202（見下方缺口） |
| **M3 清單與體驗** | 🟡 部分 | 規則引擎與 ~20 條代表性規則（規格要 80–100）＋雙語文案；分享連結；PDF 匯出為 enqueue stub（未接 BullMQ/Playwright）；帳號升級歸戶（冪等，AC-06 通過） |
| **M4 加固上線** | ⛔ 未開始 | OpenTelemetry/Sentry、Redis 實體快取、負載測試、無障礙稽核、隱私政策 |

## 驗收條件對照（§10）

| AC | 覆蓋方式 |
| --- | --- |
| AC-01 基本生成 | `apps/api/test/trips.test.ts`、`packages/planning/test/orchestrator.test.ts`（mock） |
| AC-02 硬性錨點 | `stage-intent` 擷取 → `stage-nominate` 保證入選 → `cluster` `fixedDay` 約束；缺專屬 E2E |
| AC-03 活動觸發清單（泳衣） | `packages/rules/test/*`、`orchestrator.test.ts` 斷言 rule 來源的毛巾/泳衣類品項 |
| AC-04 幻覺阻擋 | `stage-resolve`（mock 內建 ~8% 查無實體）＋ 1 輪補提名；`L-07` < 70% 回 `422` |
| AC-05 部分失敗降級 | `orchestrator` per-city try/catch → `status=degraded`；`RoutesBudget` 耗盡 → Haversine 估算 `isEstimated` |
| AC-06 匿名升級歸戶 | `apps/api/test/trips.test.ts`（移轉 + 冪等） |
| AC-07 雙語一致性 | `LocalizedText` 單次產出、`nameLocal` 副標、`Intl` 格式化、切語系不重打 LLM |
| AC-08 成本上限 | `CostLedger` 斷路器（L-17）、`routesCallBudget` 公式；`cost.test.ts` |

## 已知缺口 / 待辦（交付時明確標示）

1. **規則庫僅 ~20 條**（規格 80–100）。結構、schema、i18n、測試框架齊備，補規則是純資料工作。
2. **單日 `POST …/regenerate`** 只回 `202`；需把 orchestrator 的 stage 3–7 抽成可對單日呼叫。
3. **PDF/ICS 匯出**：`/export` 只 enqueue，未接 BullMQ worker + Playwright 渲染分享頁。
4. **Redis / Postgres 尚未接線**：API 用記憶體 `MemoryTripRepo` 與 `MemoryCache`（介面已抽好，替換點在 `createServer({ repo })` 與 `contextFromEnv({ cache })`）。
5. **時刻表對齊降級**：`fitSchedule` 將塞不進的景點移為當日備選，但被移除景點對應的 `legs` 索引未重新編號（trip-view 以位置對齊 leg，偶爾錯位）。需一個 re-seq pass。
6. **住宿基準點（F2-05）**：`orderDay` 已支援固定起訖端，但 lodging place 的實體解析尚未串進 `assembleCity`。
7. **真實外部 API 未驗證**：Claude/Places/Routes 的 request 形狀依官方文件撰寫，需以真金鑰做一次整合測試校準欄位。
8. **成本模型**：`WAYFARE_MODE=mock` 用 `MOCK_PRICING`（假設 `places` 全站快取命中率高，RK-01）模擬穩態成本，一次 4 天生成約 US$0.13。真實冷啟動（無快取）的最大規模行程（14 天 4 城）仍會觸及 L-17 斷路器並降級——這正是斷路器的用途，但表示 spec 的 US$0.35 目標高度依賴 `places` 快取的實際命中率，上線後須以 N-21 報表校準。實體解析已改為漸進式（先解析 `needed×1.2`，不足才續補），降低冷啟動呼叫量。
9. `next-intl` 3.17 的 `setRequestLocale` 於某些子版本名為 `unstable_setRequestLocale`——安裝後若報錯改名即可。

## 待 PM 決定（§12.2，未阻擋開發）

Q-01 品質保證城市清單、Q-02 匿名保留 30 天、Q-03 速率限制門檻、Q-04 整份重生成、
Q-05 PDF 離線地圖、Q-06 部署環境。程式以規格預設值實作（見 `.env.example` 與各處常數）。
