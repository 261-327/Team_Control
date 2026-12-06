"use client";

import { useInterfacePreference, useRailActions } from "@/lib/use-preference";
import { useTheme } from "@/providers/ThemeProvider";

export function AppearanceSettings() {
  const [railActions, setRailActions] = useRailActions();
  const [sidebar, setSidebar] = useInterfacePreference("sidebar");
  const [rounded, setRounded] = useInterfacePreference("rounded");
  const [compact, setCompact] = useInterfacePreference("compact");
  const [dialogBlur, setDialogBlur] = useInterfacePreference("dialog-blur");
  const [warmPanels, setWarmPanels] = useInterfacePreference("warm-panels");
  const [showMenu, setShowMenu] = useInterfacePreference("show-menu");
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
        <select
          value={rounded ? "rounded" : "sharp"}
          onChange={(e) => setRounded(e.target.value === "rounded")}
        >
          <option value="sharp">Острая</option>
          <option value="rounded">Скруглённая</option>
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
        <span>Оттенок плашек в светлой теме</span>
        <select
          value={warmPanels ? "warm" : "graphite"}
          onChange={(e) => setWarmPanels(e.target.value === "warm")}
        >
          <option value="graphite">Графитовый</option>
          <option value="warm">Тёплый серый</option>
        </select>
      </label>
      <label className="profile-theme-control">
        <span>Кнопка меню</span>
        <select
          value={showMenu ? "shown" : "hidden"}
          onChange={(event) => setShowMenu(event.target.value === "shown")}
        >
          <option value="hidden">Скрыта</option>
          <option value="shown">Показана</option>
        </select>
      </label>
    </section>
  );
}
