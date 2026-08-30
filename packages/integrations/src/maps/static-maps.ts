import type { IntegrationContext } from "../base/context.js";
import { PRICING } from "../base/cost.js";
import type { StaticMapInput } from "./types.js";

const BASE = "https://maps.googleapis.com/maps/api/staticmap";

/**
 * F3-09 / cost note: share pages, PDFs and OG images use Static Maps, never an
 * interactive map. Returns a signed-ready URL (signing left to the caller/CDN).
 */
export class StaticMapsClient {
  constructor(private ctx: IntegrationContext) {}

  buildUrl(input: StaticMapInput): string {
    const key = this.ctx.keys.googleMapsServerKey ?? "MOCK_KEY";
    const p = new URLSearchParams();
    p.set("size", `${input.size.width}x${input.size.height}`);
    p.set("scale", String(input.scale));
    for (const m of input.markers) {
      p.append(
        "markers",
        `color:0x${m.color.replace("#", "")}|label:${m.label}|${m.lat},${m.lng}`,
      );
    }
    if (input.path?.length) {
      p.append(
        "path",
        `weight:3|${input.path.map((pt) => `${pt.lat},${pt.lng}`).join("|")}`,
      );
    }
    p.set("key", key);
    // billed on render, not on URL build; caller records when it actually fetches
    return `${BASE}?${p.toString()}`;
  }

  recordRender(): void {
    this.ctx.ledger.add({
      source: "static_maps",
      op: "render",
      usd: PRICING.staticMaps.render,
    });
  }
}
