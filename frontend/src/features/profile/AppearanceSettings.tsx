"use client";

import {
  useInterfacePreference,
  useRailActions,
  useMenuPreference,
  useShapePreference,
} from "@/lib/use-preference";
import { useTheme } from "@/providers/ThemeProvider";

export function AppearanceSettings() {
  const [railActions, setRailActions] = useRailActions();
  const [sidebar, setSidebar] = useInterfacePreference("sidebar");
  const [shape, setShape] = useShapePreference();
  const [compact, setCompact] = useInterfacePreference("compact");
  const [dialogBlur, setDialogBlur] = useInterfacePreference("dialog-blur");
  const [warmPanels, setWarmPanels] = useInterfacePreference("warm-panels");
  const { mode, setMode } = useMenuPreference();
  const [classic, setClassic] = useInterfacePreference("classic-type");
  const { theme, setTheme } = useTheme();

  return (
    <section
      id="appearance"
      className="panel profile-theme-settings"
      aria-labelledby="profile-theme-heading"
    >
      <div>
        <h2 id="profile-theme-heading">Оформление</h2>
      </div>
      <label className="profile-theme-control" htmlFor="profile-theme">
        <span>Тема приложения</span>
        <select
          id="profile-theme"
          value={theme}
          onChange={(event) => setTheme(event.target.value as "light" | "dark" | "system")}
        >
          <option value="light">Светлая</option>
          <option value="dark">Тёмная</option>
          <option value="system">Как на устройстве</option>
        </select>
      </label>
      <label className="profile-theme-control">
        <span>Навигация на компьютере</span>
        <select
          value={sidebar ? "side" : "top"}
          onChange={(e) => setSidebar(e.target.value === "side")}
        >
          <option value="top">Верхняя панель</option>
          <option value="side">Боковая панель</option>
        </select>
      </label>
      <label className="profile-theme-control">
        <span>Оттенок плашек в светлой теме</span>
        <select
          value={warmPanels ? "warm" : "graphite"}
          onChange={(e) => setWarmPanels(e.target.value === "warm")}
        >
          <option value="graphite">Графитовый</option>
          <option value="warm">Тёплый серый</option>
        </select>
      </label>
      <details className="appearance-extra">
        <summary>Дополнительно</summary>
        <div>
          <label className="profile-theme-control">
            <span>Шрифт интерфейса</span>
            <select
              value={classic ? "classic" : "sans"}
              onChange={(e) => setClassic(e.target.value === "classic")}
            >
              <option value="sans">Без засечек</option>
              <option value="classic">Классический с засечками</option>
            </select>
          </label>
          {sidebar && (
            <label className="profile-theme-control">
              <span>Действия боковой панели</span>
              <select value={railActions} onChange={(e) => setRailActions(e.target.value)}>
                <option value="list">Список с подписями</option>
                <option value="rows">В две строки</option>
                <option value="icons">Ряд иконок</option>
              </select>
            </label>
          )}
          <label className="profile-theme-control">
            <span>Плотность интерфейса</span>
            <select
              value={compact ? "compact" : "normal"}
              onChange={(e) => setCompact(e.target.value === "compact")}
            >
              <option value="normal">Обычная</option>
              <option value="compact">Компактная</option>
            </select>
          </label>
          <label className="profile-theme-control">
            <span>Форма элементов</span>
            <select value={shape} onChange={(e) => setShape(e.target.value)}>
              <option value="sharp">Острая</option>
              <option value="rounded">Скруглённая</option>
              <option value="pill">Суперскруглённая</option>
            </select>
          </label>
          <label className="profile-theme-control">
            <span>Фон за диалогами</span>
            <select
              value={dialogBlur ? "blur" : "dim"}
              onChange={(e) => setDialogBlur(e.target.value === "blur")}
            >
              <option value="dim">Затемнение</option>
              <option value="blur">Затемнение с размытием</option>
            </select>
          </label>
          <label className="profile-theme-control">
            <span>Кнопка меню</span>
            <select value={mode} onChange={(event) => setMode(event.target.value)}>
              <option value="auto">Только на узких экранах</option>
              <option value="hidden">Скрыта</option>
              <option value="shown">Показана</option>
            </select>
          </label>
        </div>
      </details>
    </section>
  );
}
