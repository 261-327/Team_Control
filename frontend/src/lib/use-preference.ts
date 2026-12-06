"use client";
import { useSyncExternalStore } from "react";

const eventName = "sipi-preference";
let memoryPreference: string | null = null;
const subscribe = (callback: () => void) => {
  window.addEventListener(eventName, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(eventName, callback);
    window.removeEventListener("storage", callback);
  };
};
export function useBoardPreference() {
  const value = useSyncExternalStore(
    subscribe,
    () => {
      if (memoryPreference) return memoryPreference;
      try {
        const stored = localStorage.getItem("sipi-board-view");
        return stored === "board" || stored === "list"
          ? stored
          : window.matchMedia("(max-width: 700px)").matches
            ? "list"
            : "board";
      } catch {
        return "list";
      }
    },
    () => "board",
  );
  return [
    value,
    (next: string) => {
      try {
        localStorage.setItem("sipi-board-view", next);
        memoryPreference = null;
      } catch {
        memoryPreference = next;
      }
      window.dispatchEvent(new Event(eventName));
    },
  ] as const;
}

const interfaceFallback = new Map<string, string>();

export function useStoredInterfaceValue(key: string, initial: string) {
  const storageKey = "sipi-interface-" + key;
  const value = useSyncExternalStore(
    subscribe,
    () => {
      if (interfaceFallback.has(key)) return interfaceFallback.get(key)!;
      try {
        return localStorage.getItem(storageKey) ?? initial;
      } catch {
        return initial;
      }
    },
    () => initial,
  );
  return [
    value,
    (next: string) => {
      try {
        localStorage.setItem(storageKey, next);
        interfaceFallback.delete(key);
      } catch {
        interfaceFallback.set(key, next);
      }
      window.dispatchEvent(new Event(eventName));
    },
  ] as const;
}

export function useInterfacePreference(
  key:
    | "sidebar"
    | "compact"
    | "rounded"
    | "rail-collapsed"
    | "dialog-blur"
    | "warm-panels"
    | "show-menu",
) {
  const [value, setValue] = useStoredInterfaceValue(key, "false");
  return [value === "true", (next: boolean) => setValue(String(next))] as const;
}

export function useRailActions() {
  const [value, setValue] = useStoredInterfaceValue("rail-actions", "list");
  return [value === "rows" || value === "icons" ? value : "list", setValue] as const;
}

export function useTaskSelection(userId: string, kind: "focus-task" | "hidden-task") {
  const [raw, save] = useStoredInterfaceValue(kind + "-" + userId, "");
  // Earlier versions stored a single task ID directly, including numeric strings.
  let ids: string[] = raw ? [raw] : [];
  if (raw.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === "string");
    } catch {
      /* Keep the original ID. */
    }
  }
  const toggle = (id: string) =>
    save(JSON.stringify(ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]));
  return [ids, toggle] as const;
}
