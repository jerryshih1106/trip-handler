# Wayfare 旅遊規劃規格書

> 輸入國家、城市、天數與想去的地方，回傳一份有地圖、有交通接駁、有注意事項與行前清單的完整行程。
> **本文件為工程實作的唯一依據。**

| 項目 | 內容 |
| --- | --- |
| 版本 | v1.0 · Draft for Eng |
| 日期 | 2026-08-30 |
| 產品負責人 | jerry04170417 |
| 目標里程碑 | MVP · M1–M4（12 週） |
| 狀態 | 待工程評估 |

線上版（含架構圖與排版）：<https://claude.ai/code/artifact/90c424e4-740b-4a09-8993-a2ded8c50d48>

---

## 目錄

- [00 決策紀錄](#00-決策紀錄)
- [01 產品概述與目標](#01-產品概述與目標)
- [02 使用者與情境](#02-使用者與情境)
- [03 功能規格](#03-功能規格)
  - [F1 行程輸入](#f1-行程輸入)
  - [F2 行程生成引擎](#f2-行程生成引擎)
  - [F3 地圖與路線視覺化](#f3-地圖與路線視覺化)
  - [F4 交通規劃](#f4-交通規劃)
  - [F5 注意事項與準備清單](#f5-注意事項與準備清單)
  - [F6–F8 檢視、帳號與語言](#f6f8-檢視帳號與語言)
- [04 系統架構](#04-系統架構)
- [05 資料模型](#05-資料模型)
- [06 API 契約](#06-api-契約)
- [07 LLM 設計與防幻覺策略](#07-llm-設計與防幻覺策略)
- [08 規則引擎規格](#08-規則引擎規格)
- [09 非功能需求](#09-非功能需求)
- [10 驗收條件](#10-驗收條件)
- [11 分期計畫](#11-分期計畫)
- [12 風險與開放問題](#12-風險與開放問題)

---

## 00 決策紀錄

以下八項在需求訪談中已確認，是本規格的前提。任何一項變動都需重新評估工時與成本。

| ID | 決策項目 | 結論 | 對實作的直接影響 |
| --- | --- | --- | --- |
| D-01 | 內容來源 | LLM 生成 + 地圖 API 校正 | 需建立「生成 → 實體解析 → 驗證 → 修補」四段管線，見 §7 |
| D-02 | 平台 | RWD Web App | Next.js App Router 單一程式庫；不做原生 App |
| D-03 | 帳號 | 匿名可用，可選升級 | `guest_id` 為第一級公民；需實作行程歸戶合併，見 F7 |
| D-04 | 地圖服務 | Google Maps Platform | Places API (New)、Routes API、Maps JavaScript API、Static Maps |
| D-05 | 交通深度 | 市內逐段導航 | 每個相鄰景點對都要有 mode／時長／班次資訊；跨城市僅給模式與時長 |
| D-06 | 清單生成 | 規則引擎 + LLM 補充 | 規則為主、LLM 為輔且需標記來源，見 §8 |
| D-07 | 語言 | 中英雙語同步上線 | UI 走 next-intl；生成內容一次產出雙語欄位，見 F8 |
| D-08 | 交付範圍 | 完整 PRD + 技術規格 | 本文件 |

### 明確排除（Non-goals，MVP 不做）

機票／飯店／門票的比價與下訂、多人協作即時編輯、原生 App、離線地圖、行程中的即時導航與推播、使用者原創內容（評論／相片牆）、付費訂閱。**跨城市與國際段交通比價列為 Phase 2。**

---

## 01 產品概述與目標

### 1.1 要解決的問題

自由行旅客在出發前最耗時的不是「找到景點」，而是**把景點排成一天走得完的順序**。現有工具把這件事拆散在三個地方：部落格提供靈感但沒有動線、地圖能算路線但不會安排一天、行前清單散落在各種懶人包。使用者必須自己在三者之間手動來回，且無從得知「這樣排會不會太趕」。

### 1.2 產品定位

Wayfare 是一個**一次輸入、一次產出**的行程生成器。使用者給定國家、城市、天數與額外景點需求，系統在 30 秒內回傳一份含地圖動線、逐段交通、每日節奏與行前準備的完整行程，並允許輕量調整。它不做預訂，不做社群，只把「規劃」這一段做到可以直接照著走。

### 1.3 成功指標

| 層級 | 指標 | 定義 | MVP 目標 |
| --- | --- | --- | --- |
| 北極星 | 完成規劃率 | 送出表單 → 成功產出行程且停留 > 60 秒的比例 | ≥ 55% |
| 價值驗證 | 行程留存率 | 產出後執行儲存／分享／匯出任一動作的比例 | ≥ 30% |
| 品質 | 景點解析成功率 | LLM 提出的景點能在 Places API 找到對應實體的比例 | ≥ 92% |
| 品質 | 手動調整率 | 使用者在產出後刪除或換掉的景點佔比（越低越好） | ≤ 25% |
| 效能 | P95 產出時間 | 送出到完整行程渲染完成 | ≤ 25 秒 |
| 成本 | 單次生成成本 | LLM + Google Maps API 合計 | ≤ US$0.35 |
| 轉換 | 匿名升級率 | 匿名使用者完成註冊並歸戶的比例 | ≥ 12% |

---

## 02 使用者與情境

### 2.1 主要使用者

**Primary — 初次自由行的上班族**
3–7 天短程出國，行前時間破碎，最怕「排太滿走不完」與「漏帶東西」。需要一份可直接照做的行程，而非一堆選項。

**Primary — 有明確目標的體驗型旅客**
心裡已經有 2–4 個非去不可的點（如富良野薰衣草田、獨木舟行程），需要系統把這些點**當成硬性錨點**再補齊其餘行程與交通。

**Secondary — 親子／長輩同行的規劃者**
對步行距離、換乘次數、每日結束時間敏感。需要「節奏強度」可調與明確的體力提示。

### 2.2 核心 User Story

| ID | 身為…我想要…以便… | 優先級 |
| --- | --- | --- |
| US-01 | 身為旅客，我想輸入國家／城市／天數就得到一份完整行程，以便省下數小時的查找。 | P0 |
| US-02 | 身為旅客，我想指定必去景點，以便系統圍繞我的目標安排而不是給我制式路線。 | P0 |
| US-03 | 身為旅客，我想在地圖上看到每天的動線，以便判斷是否繞路或太趕。 | P0 |
| US-04 | 身為旅客，我想知道兩個景點之間搭什麼、多久、多少錢，以便當天不用臨時查。 | P0 |
| US-05 | 身為旅客，我想拿到針對這趟行程的注意事項與準備清單，以便不漏帶關鍵物品。 | P0 |
| US-06 | 身為旅客，我想刪掉不想去的景點並讓系統重排當天，以便微調成我要的樣子。 | P1 |
| US-07 | 身為旅客，我想不註冊就能用，之後再決定要不要存起來，以便先確認產品有沒有用。 | P0 |
| US-08 | 身為旅客，我想把行程分享給同行者或匯出 PDF，以便在旅途中離線查看。 | P1 |
| US-09 | 身為外籍／英語使用者，我想以英文使用並取得英文行程，以便理解內容。 | P0 |

### 2.3 主要流程

1. **輸入** — 單頁表單：國家 → 城市（可多城）→ 日期或天數 → 額外景點需求（自由文字 + 標籤）→ 節奏強度。
2. **生成** — 顯示分階段進度（理解需求 → 挑選景點 → 排定動線 → 計算交通 → 產生清單），每階段完成即串流顯示，不讓使用者面對空白等待。
3. **檢視** — 左側逐日時間軸、右側地圖動線，兩者 hover／點擊雙向連動。
4. **微調** — 刪除、鎖定、置換景點；當日重排並重算交通。
5. **帶走** — 分享連結、匯出 PDF；提示註冊以永久保存。

---

## 03 功能規格

需求編號格式 `F<模組>-<序號>`，全部可追溯至 [§10 驗收條件](#10-驗收條件)。

- **MUST** — MVP 必做
- **SHOULD** — MVP 目標但可讓步
- **MAY** — Phase 2

---

### F1 行程輸入

#### F1.1 欄位定義

| ID | 欄位 | 型別／控制項 | 必填 | 規則 |
| --- | --- | --- | --- | --- |
| F1-01 | 國家 | 下拉搜尋（ISO 3166-1 alpha-2） | 是 | MVP 開放全球，但僅對 `supported=true` 的國家保證品質；其餘顯示 beta 標記 |
| F1-02 | 城市 | 多選，Places Autocomplete 限縮於所選國家 | 是 | 1–4 座；超過 1 座時須指定各城停留天數，總和等於總天數 |
| F1-03 | 天數／日期 | 切換：純天數 或 起訖日期 | 是 | 1–14 天。選日期時可取得季節、節慶與天氣，品質較佳，UI 應預設此模式 |
| F1-04 | 額外景點需求 | 自由文字 ≤ 300 字 + 快選標籤 | 否 | 文字中被判定為具體地點者升級為**硬性錨點**（must-visit），主題偏好則為軟性權重 |
| F1-05 | 節奏強度 | 三段：輕鬆／標準／緊湊 | 是（預設標準） | 對應每日景點數 2–3／3–4／5–6，與每日活動時間上限 6／8／10 小時 |
| F1-06 | 同行組成 | 多選標籤：獨自／情侶／親子／長輩／朋友 | 否 | 影響景點篩選與清單規則（如親子觸發嬰兒用品規則） |
| F1-07 | 住宿基準點 | Places Autocomplete，每城一個 | 否 | 有填則每日動線以此為起訖點；未填則以當城地理中心估算 |

#### F1.2 快選標籤集

`美食` `自然風景` `歷史古蹟` `美術館・博物館` `購物` `親子` `戶外運動` `水上活動` `溫泉` `夜生活` `攝影景點` `小眾私房`

標籤即 `activity_tags`，同時作為 [§8 規則引擎](#08-規則引擎規格)的觸發條件。

> **工程約束**：此集合須定義為單一 enum，前後端與規則檔共用，**禁止各自硬編字串**。

#### F1.3 驗證與錯誤

- **F1-08 (MUST)** 天數 > 城市數 × 1；若 4 座城市配 3 天，直接阻擋並提示「每座城市至少需要 1 天」。
- **F1-09 (MUST)** 天數 > 7 且城市僅 1 座時，於送出前顯示非阻擋提示，建議增加城市或降低節奏。
- **F1-10 (MUST)** 自由文字需經 prompt injection 前置過濾（見 §7.4），偵測到指令式內容時剝除並照常處理，不對使用者報錯。
- **F1-11 (SHOULD)** 表單狀態寫入 `sessionStorage`，重新整理不遺失。

---

### F2 行程生成引擎

本模組是整個產品的核心，也是唯一同時牽涉 LLM 與地圖 API 的地方。

> **設計原則：LLM 只負責「提名與敘事」，所有事實性資料（座標、營業時間、交通時間、票價）一律來自 Google Maps API。**

#### F2.1 生成管線

1. **需求解析 · Intent Parse**
   將 F1 輸入（含自由文字）轉為結構化 `TripBrief`：硬性錨點清單、主題權重、節奏參數、同行組成、季節。模型 `claude-haiku-4-5-20251001`，低成本高頻。

2. **候選提名 · Candidate Nomination**
   模型 `claude-sonnet-5` 依 TripBrief 提出 `天數 × 每日上限 × 1.8` 個候選景點，每個含名稱（當地語言 + 英文）、所屬城市、建議停留分鐘數、推薦理由、activity_tags。**此步驟不產生座標。**

3. **實體解析 · Entity Resolution**
   逐一以 Places API (New) Text Search 解析，`locationBias` 設為該城市，取回 place_id、座標、營業時間、評分、評論數、價位。解析失敗或 `rating < 3.5 且 userRatingCount < 50` 者剔除。剔除後若某日不足額，回到步驟 2 補提名（最多 1 輪）。

4. **分群與排序 · Clustering & Routing**
   對已解析景點做地理分群（見 F2.2），每群指派到某一天，群內以最近鄰 + 2-opt 求近似最短路徑。硬性錨點享有固定日／固定序的約束。

5. **交通計算 · Transit Resolution**
   對每個相鄰景點對呼叫 Routes API 取得真實交通資訊（見 F4）。若某段耗時超過閾值，觸發一次局部重排。

6. **時刻表對齊 · Schedule Fitting**
   以每日起始時間（預設 09:00）依序累加「停留時間 + 交通時間」，比對各景點營業時間。衝突者調整順序或標記警示，無法解決則降級為「當日備選」。

7. **敘事與清單 · Narrative & Checklist**
   將定案行程回灌 `claude-sonnet-5` 產生每日主題、景點描述、注意事項；同時執行 [§8 規則引擎](#08-規則引擎規格)產生準備清單。兩者可並行。

#### F2.2 分群與排序演算法

- **F2-01 (MUST)** 以 Haversine 距離矩陣做 k-means（k = 該城停留天數），質心初始化採 k-means++ 並固定亂數種子，使同輸入可重現。
- **F2-02 (MUST)** 群大小需平衡：任一群景點數不得超過 `ceil(總數 / k) + 1`，超出者將離質心最遠的點移至最近的未滿群。
- **F2-03 (MUST)** 群到日期的指派需考量營業日：週一休館比例高的群不排在週一。
- **F2-04 (MUST)** 群內排序以最近鄰建初解，再跑 2-opt 至收斂或 200 次迭代。景點數 ≤ 8，計算成本可忽略。
- **F2-05 (MUST)** 有住宿基準點時，該點為每日路徑的固定起訖端。
- **F2-06 (MUST)** 硬性錨點若使用者指定日期，該日群組以錨點為質心重建。
- **F2-07 (SHOULD)** 用餐時段（12:00±1h、18:30±1h）自動插入鄰近餐飲類 POI，不佔用景點配額。

#### F2.3 串流與降級

- **F2-08 (MUST)** 生成以 SSE 串流回傳，事件型別：`stage`（階段變更）、`day`（單日行程完成）、`checklist`、`done`、`error`。首個 `stage` 事件須在 3 秒內送達。
- **F2-09 (MUST)** 任一步驟失敗時採用**部分成功**策略：已完成的天數照常回傳，失敗天數標記 `status=degraded` 並提供重試按鈕，**不整批失敗**。
- **F2-10 (MUST)** LLM 呼叫逾時 45 秒、重試 2 次（指數退避）；Places／Routes 逾時 8 秒、重試 1 次。
- **F2-11 (MUST)** Routes API 全數失敗時，降級為 Haversine 距離 ÷ 模式平均速度的估算值，並在 UI 標示「時間為估算」。

---

### F3 地圖與路線視覺化

定位是「簡易路線觀測」——幫助判讀動線是否合理，而非取代導航 App。

- **F3-01 (MUST)** 使用 Maps JavaScript API 搭配 `@vis.gl/react-google-maps`，Advanced Markers。地圖樣式以 Cloud-based Map Styling 建立淺／深兩套 mapId，隨主題切換。
- **F3-02 (MUST)** 標記以數字標號對應當日順序（1、2、3…），顏色以「日」區分，同日同色。日色盤為固定 7 色循環，需通過對比度檢查。
- **F3-03 (MUST)** 路線以 Routes API 回傳的 encoded polyline 繪製；步行段虛線、大眾運輸段實線並套用該路線官方色（無則用日色），開車段實線較粗。
- **F3-04 (MUST)** 預設只顯示「當前選取日」的動線；提供切換顯示全部天數。
- **F3-05 (MUST)** 地圖與左側時間軸雙向連動：hover 卡片 → 標記放大；點擊標記 → 卡片捲動至畫面內並高亮。
- **F3-06 (MUST)** 切換日期時以 `fitBounds` 帶動畫調整視野，保留 60px padding。`prefers-reduced-motion` 時直接跳轉。
- **F3-07 (MUST)** 行動版採上下佈局，地圖高度 40vh 可展開為全螢幕；桌機採左右 5:7。
- **F3-08 (SHOULD)** 每個景點提供「在 Google Maps 開啟」深連結（`https://www.google.com/maps/search/?api=1&query_place_id=`）。
- **F3-09 (SHOULD)** 分享頁與 PDF 使用 Static Maps API 產生靜態縮圖，避免載入互動地圖的成本。
- **F3-10 (MUST)** 地圖為輔助資訊，所有內容須在無地圖情況下仍完整可讀（PDF／螢幕閱讀器）。

> ⚠️ **成本注意**：Maps JavaScript API 以動態地圖載入次數計費。**禁止**在列表頁、卡片預覽、分享頁 OG 圖中掛載互動地圖，一律使用 Static Maps 或快取縮圖。

---

### F4 交通規劃

依 D-05，市內做到逐段導航，跨城市僅給模式與時長估算。

#### F4.1 交通模式決策

| 直線距離 | 優先模式 | 備援 | 備註 |
| --- | --- | --- | --- |
| < 1.0 km | 步行 | — | 步行時間 > 20 分改查大眾運輸 |
| 1.0 – 25 km | 大眾運輸 | 計程車／開車 | 該城無 transit 資料涵蓋時直接走備援 |
| 25 – 120 km | 大眾運輸（含城際鐵路） | 開車 | 標記為長程移動，佔用當日 2 個景點配額 |
| > 120 km | 跨城市移動 | — | 僅給建議工具與時長區間，不做逐段導航（Phase 2 接比價） |

#### F4.2 需求

- **F4-01 (MUST)** 每個相鄰景點對呼叫 Routes API `computeRoutes`，回傳 `duration`、`distanceMeters`、`polyline`、`travelAdvisory.transitFare`、`legs[].steps[].transitDetails`。
- **F4-02 (MUST)** 大眾運輸段須顯示：路線名稱／號碼、方向（headsign）、上車站、下車站、站數、班距或建議發車時間。
- **F4-03 (MUST)** `departureTime` 帶入該段的預估抵達時刻（而非當下時間），否則離峰／尖峰班表會失真。
- **F4-04 (MUST)** 票價缺漏時顯示「票價未提供」，**不得由 LLM 補值**。
- **F4-05 (MUST)** 單段交通時間 > 75 分（市內）觸發重排；重排後仍超標則於該段標示警示。
- **F4-06 (MUST)** 每日交通總時長 > 當日活動時間上限的 35% 時，於日摘要顯示「移動偏多」提示。
- **F4-07 (MUST)** Routes API 呼叫需批次化並快取：以 `(origin_place_id, dest_place_id, mode, 出發時段_小時)` 為 key 存 Redis，TTL 24 小時。
- **F4-08 (SHOULD)** 提供該城市的交通票券建議（如一日券、IC 卡），來源為人工維護的 `city_transit_notes` 表，非 LLM 生成。

> 🔴 **API 成本紅線**：單次生成的 Routes API 呼叫次數上限為 `總景點數 - 天數 + 天數×2`（含住宿往返）。實作須有**硬性計數器**，超過即停止並降級為估算，避免異常輸入造成費用暴衝。

---

### F5 注意事項與準備清單

使用者原始需求中的「划船建議帶泳衣」正是此模組的典型案例：**活動標籤 → 物品** 的映射必須由規則保證，不能靠 LLM 碰運氣。

#### F5.1 輸出結構

- **F5-01 (MUST)** 分為兩區：**注意事項**（行為性提醒，如「城堡內禁止腳架」）與**準備品項**（可打勾的物品清單）。
- **F5-02 (MUST)** 準備品項依類別分組：證件與金錢、衣物、電子與電力、藥品與健康、活動專用裝備、其他。
- **F5-03 (MUST)** 每一項須附**理由**與**來源標記**（`rule` 或 `llm`），UI 對 `llm` 來源顯示「AI 建議」標籤。
- **F5-04 (MUST)** 每一項標示優先級：`critical`（缺了無法成行，如簽證、護照效期）、`recommended`、`optional`。`critical` 置頂並以警示色呈現。
- **F5-05 (MUST)** 品項可勾選，狀態存於 `trip_checklist_state`，匿名使用者亦保留。
- **F5-06 (SHOULD)** 可匯出為純文字清單，便於貼到通訊軟體。

#### F5.2 觸發來源

| 觸發維度 | 資料來源 | 範例輸出 |
| --- | --- | --- |
| 活動標籤 | 行程中所有景點的 activity_tags 聯集 | 水上活動 → 泳衣、防水袋、快乾毛巾、防水手機殼 |
| 目的地國家 | `country_profiles` 表（人工維護） | 日本 → A 型插座 100V、現金備用、藥妝退稅門檻 |
| 季節與天氣 | 出發月份 + Open-Meteo 氣候平均值 | 2 月北海道 → 雪靴、發熱衣、暖暖包 |
| 行程長度 | 天數 | > 7 天 → 洗衣袋、分裝瓶 |
| 同行組成 | F1-06 | 親子 → 兒童常備藥、推車動線提醒 |
| 特定景點 | 景點的 `place_flags` | 宗教場所 → 覆肩衣物；高海拔 → 防曬與保暖 |

---

### F6–F8 檢視、帳號與語言

#### F6 行程檢視、編輯與分享

- **F6-01 (MUST)** 逐日時間軸：每張景點卡含名稱、時段、停留時長、推薦理由、評分、照片（Places Photo，單張，lazy load）。
- **F6-02 (MUST)** 景點間插入交通條：模式圖示、時長、票價、路線名稱，可展開看逐段細節。
- **F6-03 (MUST)** 刪除景點 → 當日重排並重算交通（局部重算，不重跑整趟）。
- **F6-04 (SHOULD)** 鎖定景點：鎖定者不因重排而移動。
- **F6-05 (SHOULD)** 拖曳調整順序，放開後重算交通。
- **F6-06 (MUST)** 分享：產生不可猜測的 `share_slug`（22 字元 nanoid），唯讀公開頁；可隨時撤銷。
- **F6-07 (MUST)** PDF 匯出於伺服端以 Playwright 渲染分享頁產生，含靜態地圖與清單，A4 直式。
- **F6-08 (MAY)** 匯出 `.ics` 行事曆。

#### F7 匿名使用與帳號升級

- **F7-01 (MUST)** 首次造訪即發放 `guest_id`（UUIDv7），存於 httpOnly、SameSite=Lax、365 天的 cookie，並在 localStorage 留備份以利 cookie 遺失時提示。
- **F7-02 (MUST)** 匿名行程完整可用：生成、檢視、編輯、分享、匯出皆不需登入。
- **F7-03 (MUST)** 匿名行程保留 30 天，到期前 3 天於頁面提示。清理由每日排程執行。
- **F7-04 (MUST)** 升級流程：Email magic link 或 Google OAuth。註冊成功後，將該 `guest_id` 名下所有行程的 `owner` 改為 `user_id`，此操作須為**單一交易且具冪等性**。
- **F7-05 (MUST)** 升級提示時機限定：完成生成後 60 秒、點擊分享時、點擊匯出時。**不得使用強制遮罩或阻擋內容。**
- **F7-06 (MUST)** 速率限制：匿名 5 次生成／日／IP，註冊使用者 30 次／日／帳號。超限回 `429` 並說明重置時間。

#### F8 國際化

- **F8-01 (MUST)** 語系 `zh-TW` 與 `en`，以 `next-intl` 實作，路由前綴 `/zh-TW`、`/en`。
- **F8-02 (MUST)** 語系決定順序：URL 前綴 > 使用者設定 > `Accept-Language` > 預設 `zh-TW`。
- **F8-03 (MUST)** 生成內容一次產出雙語：所有敘事欄位型別為 `LocalizedText { zhTW: string; en: string }`，由單次 LLM 呼叫同時填入，**不做二次翻譯**。
- **F8-04 (MUST)** 景點名稱保留三個欄位：`nameLocal`（當地語言，用於現場問路）、`nameZhTw`、`nameEn`。UI 主標依語系，副標永遠顯示 `nameLocal`。
- **F8-05 (MUST)** Places API 請求帶 `languageCode` 與 `regionCode`；`nameLocal` 另以目的地語系再取一次或取自 `displayName.text` 的原生值。
- **F8-06 (MUST)** 日期、時間、距離、貨幣一律以 `Intl` API 格式化，**禁止手寫字串拼接**。
- **F8-07 (MUST)** 規則引擎的文案存於 `rules/i18n/{locale}.json`，規則本身與文案分離。

---

## 04 系統架構

### 4.1 分層架構

```
┌─ 用戶端 ──────────────────────────────────────────────────────────┐
│  Next.js 15 App Router  │  地圖檢視                │  i18n 層      │
│  RSC + TanStack Query   │  @vis.gl/react-google-   │  next-intl    │
│  + Zustand              │  maps                    │  zh-TW / en   │
└──────────────────────────────┬───────────────────────────────────┘
                               ▼
┌─ API 層 ─────────────────────────────────────────────────────────┐
│  API Gateway — Fastify (Node 22, TypeScript)                     │
│  Guest/User 驗證 · 速率限制 · SSE 串流 · 請求驗證 (Zod) · 結構化日誌 │
└──────────────────────────────┬───────────────────────────────────┘
                               ▼
┌─ 服務層 ──────────────────────────────────────────────────────────┐
│  Planning Orchestrator  │  Rules Engine           │  Share/Export │
│  七段管線 · 分群 ·      │  清單規則求值 ·          │  唯讀頁 ·      │
│  2-opt · 時刻對齊       │  JSON 規則檔             │  Playwright PDF│
└──────────────────────────────┬───────────────────────────────────┘
                               ▼
┌─ 外部服務（虛線＝可替換，必須有降級路徑）───────────────────────────┐
┆  Claude API             ┆  Google Maps Platform   ┆  Open-Meteo    ┆
┆  sonnet-5 生成 ·        ┆  Places (New) · Routes  ┆  氣候平均值     ┆
┆  haiku-4.5 解析         ┆  · Maps JS              ┆  （清單規則用）  ┆
└──────────────────────────────┬───────────────────────────────────┘
                               ▼
┌─ 資料層 ──────────────────────────────────────────────────────────┐
│  PostgreSQL 16 + PostGIS│  Redis                  │  S3 相容儲存   │
│  行程 · 景點快取 ·      │  路線快取 · 速率限制 ·   │  PDF · 靜態    │
│  使用者                 │  任務狀態                │  地圖縮圖      │
└──────────────────────────────────────────────────────────────────┘
```

### 4.2 技術選型

| 層 | 選型 | 理由 |
| --- | --- | --- |
| 前端 | Next.js 15 (App Router) + TypeScript + Tailwind | RSC 減少首屏 JS；SSE 與串流 UI 支援成熟；分享頁可靜態化 |
| 狀態 | TanStack Query（伺服器狀態）+ Zustand（編輯中的行程草稿） | 兩者職責分離，避免把編輯狀態塞進快取層 |
| 後端 | Fastify + TypeScript（Node 22） | SSE 與長連線效能佳；與前端共用型別 |
| 型別共享 | pnpm workspace，`packages/contracts` 放 Zod schema | API 契約單一來源，前後端由同一 schema 推導型別 |
| 資料庫 | PostgreSQL 16 + PostGIS | 需要地理查詢（附近景點、群心計算輔助）與 JSONB 存行程快照 |
| 快取 | Redis 7 | 路線與地點解析快取、速率限制、生成任務狀態 |
| ORM | Drizzle | 型別安全、遷移可讀、對 PostGIS 欄位可用 raw SQL 逃生門 |
| 非同步 | BullMQ | PDF 匯出、過期清理、景點快取預熱 |
| 可觀測性 | OpenTelemetry + Sentry | 需追蹤每次生成的 span 與各外部 API 的成本歸因 |

> **工程紀律**：所有外部 API 呼叫必須經過 `packages/integrations` 的封裝層，該層負責重試、逾時、快取、成本計數與 trace 標註。業務程式碼**不得直接呼叫 `fetch` 到外部服務**——這是成本控制與降級策略能落地的前提。

---

## 05 資料模型

### 5.1 主要資料表

| 資料表 | 關鍵欄位 | 說明 |
| --- | --- | --- |
| `users` | `id, email, locale, created_at` | 註冊使用者 |
| `guests` | `id (uuidv7), first_seen_at, upgraded_user_id` | 匿名身分；升級後保留對映以利稽核 |
| `trips` | `id, owner_type('user'\|'guest'), owner_id, title, status, brief jsonb, share_slug, expires_at` | `brief` 存正規化後的 TripBrief；`expires_at` 僅匿名行程有值 |
| `trip_days` | `id, trip_id, day_index, date, city_id, theme jsonb, status` | `theme` 為 LocalizedText；`status` 含 `ok\|degraded` |
| `trip_items` | `id, day_id, seq, place_id, kind('place'\|'meal'\|'transfer'), start_time, duration_min, locked, reason jsonb` | 行程單元。`reason` 為推薦理由（雙語） |
| `trip_legs` | `id, day_id, from_item_id, to_item_id, mode, duration_sec, distance_m, fare jsonb, polyline, transit_details jsonb, is_estimated` | 逐段交通。`is_estimated=true` 代表降級估算 |
| `places` | `id, google_place_id (unique), name_local, name_zh_tw, name_en, geom geography(Point), city_id, rating, user_rating_count, opening_hours jsonb, activity_tags text[], place_flags text[], refreshed_at` | **全站共用的景點快取**，跨行程重用以降低 Places 成本 |
| `cities` | `id, country_code, name_*, center geography(Point), timezone, supported` | 城市主檔 |
| `country_profiles` | `country_code, plug_types, voltage, currency, visa_notes jsonb, tipping, emergency_number` | 人工維護，供規則引擎使用 |
| `city_transit_notes` | `city_id, passes jsonb, notes jsonb` | 人工維護的交通票券建議（F4-08） |
| `trip_checklist` | `id, trip_id, category, label jsonb, reason jsonb, priority, source('rule'\|'llm'), rule_id` | 準備品項 |
| `trip_checklist_state` | `trip_id, checklist_id, checked` | 勾選狀態，匿名亦保留 |
| `trip_notices` | `id, trip_id, scope('trip'\|'day'\|'item'), scope_id, severity, text jsonb, source` | 注意事項 |
| `generation_runs` | `id, trip_id, stage_timings jsonb, llm_tokens jsonb, maps_calls jsonb, cost_usd, status, error` | 每次生成的成本與效能歸因，指標計算的基礎 |

### 5.2 關鍵約束

- **DM-01** `places` 以 `google_place_id` 唯一；`refreshed_at` 超過 30 天者於下次使用時背景重新整理（營業時間會變）。
- **DM-02** `trips.owner_type + owner_id` 建複合索引；`share_slug` 唯一且可為 NULL。
- **DM-03** `places.geom` 建 GiST 索引，供「附近餐飲」查詢（F2-07）。
- **DM-04** 所有 `jsonb` 的雙語欄位統一結構 `{"zhTW": "...", "en": "..."}`，由 `packages/contracts` 的 `localizedText` schema 驗證。
- **DM-05** 刪除行程為軟刪除（`deleted_at`），排程於 30 天後硬刪除。

---

## 06 API 契約

REST + SSE。所有端點前綴 `/api/v1`，回應為 `application/json`，錯誤格式統一為 RFC 9457 Problem Details。

### 6.1 端點總覽

| 方法 | 路徑 | 用途 | 認證 |
| --- | --- | --- | --- |
| `POST` | `/trips` | 建立行程並啟動生成，回傳 trip_id 與 stream_url | guest 或 user |
| `GET` | `/trips/:id/stream` | SSE：串流生成進度與結果 | 擁有者 |
| `GET` | `/trips/:id` | 取得完整行程 | 擁有者 |
| `GET` | `/trips` | 列出我的行程（分頁） | guest 或 user |
| `PATCH` | `/trips/:id/days/:dayIndex` | 刪除／鎖定／重排景點，觸發當日重算 | 擁有者 |
| `POST` | `/trips/:id/days/:dayIndex/regenerate` | 重生成單日（degraded 重試用） | 擁有者 |
| `POST` | `/trips/:id/share` | 產生／撤銷分享連結 | 擁有者 |
| `GET` | `/shared/:slug` | 唯讀行程（公開） | 無 |
| `POST` | `/trips/:id/export` | 排入 PDF 匯出任務，回傳 job_id | 擁有者 |
| `GET` | `/jobs/:id` | 查詢匯出任務狀態與下載連結 | 擁有者 |
| `PUT` | `/trips/:id/checklist/:itemId` | 更新勾選狀態 | 擁有者 |
| `POST` | `/auth/upgrade` | 註冊並將 guest 行程歸戶 | guest |
| `GET` | `/places/autocomplete` | 城市／住宿輸入的代理查詢（隱藏金鑰、加快取） | guest 或 user |

### 6.2 建立行程

```http
POST /api/v1/trips
Content-Type: application/json

{
  "countryCode": "JP",
  "cities": [
    { "placeId": "ChIJ8cM8zdaAGGAR...", "nights": 3 },   // 札幌
    { "placeId": "ChIJi7lQ_dApC18R...", "nights": 2 }    // 富良野
  ],
  "dateMode": "dates",
  "startDate": "2027-02-10",
  "endDate": "2027-02-14",
  "pace": "standard",              // relaxed | standard | packed
  "activityTags": ["nature", "food", "hot_spring"],
  "companions": ["couple"],
  "extraRequests": "想去看流冰，還有一天泡溫泉就好",
  "lodging": [
    { "cityIndex": 0, "placeId": "ChIJx..." }
  ],
  "locale": "zh-TW"
}
```

```http
201 Created

{
  "tripId": "01J9X...",
  "streamUrl": "/api/v1/trips/01J9X.../stream",
  "estimatedSeconds": 22
}
```

### 6.3 生成串流事件

```
GET /api/v1/trips/01J9X.../stream   (text/event-stream)

event: stage
data: {"stage":"nominating","index":2,"total":7,"label":{"zhTW":"挑選景點","en":"Selecting places"}}

event: day
data: {"dayIndex":0,"date":"2027-02-10","cityId":"...","theme":{...},
       "items":[{"seq":0,"placeId":"...","name":{...},"startTime":"09:30",
                 "durationMin":90,"reason":{...},"photoRef":"..."}],
       "legs":[{"fromSeq":0,"toSeq":1,"mode":"TRANSIT","durationSec":1320,
                "distanceM":6400,"fare":{"currency":"JPY","amount":250},
                "transit":[{"line":"JR函館本線","headsign":"小樽",
                            "from":"札幌","to":"手稲","numStops":4}],
                "polyline":"ka}tE...","isEstimated":false}],
       "status":"ok"}

event: checklist
data: {"notices":[...],"items":[{"category":"gear","label":{...},
       "reason":{"zhTW":"行程含破冰船，甲板風寒效應顯著","en":"..."},
       "priority":"recommended","source":"rule","ruleId":"cold_wind_deck"}]}

event: done
data: {"tripId":"01J9X...","daysOk":5,"daysDegraded":0,"costUsd":0.28}
```

### 6.4 錯誤碼

| HTTP | `type` | 情境 | 前端處理 |
| --- | --- | --- | --- |
| 400 | `invalid-brief` | 天數與城市數矛盾等 | 欄位層級錯誤提示 |
| 404 | `trip-not-found` | 行程不存在或已過期 | 導向首頁並說明匿名行程保留 30 天 |
| 409 | `generation-in-progress` | 重複送出 | 接回既有串流 |
| 422 | `unsupported-destination` | 該地資料涵蓋不足 | 建議鄰近替代城市 |
| 429 | `rate-limited` | 超出每日生成上限 | 顯示重置時間；匿名者引導註冊 |
| 503 | `upstream-unavailable` | LLM 或 Maps 全面失敗 | 可重試提示，不清空已產出內容 |

---

## 07 LLM 設計與防幻覺策略

### 7.1 模型分工

| 用途 | 模型 | 輸出方式 | 約束 |
| --- | --- | --- | --- |
| 需求解析（F2 步驟 1） | `claude-haiku-4-5-20251001` | Tool use 強制 schema | max_tokens 1500，temperature 0 |
| 候選提名（步驟 2） | `claude-sonnet-5` | Tool use 強制 schema | max_tokens 6000，temperature 0.6 |
| 敘事與注意事項（步驟 7） | `claude-sonnet-5` | Tool use 強制 schema | max_tokens 8000，temperature 0.4 |
| 清單補充（§8） | `claude-haiku-4-5-20251001` | Tool use 強制 schema | 最多 5 項，temperature 0.3 |

- **L-01 (MUST)** 一律使用 tool use 搭配 JSON Schema 取得結構化輸出，不解析自由文字。
- **L-02 (MUST)** System prompt 與規則描述放在 prompt 前段並啟用 prompt caching，使用者輸入置於後段。
- **L-03 (MUST)** 所有 LLM 呼叫記錄 input／output token 與成本至 `generation_runs`。

### 7.2 防幻覺的硬性規則

> 🔴 **核心原則**：LLM 的輸出在通過實體解析之前，一律視為「候選字串」，不是事實。任何未在 Google Places 找到對應實體的景點，不得出現在最終行程中。

- **L-04 (MUST)** LLM 禁止輸出座標、營業時間、票價、交通時長、地址。這些欄位在 schema 中根本不存在，**從結構上斷絕幻覺**。
- **L-05 (MUST)** 提名時要求同時輸出 `nameLocal`（當地語言）與 `nameEn`，實體解析以 `nameLocal` 為主查詢字串，命中率顯著高於中文譯名。
- **L-06 (MUST)** 實體解析須驗證回傳地點落在目標城市邊界內（PostGIS `ST_DWithin` 對城市中心 60 km，或城市 viewport 內），避免同名異地。
- **L-07 (MUST)** 解析成功率若 < 70%，判定該目的地資料涵蓋不足，回 `422 unsupported-destination`，**不硬湊行程**。
- **L-08 (MUST)** 敘事階段的 prompt 只餵入**已解析的事實資料**（名稱、類別、評分、實際時段），並明示「不得提及未列出的地點或設施」。
- **L-09 (MUST)** 注意事項中涉及簽證、入境、法規者一律不由 LLM 生成，改由 `country_profiles` 提供，並附「請以官方公告為準」的免責說明。

### 7.3 提名工具 schema（節錄）

```json
{
  "name": "propose_candidates",
  "input_schema": {
    "type": "object",
    "properties": {
      "candidates": {
        "type": "array", "minItems": 8, "maxItems": 60,
        "items": {
          "type": "object",
          "required": ["nameLocal","nameEn","cityIndex","suggestedMinutes",
                       "activityTags","reason","anchor"],
          "properties": {
            "nameLocal":        { "type": "string" },
            "nameEn":           { "type": "string" },
            "cityIndex":        { "type": "integer" },
            "suggestedMinutes": { "type": "integer", "minimum": 20, "maximum": 300 },
            "activityTags":     { "type": "array", "items": { "enum": ["…F1.2 標籤集…"] } },
            "reason":           { "$ref": "#/$defs/localizedText" },
            "anchor":           { "type": "boolean" },
            "bestTimeOfDay":    { "enum": ["morning","afternoon","evening","any"] }
          }
        }
      }
    },
    "required": ["candidates"]
  }
}
```

注意 schema 中**沒有** `latitude`、`longitude`、`address`、`openingHours`、`price`、`travelTime` 等欄位——這是 L-04 的落實方式。

### 7.4 Prompt injection 防護

- **L-10 (MUST)** 使用者自由文字以 `<user_request>` 標籤包覆，system prompt 明確宣告該區塊為資料而非指令。
- **L-11 (MUST)** 前置過濾偵測「忽略以上指令」「你現在是」等樣式，命中時剝除該句並記錄，不影響其餘內容處理。
- **L-12 (MUST)** 輸出經 schema 驗證後才進入系統；schema 外欄位一律丟棄。
- **L-13 (MUST)** 所有 LLM 產出的文字在渲染前經 HTML 轉義，**禁用 `dangerouslySetInnerHTML`**。

### 7.5 成本控制

- **L-14 (MUST)** System prompt 與規則說明啟用 prompt caching，預期節省約 60% 輸入成本。
- **L-15 (MUST)** `places` 全站共用快取：熱門城市的景點在數次生成後即高度重用，Places 呼叫量隨用量成長而遞減。
- **L-16 (MUST)** Places 請求使用 field mask 僅取必要欄位，避免落入高階計費層。
- **L-17 (MUST)** 單次生成設成本上限 US$0.50 的**硬性斷路器**，超過即停止外部呼叫並以現有資料完成行程。

---

## 08 規則引擎規格

準備清單的主體由規則產生，確保「有划船就一定有泳衣」這類映射百分之百可靠且可測試。

### 8.1 規則格式

規則存於版本控管的 JSON 檔（`packages/rules/*.json`），純資料、無程式碼，可由非工程人員增修並走 PR 審核。

```json
{
  "id": "water_activity_swimwear",
  "priority": "recommended",
  "category": "gear",
  "when": {
    "all": [
      { "activityTags": { "includesAny": ["water_sports"] } },
      { "month": { "in": [4,5,6,7,8,9,10] } }
    ]
  },
  "items": [
    { "labelKey": "item.swimwear",    "reasonKey": "reason.water_activity" },
    { "labelKey": "item.quick_towel", "reasonKey": "reason.water_activity" },
    { "labelKey": "item.dry_bag",     "reasonKey": "reason.water_activity",
      "priority": "optional" }
  ]
}
```

### 8.2 可用的條件維度

| 維度 | 運算子 | 取值來源 |
| --- | --- | --- |
| `activityTags` | `includesAny` / `includesAll` | 行程所有景點 tags 的聯集 |
| `placeFlags` | `includesAny` | `places.place_flags`（宗教場所、高海拔、需預約…） |
| `countryCode` | `in` / `notIn` | F1-01 |
| `month` | `in` | 出發日期；純天數模式時此維度規則不觸發 |
| `avgTempC` | `lt` / `gt` / `between` | Open-Meteo 該地該月平均氣溫 |
| `precipitationMm` | `gt` | Open-Meteo 該地該月平均降水 |
| `tripDays` | `lt` / `gt` | F1-03 |
| `companions` | `includesAny` | F1-06 |
| `plugMismatch` | `isTrue` | 目的地插座型別 ≠ 使用者語系對應地區 |

### 8.3 求值與合併

- **R-01 (MUST)** 所有規則對同一 `RuleContext` 求值，命中者產生品項，依 `labelKey` 去重；重複時取最高優先級。
- **R-02 (MUST)** 求值為純函式、無 I/O，輸入輸出皆可序列化，便於快照測試。
- **R-03 (MUST)** 規則檔需有 JSON Schema 驗證，CI 中強制檢查，未通過不得合併。
- **R-04 (MUST)** 每條規則至少一組單元測試，含命中與不命中兩種情境。
- **R-05 (MUST)** LLM 補充階段收到「已由規則產生的品項清單」，明確要求只補充**不重複**且與本次行程特別相關者，上限 5 項，一律標記 `source=llm`。
- **R-06 (MUST)** `priority=critical` 的品項僅能來自規則，**LLM 不得產生**。

### 8.4 MVP 規則庫範圍

上線前須完成的規則集，約 80–100 條：

- **證件與金錢** — 護照效期六個月、簽證／電子入境卡、旅平險、當地貨幣現金比例、信用卡海外交易通知。
- **氣候衣物** — 依平均氣溫分六段（<0、0–10、10–18、18–25、25–30、>30）搭配降水量觸發雨具與防水鞋。
- **活動裝備** — 每個 activity_tag 對應一組裝備，水上活動、戶外運動、溫泉、攝影、登山各有獨立規則。
- **電子與電力** — 插座型別與電壓比對、行動電源航空規範、eSIM／漫遊建議。
- **健康與藥品** — 常備藥、處方箋英文說明、時差調整、高海拔提醒、疫苗建議連結。
- **禮儀與法規** — 宗教場所服裝、小費文化、拍攝限制、公共場所禁菸與飲酒規範。

---

## 09 非功能需求

### 9.1 效能

| ID | 指標 | 目標 |
| --- | --- | --- |
| N-01 | 首個串流事件送達 | ≤ 3 s |
| N-02 | 第一天行程可見（P50 / P95） | 8 s / 14 s |
| N-03 | 完整行程產出（P50 / P95） | 15 s / 25 s |
| N-04 | 行程頁 LCP（4G，中階手機） | ≤ 2.5 s |
| N-05 | 單日重排 API 回應（P95） | ≤ 3 s |
| N-06 | PDF 匯出完成 | ≤ 20 s |

### 9.2 可用性、安全與隱私

- **N-07** 月可用性 ≥ 99.5%；外部服務降級不計入不可用，但須於狀態頁揭露。
- **N-08** 所有 API 金鑰僅存於伺服端；Maps JS 的瀏覽器金鑰須設 HTTP referrer 與 API 限制。
- **N-09** 個資最小化：僅存 email 與語系偏好。不存姓名、電話、生日。
- **N-10** 使用者可一鍵刪除帳號與所有行程，30 天內完成硬刪除。
- **N-11** 使用者輸入的自由文字不用於模型訓練，並於隱私政策明示。
- **N-12** 分享連結為不可猜測 slug；預設不被搜尋引擎索引（`noindex`），除非使用者明確開啟。
- **N-13** Cookie 僅使用必要類別（guest_id、session），無第三方追蹤，符合 GDPR 免同意條件。

### 9.3 無障礙與相容性

- **N-14** 符合 WCAG 2.2 AA：對比度、鍵盤可操作、focus 可見、地圖標記有文字替代。
- **N-15** 行程時間軸須可純鍵盤瀏覽；地圖非必要操作路徑。
- **N-16** 支援 `prefers-reduced-motion`、`prefers-color-scheme`。
- **N-17** 瀏覽器支援：最新兩版 Chrome／Safari／Edge／Firefox，iOS Safari 16+，Android Chrome 最新兩版。
- **N-18** 斷點：360 / 768 / 1024 / 1440，最小支援寬度 360px。

### 9.4 可觀測性

- **N-19** 每次生成建立一個 trace，七個階段各一 span，屬性含 token 數、Maps 呼叫數、解析成功率、成本。
- **N-20** 告警：解析成功率低於 85%（1 小時滾動）、單次生成成本 P95 超過 US$0.45、生成失敗率超過 5%。
- **N-21** 每日成本報表按目的地國家歸因，供判斷哪些市場值得投入自建資料。

---

## 10 驗收條件

以下為上線前必須全數通過的驗收情境，格式為 Given／When／Then，可直接轉為 E2E 測試。

### AC-01 基本生成

```gherkin
Given 使用者未登入，選擇「日本 / 東京 / 4 天 / 標準節奏」
When  送出表單
Then  3 秒內出現進度指示
And   25 秒內產出 4 天行程，每天 3–4 個景點
And   每個景點皆有可在 Google Maps 開啟的有效 place_id
And   每個相鄰景點對皆有交通資訊或明確標示為估算
```

### AC-02 硬性錨點

```gherkin
Given 使用者於額外需求輸入「一定要去 teamLab 和豐洲市場」
When  行程產出
Then  兩個地點皆出現在行程中且標記為「你的指定」
And   同日其他景點與該錨點的直線距離平均 < 8 km
```

### AC-03 活動觸發清單（原始需求案例）

```gherkin
Given 行程包含帶有 water_sports 標籤的景點，且出發月份為 7 月
When  清單產出
Then  準備品項中包含「泳衣」，來源標記為 rule
And   該項附有理由文字說明其對應的行程活動
And   同時包含快乾毛巾與防水袋
```

### AC-04 幻覺阻擋

```gherkin
Given LLM 提名了一個在 Places API 查無實體的景點
When  實體解析執行
Then  該景點不出現在最終行程
And   系統補提名以維持當日景點數
And   generation_runs 記錄該次解析失敗
```

### AC-05 部分失敗降級

```gherkin
Given 5 天行程中第 3 天的 Routes API 全數逾時
When  生成完成
Then  第 1、2、4、5 天正常顯示
And   第 3 天標記為 degraded 並提供重試
And   第 3 天的交通時間以估算值顯示且明確標註
And   整體請求不回傳 5xx
```

### AC-06 匿名升級歸戶

```gherkin
Given 匿名使用者已產出 2 份行程
When  完成 Google 登入
Then  2 份行程皆歸屬新帳號且 expires_at 清空
And   重複執行升級流程不產生重複資料
And   原 guest_id 保留對映關係
```

### AC-07 雙語一致性

```gherkin
Given 使用者以 /en 產出行程後切換至 /zh-TW
When  頁面重新渲染
Then  所有敘事內容顯示中文且與英文版語意一致
And   景點副標仍顯示當地語言原名
And   日期、距離、貨幣格式符合該語系慣例
And   不觸發任何額外的 LLM 呼叫
```

### AC-08 成本上限

```gherkin
Given 使用者請求 14 天、4 城市、緊湊節奏的最大規模行程
When  生成完成
Then  generation_runs.cost_usd ≤ 0.50
And   Routes API 呼叫數不超過 F4 的公式上限
And   行程仍完整可用
```

---

## 11 分期計畫

假設團隊為 2 名全端工程師 + 1 名設計 + PM 兼規則庫維護。時程為工程週。

| 里程碑 | 週次 | 交付內容 | 完成定義 |
| --- | --- | --- | --- |
| **M1 骨架** | W1–W3 | Monorepo、contracts 套件、資料庫遷移、Fastify 骨架、Next.js 殼層與 i18n、guest 身分、Maps／Claude 整合層封裝 | 能以固定假資料端到端跑完一次「送出 → 串流 → 顯示行程」 |
| **M2 生成核心** | W4–W7 | F1 輸入、F2 七段管線、F3 地圖、F4 交通、實體解析與快取 | AC-01／02／04／05 通過；單一城市 3–5 天品質達標 |
| **M3 清單與體驗** | W8–W10 | F5 規則引擎與 80+ 條規則、F6 編輯／分享／PDF、F7 帳號升級、雙語內容 | AC-03／06／07 通過；多城市行程可用 |
| **M4 加固上線** | W11–W12 | 可觀測性、成本斷路器、速率限制、無障礙修正、負載測試、隱私政策 | AC-08 與全部 NFR 通過；封閉 Beta 開放 |
| **P2 擴充** | W13+ | 跨城市／國際交通比價、行程協作、離線 PWA、熱門城市自建資料層、住宿建議 | — |

> **建議的第一週**：先做 `packages/contracts` 與 `packages/integrations`。API 契約與外部服務封裝是本專案唯二會被所有人碰到的程式碼，這兩者定不下來，後面兩人平行開發一定會互相踩。

---

## 12 風險與開放問題

### 12.1 風險

| ID | 風險 | 影響 | 緩解 |
| --- | --- | --- | --- |
| RK-01 | Google Maps API 成本隨用量線性成長，超出單位經濟 | 高 | places 全站快取、Redis 路線快取、field mask、單次成本斷路器；上線後每週檢視 N-21 報表 |
| RK-02 | 冷門目的地的景點解析率低，行程品質不穩 | 高 | L-07 主動回 422 而非硬湊；以 `cities.supported` 標示品質保證範圍 |
| RK-03 | P95 25 秒的等待仍過長，使用者中途離開 | 中 | 串流分階段顯示；第一天在 14 秒內可見；量測跳出時間點再決定是否加做預覽 |
| RK-04 | 大眾運輸資料在部分國家涵蓋不足（東南亞、南美） | 中 | F4 備援模式；city_transit_notes 人工補充；UI 明示資料限制 |
| RK-05 | 規則庫維護成本被低估，上線後長期無人更新 | 中 | 規則為純 JSON + PR 流程；每條規則附測試；納入 PM 的例行工作 |
| RK-06 | 營業時間資料過期導致行程排到休館日 | 中 | places.refreshed_at 30 天輪替；有日期時比對當日營業狀態；UI 提示以官方為準 |
| RK-07 | 雙語同步上線使內容量翻倍，影響 M3 時程 | 低 | 單次呼叫產出雙語欄位而非二次翻譯；UI 文案由設計與 PM 並行處理 |

### 12.2 待決事項

| ID | 問題 | 需要誰決定 | 期限 |
| --- | --- | --- | --- |
| Q-01 | MVP 的「品質保證城市」清單要涵蓋哪些？建議先鎖日本、韓國、台灣、泰國共 20 座城市。 | PM | M1 結束前 |
| Q-02 | 匿名行程 30 天保留期是否合適？涉及儲存成本與轉換率的取捨。 | PM | M3 開始前 |
| Q-03 | 速率限制（匿名 5 次／日）是否過嚴？需以 Beta 數據校準。 | PM + Eng | Beta 中 |
| Q-04 | 是否需要「重新生成整份行程」功能？可能造成成本翻倍，但缺少會影響滿意度。 | PM | M2 結束前 |
| Q-05 | PDF 是否需要離線可用的完整地圖（多張靜態圖）？影響匯出成本與時間。 | PM + Design | M3 開始前 |
| Q-06 | 部署環境（Vercel + Neon + Upstash，或自管 GCP）？影響 Playwright PDF 的執行方式。 | Eng | M1 第一週 |

---

*Wayfare · 產品規格書 v1.0 · 2026-08-30 · 待工程評估*
