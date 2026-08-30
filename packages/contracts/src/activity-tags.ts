import { z } from "zod";

/**
 * F1.2 快選標籤集 — the single enum shared by front-end, back-end and the rules
 * files. Per the spec's 工程約束: NOBODY hard-codes these strings anywhere else.
 *
 * Order here is the canonical display order for the quick-pick chips.
 */
export const ACTIVITY_TAGS = [
  "food", // 美食
  "nature", // 自然風景
  "history", // 歷史古蹟
  "museum", // 美術館・博物館
  "shopping", // 購物
  "family", // 親子
  "outdoor_sports", // 戶外運動
  "water_sports", // 水上活動
  "hot_spring", // 溫泉
  "nightlife", // 夜生活
  "photography", // 攝影景點
  "hidden_gem", // 小眾私房
] as const;

export const activityTag = z.enum(ACTIVITY_TAGS);
export type ActivityTag = z.infer<typeof activityTag>;

/** F1-06 同行組成. Also a rules-engine condition dimension (§8.2). */
export const COMPANIONS = [
  "solo",
  "couple",
  "family", // 親子 — triggers infant/child rules
  "elderly",
  "friends",
] as const;
export const companion = z.enum(COMPANIONS);
export type Companion = z.infer<typeof companion>;

/**
 * places.place_flags (§5.1 / §8.2) — attributes attached to a resolved place
 * that rules and the UI key off. Open set, but these are the MVP flags.
 */
export const PLACE_FLAGS = [
  "religious_site", // 宗教場所 → 覆肩衣物
  "high_altitude", // 高海拔 → 防曬與保暖
  "reservation_required", // 需預約
  "tripod_forbidden", // 禁止腳架
  "cash_only",
  "outdoor_exposed", // 甲板 / 開放空間，風寒效應
] as const;
export const placeFlag = z.enum(PLACE_FLAGS);
export type PlaceFlag = z.infer<typeof placeFlag>;
