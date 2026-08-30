"use client";

import type {
  ChecklistEvent,
  DoneEvent,
  ErrorEvent as GenErrorEvent,
  StageEvent,
  TripDay,
} from "@wayfare/contracts";
import { useEffect, useRef, useState } from "react";
import { streamUrl } from "./api";

export interface StreamState {
  stage: StageEvent | null;
  days: TripDay[];
  checklist: ChecklistEvent | null;
  done: DoneEvent | null;
  error: GenErrorEvent | null;
}

/** F2-08: consume the generation SSE and expose incremental state. */
export function useGenerationStream(tripId: string): StreamState {
  const [state, setState] = useState<StreamState>({
    stage: null,
    days: [],
    checklist: null,
    done: null,
    error: null,
  });
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    const es = new EventSource(streamUrl(tripId), { withCredentials: true });
    esRef.current = es;

    es.addEventListener("stage", (e) =>
      setState((s) => ({ ...s, stage: JSON.parse((e as MessageEvent).data) })),
    );
    es.addEventListener("day", (e) => {
      const day: TripDay = JSON.parse((e as MessageEvent).data);
      setState((s) => ({
        ...s,
        days: [...s.days.filter((d) => d.dayIndex !== day.dayIndex), day].sort(
          (a, b) => a.dayIndex - b.dayIndex,
        ),
      }));
    });
    es.addEventListener("checklist", (e) =>
      setState((s) => ({ ...s, checklist: JSON.parse((e as MessageEvent).data) })),
    );
    es.addEventListener("done", (e) => {
      setState((s) => ({ ...s, done: JSON.parse((e as MessageEvent).data) }));
      es.close();
    });
    es.addEventListener("error", (e) => {
      const data = (e as MessageEvent).data;
      if (data) setState((s) => ({ ...s, error: JSON.parse(data) }));
    });

    return () => es.close();
  }, [tripId]);

  return state;
}
