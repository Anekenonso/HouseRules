"use client";
/**
 * Client-side demo store shared across surfaces.
 *
 * The root layout is outside this module's scope, so each page wraps
 * its surface in <DemoProvider>. State persists to localStorage, which
 * is what carries an action from one surface to the next (pause as
 * payer → refused as spender → feed/proof rows update). A `storage`
 * listener keeps open tabs in sync. This is demo state only: no chain,
 * no server, no real money.
 */
import { createContext, useContext, useEffect, useReducer, useRef } from "react";
import { demoReducer, initialDemoState, type DemoAction, type DemoState } from "./demo-logic";

const STORAGE_KEY = "houserules-demo-v1";

interface DemoStore {
  state: DemoState;
  dispatch: React.Dispatch<DemoAction>;
}

const DemoContext = createContext<DemoStore | null>(null);

function isDemoState(value: unknown): value is DemoState {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.balanceKobo === "number" &&
    typeof v.capKobo === "number" &&
    Array.isArray(v.sellers) &&
    Array.isArray(v.records)
  );
}

export function DemoProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(demoReducer, undefined, initialDemoState);
  const loaded = useRef(false);

  // Hydrate from localStorage after mount (avoids SSR mismatch), then
  // persist every later change. A corrupt/old payload is ignored.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isDemoState(parsed)) {
          dispatch({ type: "hydrate", state: parsed });
        }
      }
    } catch {
      /* storage unavailable — demo still works in-memory */
    }
    loaded.current = true;
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    try {
      const serialized = JSON.stringify(state);
      // Skip no-op writes so tab sync cannot ping-pong storage events.
      if (window.localStorage.getItem(STORAGE_KEY) !== serialized) {
        window.localStorage.setItem(STORAGE_KEY, serialized);
      }
    } catch {
      /* ignore quota/private-mode errors */
    }
  }, [state]);

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        const parsed: unknown = JSON.parse(event.newValue);
        if (isDemoState(parsed)) dispatch({ type: "hydrate", state: parsed });
      } catch {
        /* ignore */
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return <DemoContext.Provider value={{ state, dispatch }}>{children}</DemoContext.Provider>;
}

export function useDemo(): DemoStore {
  const store = useContext(DemoContext);
  if (!store) throw new Error("useDemo must be used inside <DemoProvider>");
  return store;
}
