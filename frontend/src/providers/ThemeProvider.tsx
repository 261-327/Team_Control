"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import { useInterfacePreference, useShapePreference } from "@/lib/use-preference";

export type ThemePreference = "light" | "dark" | "system";

type ThemeContextValue = {
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
  resolvedTheme: "light" | "dark";
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: "system",
  setTheme: () => {},
  resolvedTheme: "light",
});

const STORAGE_KEY = "sipi-theme";
const THEME_EVENT = "sipi-theme-change";
const mediaQuery = "(prefers-color-scheme: dark)";

function isThemePreference(value: string | null): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

function getStoredTheme(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isThemePreference(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

function subscribeToTheme(callback: () => void) {
  window.addEventListener(THEME_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(THEME_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function getResolvedTheme(theme: ThemePreference): "light" | "dark" {
  if (theme !== "system") return theme;
  return window.matchMedia(mediaQuery).matches ? "dark" : "light";
}

function applyTheme(resolved: "light" | "dark") {
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [classic] = useInterfacePreference("classic-type");
  const [shape] = useShapePreference();
  const [dialogBlur] = useInterfacePreference("dialog-blur");
  const [warmPanels] = useInterfacePreference("warm-panels");
  useEffect(() => {
    const { dataset } = document.documentElement;
    dataset.typography = classic ? "classic" : "sans";
    dataset.shape = shape;
    dataset.dialogBackdrop = dialogBlur ? "blur" : "dim";
    dataset.panelTone = warmPanels ? "warm" : "graphite";
  }, [classic, shape, dialogBlur, warmPanels]);

  const theme = useSyncExternalStore<ThemePreference>(
    subscribeToTheme,
    getStoredTheme,
    () => "system",
  );
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light");

  const setTheme = useCallback((nextTheme: ThemePreference) => {
    try {
      localStorage.setItem(STORAGE_KEY, nextTheme);
    } catch {
      // The theme still applies for this session when storage is unavailable.
    }
    const resolved = getResolvedTheme(nextTheme);
    setResolvedTheme(resolved);
    applyTheme(resolved);
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  useEffect(() => {
    const media = window.matchMedia(mediaQuery);
    const syncSystemTheme = () => {
      if (theme === "system") {
        const resolved = media.matches ? "dark" : "light";
        setResolvedTheme(resolved);
        applyTheme(resolved);
      }
    };
    media.addEventListener("change", syncSystemTheme);

    const syncStorage = () => {
      const storedTheme = getStoredTheme();
      const resolved = getResolvedTheme(storedTheme);
      setResolvedTheme(resolved);
      applyTheme(resolved);
    };
    syncStorage();
    window.addEventListener("storage", syncStorage);
    return () => {
      media.removeEventListener("change", syncSystemTheme);
      window.removeEventListener("storage", syncStorage);
    };
  }, [theme]);

  const value = useMemo(
    () => ({ theme, setTheme, resolvedTheme }),
    [theme, setTheme, resolvedTheme],
  );
  return (
    <ThemeContext.Provider value={value}>
      <link
        rel="icon"
        type="image/png"
        href={resolvedTheme === "dark" ? "/icons/sipi-dark-192.png" : "/icons/sipi-tab-light.png"}
      />
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
