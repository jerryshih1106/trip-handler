import { z } from "zod";
import { localizedText } from "./common.js";
import { checklistItem, tripDay, tripNotice } from "./domain.js";

/**
 * §6.3 / F2-08 SSE event types. First `stage` event MUST arrive within 3s
 * (N-01). Emitted by the Planning Orchestrator over GET /trips/:id/stream.
 */
export const PIPELINE_STAGES = [
  "parsing", // 1 需求解析
  "nominating", // 2 候選提名
  "resolving", // 3 實體解析
  "clustering", // 4 分群與排序
  "transit", // 5 交通計算
  "fitting", // 6 時刻表對齊
  "narrating", // 7 敘事與清單
] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const STAGE_LABEL: Record<PipelineStage, { zhTW: string; en: string }> = {
  parsing: { zhTW: "理解需求", en: "Understanding your trip" },
  nominating: { zhTW: "挑選景點", en: "Selecting places" },
  resolving: { zhTW: "確認地點", en: "Verifying places" },
  clustering: { zhTW: "排定動線", en: "Routing each day" },
  transit: { zhTW: "計算交通", en: "Computing transit" },
  fitting: { zhTW: "對齊時刻表", en: "Fitting the schedule" },
  narrating: { zhTW: "產生清單", en: "Writing notes & checklist" },
};

export const stageEvent = z.object({
  stage: z.enum(PIPELINE_STAGES),
  index: z.number().int().min(1),
  total: z.literal(7),
  label: localizedText,
});
export type StageEvent = z.infer<typeof stageEvent>;

export const dayEvent = tripDay;

export const checklistEvent = z.object({
  notices: z.array(tripNotice),
  items: z.array(checklistItem),
});
export type ChecklistEvent = z.infer<typeof checklistEvent>;

export const doneEvent = z.object({
  tripId: z.string(),
  daysOk: z.number().int().min(0),
  daysDegraded: z.number().int().min(0),
  costUsd: z.number().min(0),
});
export type DoneEvent = z.infer<typeof doneEvent>;

export const errorEvent = z.object({
  type: z.string(),
  message: localizedText,
  retryable: z.boolean(),
  dayIndex: z.number().int().nullable(),
});
export type ErrorEvent = z.infer<typeof errorEvent>;

export type StreamEvent =
  | { event: "stage"; data: StageEvent }
  | { event: "day"; data: z.infer<typeof dayEvent> }
  | { event: "checklist"; data: ChecklistEvent }
  | { event: "done"; data: DoneEvent }
  | { event: "error"; data: ErrorEvent };

export function serializeSse(e: StreamEvent): string {
  return `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`;
}
