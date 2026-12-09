"use client";
import { ProjectSymbol } from "@/components/ui";
import { useInterfacePreference, useRailActions, useMenuPreference } from "@/lib/use-preference";
import { isAssigned } from "@/lib/permissions";

import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useData } from "@/providers/DataProvider";
import { UiContext } from "@/providers/UiContext";
import { client } from "@/services/client";
import { canManage, canOverview } from "@/lib/permissions";
import { Avatar, Button, EmptyState, IconButton, LoadingState, Logo, Modal } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { TaskForm } from "@/features/tasks/TaskForm";
const AssistantPanel = dynamic(() =>
  import("@/features/assistant/AssistantPanel").then((module) => module.AssistantPanel),
);
import type { Task, AssistantMode } from "@/types/domain";
import { urgency } from "@/lib/format";
import { release } from "@/lib/release";

import { NotificationsBell } from "./NotificationsBell";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [railActions] = useRailActions();
  const [collapsed, setCollapsed] = useInterfacePreference("rail-collapsed");
  const [sidebar] = useInterfacePreference("sidebar");
  const [compact] = useInterfacePreference("compact");
  const { visible: showMenu } = useMenuPreference();
  const data = useData();
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState(false);
  const [query, setQuery] = useState("");
  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const [help, setHelp] = useState(false);
  const [assistant, setAssistant] = useState<{
    message?: string;
    mode?: AssistantMode;
    attachmentId?: string;
  } | null>(null);
  const [taskForm, setTaskForm] = useState<{
    projectId?: string;
    task?: Task;
  } | null>(null);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (data && !data.sessionId && !data.connectionError)
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [data, pathname, router]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch((open) => !open);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );
  if (data?.connectionError && !data.sessionId)
    return (
      <div className="page-content">
        <EmptyState
          icon="alert"
          title="Не удалось загрузить пространство"
          description={data.connectionError}
          action={<Button onClick={() => void client.refresh()}>Попробовать снова</Button>}
        />
      </div>
    );
  if (!data || !data.sessionId) return <LoadingState />;
  const user = data.users.find((u) => u.id === data.sessionId)!;
  const currentProjectId = pathname.match(/^\/projects\/([^/]+)/)?.[1];
  const project = data.projects.find((p) => p.id === currentProjectId);
  const nav = [
    { href: "/my-tasks", icon: "tasks", label: "Мои задачи" },
    { href: "/projects", icon: "folder", label: "Проекты" },
    { href: "/calendar", icon: "calendar", label: "Календарь" },
    ...(canOverview(data) ? [{ href: "/overview", icon: "chart", label: "Обзор" }] : []),
  ];
  const mine = data.tasks.filter((t) => isAssigned(t, user.id) && t.status !== "done");
  const attention = data.tasks.filter(
    (t) =>
      (isAssigned(t, user.id) && urgency(t, data.now) === "overdue") ||
      (t.status === "in_review" && canManage(data, t.projectId)),
  );
  const notify = (message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 4500);
  };
  const closeNav = () => setMenuOpen(false);
  const navigation = nav.map((item) => {
    const current =
      pathname === item.href || (item.href === "/projects" && pathname.startsWith("/projects/"));
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={closeNav}
        aria-current={current ? (pathname === item.href ? "page" : "location") : undefined}
      >
        <Icon name={item.icon} size={17} /> {item.label}
      </Link>
    );
  });
  return (
    <UiContext.Provider
      value={{
        notify,
        openTask: (projectId, task) => setTaskForm({ projectId, task }),
        openAssistant: (message, options) => setAssistant({ message, ...options }),
      }}
    >
      <div
        className="app-shell"
        data-sidebar={sidebar}
        data-collapsed={collapsed}
        data-compact={compact}
      >
        <a className="skip-link" href="#main-content">
          Перейти к содержимому
        </a>
        <div className="workspace-main">
          <header className={`topbar edition-header${sidebar ? " workspace-rail" : ""}`}>
            <Link
              href="/my-tasks"
              className="edition-logo rail-brand"
              aria-label="На главную: мои задачи"
            >
              <Logo />
            </Link>
            <nav
              id="space-navigation"
              className="edition-nav rail-sections"
              aria-label="Разделы пространства"
            >
              {navigation}
            </nav>
            {sidebar && data.projects.length > 0 && (
              <nav className="rail-projects" aria-label="Мои проекты">
                <h2>Мои проекты</h2>
                {data.projects.map((item) => (
                  <Link
                    key={item.id}
                    href={`/projects/${item.id}`}
                    aria-current={project?.id === item.id ? "location" : undefined}
                  >
                    <span className={`project-dot ${item.color}`} />
                    {item.name}
                  </Link>
                ))}
              </nav>
            )}
            <div className="topbar-actions" data-layout={railActions} data-show-menu={showMenu}>
              <button
                type="button"
                className="icon-button workspace-search-button"
                title="Поиск по пространству (Ctrl / ⌘ K)"
                aria-label="Поиск по пространству"
                aria-keyshortcuts="Meta+K Control+K"
                onClick={() => setSearch(true)}
              >
                <Icon name="search" size={20} />
                <span className="rail-action-label">Поиск</span>
              </button>
              <NotificationsBell key={data.sessionId} attention={attention} />
              <button
                type="button"
                className="assistant-launcher"
                aria-label="Открыть ИИ-помощника"
                title="Открыть Сипи AI"
                onClick={() => setAssistant({})}
              >
                <Icon name="sparkles" size={17} />
                <strong>Сипи AI</strong>
              </button>
              {showMenu && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Открыть меню"
                  title="Открыть меню"
                  aria-haspopup="dialog"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen(true)}
                >
                  <Icon name="menu" size={18} />
                  <span className="rail-secondary-label">Меню</span>
                </button>
              )}
              <Link
                className="topbar-avatar"
                href="/profile"
                title="Открыть профиль"
                aria-label="Открыть профиль"
              >
                <Avatar user={user} />
                <span className="rail-secondary-label">Профиль</span>
                <div>
                  <strong>{user.name}</strong>
                  <span>
                    {user.kind === "teacher"
                      ? "Преподаватель"
                      : user.kind === "staff"
                        ? "Координатор"
                        : "Студент"}
                  </span>
                </div>
              </Link>
            </div>
            {sidebar && (
              <button className="rail-help" onClick={() => setHelp(true)}>
                <Icon name="help" size={18} /> Помощь и о проекте
              </button>
            )}
            {sidebar && (
              <button
                className="rail-toggle icon-button"
                aria-expanded={!collapsed}
                aria-controls="space-navigation"
                aria-label={collapsed ? "Показать боковую панель" : "Скрыть боковую панель"}
                title={collapsed ? "Показать боковую панель" : "Скрыть боковую панель"}
                onClick={() => setCollapsed(!collapsed)}
              >
                <Icon name={collapsed ? "menu" : "back"} size={18} />
                {collapsed ? "Разделы" : "Свернуть панель"}
              </button>
            )}
          </header>
          {data.connectionError && (
            <div className="storage-warning" role="status">
              <Icon name="alert" size={16} />
              <span>{data.connectionError} Показана последняя загруженная версия.</span>
              <button onClick={() => void client.refresh()}>Обновить</button>
            </div>
          )}
          <main
            id="main-content"
            className="page-content"
            tabIndex={-1}
            key={`${data.sessionId}:${pathname}`}
          >
            {children}
          </main>
        </div>
        {toast && (
          <div className="toast" role="status">
            <Icon name="checkCircle" size={20} />
            <span>{toast}</span>
            <IconButton icon="close" label="Закрыть уведомление" onClick={() => setToast("")} />
          </div>
        )}
      </div>
      {menuOpen && (
        <Modal title="Меню пространства" onClose={closeNav}>
          <div className="edition-menu">
            <div className="edition-institution">
              <Image
                unoptimized
                src="/icons/mospolytech-logo-white.png"
                alt=""
                width={34}
                height={34}
              />
              <div>
                <strong>Московский Политех</strong>
                <p>Проектная деятельность</p>
              </div>
            </div>
            <nav className="edition-menu-nav" aria-label="Разделы пространства">
              {navigation}
            </nav>
            <p className="muted">Открытых задач: {mine.length}</p>
            <div className="sidebar-project-title">
              <button
                type="button"
                className="nav-caption project-nav-toggle"
                aria-expanded={projectsExpanded}
                aria-controls="sidebar-projects"
                onClick={() => setProjectsExpanded((value) => !value)}
              >
                Проекты <span aria-hidden="true">{projectsExpanded ? "−" : "+"}</span>
              </button>
              <Link
                href="/projects/new"
                onClick={closeNav}
                title="Создать проект"
                aria-label="Создать проект"
              >
                <Icon name="plus" size={16} />
              </Link>
            </div>
            <nav className="project-nav" id="sidebar-projects" hidden={!projectsExpanded}>
              {data.projects.slice(0, 5).map((p) => (
                <Link
                  key={p.id}
                  href={`/projects/${p.id}`}
                  onClick={closeNav}
                  className={`nav-item ${project?.id === p.id ? "selected" : ""}`}
                >
                  <span className={`project-dot ${p.color}`} />
                  <span>{p.name.split(" — ")[0]}</span>
                </Link>
              ))}
              {!data.projects.length && (
                <p className="sidebar-empty">Здесь появятся твои проекты</p>
              )}
            </nav>
            <div className="sidebar-bottom">
              <button
                className="nav-item"
                onClick={() => {
                  closeNav();
                  setHelp(true);
                }}
              >
                <Icon name="help" size={19} />
                <span className="sidebar-help-text">
                  <span>Помощь и о проекте</span>
                  <small>
                    v{release.version}
                    {release.shortRevision && ` · ${release.shortRevision}`}
                  </small>
                </span>
                <Icon name="upRight" size={14} />
              </button>
            </div>
          </div>
        </Modal>
      )}
      {taskForm && (
        <TaskForm
          {...taskForm}
          onClose={() => setTaskForm(null)}
          onSaved={() => {
            setTaskForm(null);
            notify(taskForm.task ? "Изменения сохранены" : "Задача создана");
          }}
        />
      )}
      {assistant && (
        <AssistantPanel
          key={data.sessionId}
          projectId={project?.id}
          initialMessage={assistant.message}
          initialMode={assistant.mode}
          initialAttachmentId={assistant.attachmentId}
          onClose={() => setAssistant(null)}
        />
      )}
      {search && (
        <Modal
          title="Найти в пространстве"
          description="Проекты и задачи, к которым у тебя есть доступ"
          onClose={() => setSearch(false)}
        >
          <div className="search-field">
            <Icon name="search" />
            <input
              autoFocus
              aria-label="Поиск проектов и задач"
              placeholder="Название задачи или проекта…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="search-results">
            <>
              {!query.trim() && <p className="muted">Твои проекты</p>}
              {data.projects
                .filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
                .map((p) => (
                  <Link
                    href={`/projects/${p.id}`}
                    key={p.id}
                    onClick={() => {
                      setSearch(false);
                      setQuery("");
                    }}
                  >
                    <span className={`project-icon ${p.color}`}>
                      <ProjectSymbol project={p} />
                    </span>
                    <div>
                      <strong>{p.name}</strong>
                      <span>Проект</span>
                    </div>
                    <Icon name="arrow" size={17} />
                  </Link>
                ))}
              {data.tasks
                .filter(
                  (t) => query.trim() && t.title.toLowerCase().includes(query.trim().toLowerCase()),
                )
                .map((t) => (
                  <Link
                    href={`/projects/${t.projectId}/tasks/${t.id}`}
                    key={t.id}
                    onClick={() => {
                      setSearch(false);
                      setQuery("");
                    }}
                  >
                    <Icon name="tasks" />
                    <div>
                      <strong>{t.title}</strong>
                      <span>{data.projects.find((p) => p.id === t.projectId)?.name}</span>
                    </div>
                    <Icon name="arrow" size={17} />
                  </Link>
                ))}
              {!data.projects.some((p) => p.name.toLowerCase().includes(query.toLowerCase())) &&
                (!query.trim() ||
                  !data.tasks.some((t) =>
                    t.title.toLowerCase().includes(query.trim().toLowerCase()),
                  )) && (
                  <EmptyState
                    icon="search"
                    title={query.trim() ? "Ничего не нашлось" : "Пока нет проектов"}
                    description={
                      query.trim()
                        ? "Попробуй другое название."
                        : "Создай проект или прими приглашение команды."
                    }
                  />
                )}
            </>
          </div>
        </Modal>
      )}
      {help && (
        <Modal
          title="О Сипи"
          description="Сервис для проектной деятельности"
          onClose={() => setHelp(false)}
        >
          <div className="help-content">
            <Logo />
            <section className="site-release" aria-labelledby="site-release-heading">
              <h3 id="site-release-heading">Сипи {release.version}</h3>
              <p className="site-release-meta">
                {release.environment}
                {release.shortRevision && (
                  <>
                    {" "}
                    · Сборка <code>{release.shortRevision}</code>
                  </>
                )}
              </p>
              {release.builtAt && (
                <p className="site-release-meta">
                  Собрана{" "}
                  <time dateTime={release.builtAt}>
                    {new Intl.DateTimeFormat("ru-RU", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Europe/Moscow",
                    }).format(new Date(release.builtAt))}{" "}
                    МСК
                  </time>
                </p>
              )}
              <h4>Последние изменения</h4>
              <ul>
                {release.changes.map((change) => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
              <p className="site-release-meta">
                Если сообщаешь об ошибке, укажи версию и номер сборки.
              </p>
              {release.commitUrl && (
                <a href={release.commitUrl} target="_blank" rel="noreferrer">
                  Эта сборка в GitHub
                </a>
              )}
            </section>
            <div>
              <Icon name="tasks" />
              <span>
                <strong>Мои задачи</strong>
                <p>Назначенные тебе задачи и ближайшие сроки.</p>
              </span>
            </div>
            <div>
              <Icon name="projects" />
              <span>
                <strong>Проекты</strong>
                <p>Переключай доску и список, обсуждай задачи и делись ссылками.</p>
              </span>
            </div>
            <div>
              <Icon name="sparkles" />
              <span>
                <strong>Помощник</strong>
                <p>Создавай проекты и задачи по описанию, задавай вопросы и прикрепляй файлы.</p>
              </span>
            </div>
            <p className="field-hint">
              Поиск по задачам: ⌘K / Ctrl+K. Закрыть панель или форму: Escape. Вопросы команде — в{" "}
              <a
                href="https://github.com/261-327/Team_Control/issues"
                target="_blank"
                rel="noreferrer"
              >
                GitHub проекта
              </a>
              .
            </p>
          </div>
        </Modal>
      )}
    </UiContext.Provider>
  );
}
