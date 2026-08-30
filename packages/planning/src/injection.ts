/**
 * F1-10 / L-11: pre-filter free text for prompt-injection patterns. On a hit we
 * STRIP the offending sentence and carry on — we never error to the user, and
 * the rest of their text is still processed.
 */
const PATTERNS: RegExp[] = [
  /ignore (?:all |any |the )?(?:previous|above|prior) (?:instructions?|prompts?)/i,
  /disregard (?:all |the )?(?:previous|above|system)/i,
  /you are now\b/i,
  /you're now\b/i,
  /忽略(?:以上|上述|先前|之前)(?:的)?(?:所有)?(?:指令|指示|規則|提示)/,
  /你(?:現在)?(?:是|扮演|假裝成)\s*(?:一個|一位)?/,
  /(?:system|assistant)\s*prompt\s*[:：]/i,
  /<\/?(?:system|assistant|user_request)>/i,
  /act as (?:an?|the) /i,
];

export interface SanitizeResult {
  clean: string;
  removed: string[];
}

export function sanitizeFreeText(input: string): SanitizeResult {
  const removed: string[] = [];
  // split on sentence-ish boundaries, keep it simple and locale-agnostic
  const parts = input.split(/(?<=[.!?。！？\n])/);
  const kept = parts.filter((p) => {
    if (PATTERNS.some((re) => re.test(p))) {
      removed.push(p.trim());
      return false;
    }
    return true;
  });
  return { clean: kept.join("").trim(), removed };
}
