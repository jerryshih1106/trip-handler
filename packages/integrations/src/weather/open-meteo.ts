import { POLICY, guardedCall } from "../base/call.js";
import type { IntegrationContext } from "../base/context.js";
import { hash01 } from "../maps/mock.js";

/**
 * F5.2 / §8.2: climatological monthly averages for the rules engine
 * (`avgTempC`, `precipitationMm`). Open-Meteo climate API, no key, free.
 */
export interface ClimateNormal {
  avgTempC: number;
  precipitationMm: number;
}

const CLIMATE_URL = "https://climate-api.open-meteo.com/v1/climate";

export class WeatherClient {
  constructor(private ctx: IntegrationContext) {}

  async monthlyNormal(
    lat: number,
    lng: number,
    month: number,
  ): Promise<ClimateNormal> {
    const cacheKey = `climate:v1:${lat.toFixed(2)}:${lng.toFixed(2)}:${month}`;
    const cached = await this.ctx.cache.get<ClimateNormal>(cacheKey);
    if (cached) return cached;

    let out: ClimateNormal;
    if (this.ctx.mode === "mock") {
      // crude but deterministic seasonal curve by latitude + month
      const seasonal = Math.cos(((month - (lat >= 0 ? 7 : 1)) / 12) * 2 * Math.PI);
      const baseTemp = 27 - Math.abs(lat) * 0.45;
      out = {
        avgTempC: Math.round((baseTemp + seasonal * 12) * 10) / 10,
        precipitationMm: Math.round(40 + hash01(cacheKey) * 180),
      };
    } else {
      const year = new Date().getFullYear();
      const json = await guardedCall(
        "openMeteo.climate",
        POLICY.fast,
        async (signal) => {
          const url = `${CLIMATE_URL}?latitude=${lat}&longitude=${lng}&start_date=${year - 20}-01-01&end_date=${year - 1}-12-31&models=EC_Earth3P_HR&monthly=temperature_2m_mean,precipitation_sum`;
          const res = await fetch(url, { signal });
          if (!res.ok) throw new Error(`open-meteo ${res.status}`);
          return (await res.json()) as OpenMeteoResponse;
        },
        this.ctx.trace,
      );
      out = summarizeMonth(json, month);
    }

    this.ctx.ledger.add({ source: "open_meteo", op: "climate", usd: 0 });
    await this.ctx.cache.set(cacheKey, out, 60 * 60 * 24 * 30);
    return out;
  }
}

interface OpenMeteoResponse {
  monthly?: {
    time?: string[];
    temperature_2m_mean?: number[];
    precipitation_sum?: number[];
  };
}

function summarizeMonth(j: OpenMeteoResponse, month: number): ClimateNormal {
  const times = j.monthly?.time ?? [];
  const temps = j.monthly?.temperature_2m_mean ?? [];
  const precs = j.monthly?.precipitation_sum ?? [];
  const idx: number[] = [];
  times.forEach((t, i) => {
    if (new Date(t).getMonth() + 1 === month) idx.push(i);
  });
  const mean = (xs: number[]) =>
    xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  return {
    avgTempC: Math.round(mean(idx.map((i) => temps[i] ?? 0)) * 10) / 10,
    precipitationMm: Math.round(mean(idx.map((i) => precs[i] ?? 0))),
  };
}
