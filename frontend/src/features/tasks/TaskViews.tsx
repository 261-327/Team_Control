"use client";
import { ProjectSymbol } from "@/components/ui";
import { isAssigned } from "@/lib/permissions";

import Link from "next/link";
import { useState } from "react";
import { useReadyData } from "@/providers/DataProvider";
import { useUi } from "@/providers/UiContext";
import { Avatar, Button, EmptyState } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import {
  dateLabel,
  dayKey,
  deadlineLabel,
  plural,
  statusLabels,
  statusIcon,
  statuses,
  urgency,
} from "@/lib/format";
import { canManage } from "@/lib/permissions";
import { useTaskSelection } from "@/lib/use-preference";
import type { Snapshot, Status, Task } from "@/types/domain";

export function StatusBadge({ status, projectId }: { status: Status; projectId?: string }) {
  const data = useReadyData();
  const label =
    data.projects.find((p) => p.id === projectId)?.columns.find((c) => c.id === status)?.name ||
    statusLabels[status];
  return (
    <span className={`status-badge status-${status}`}>
      <Icon name={statusIcon(status)} size={14} />
      {label}
    </span>
  );
}
export function Deadline({ task }: { task: Task }) {
  const { now } = useReadyData();
  const level = urgency(task, now);
  return (
    <span
      className={`deadline deadline-${level}`}
      title={`${dateLabel(task.deadlineAt, true)} МСК${level === "overdue" ? " · Просрочено" : ""}`}
    >
      <Icon name={level === "overdue" ? "alert" : "calendar"} size={13} />
      {deadlineLabel(task, now)}
      {level === "overdue" && <span className="sr-only"> · Просрочено</span>}
    </span>
  );
}
export function TaskList({ tasks, showProject = true }: { tasks: Task[]; showProject?: boolean }) {
  const data = useReadyData();
  const [limit, setLimit] = useState(20);
  return (
    <>
      <ul className="task-list">
        {tasks.slice(0, limit).map((task) => {
          const project = data.projects.find((p) => p.id === task.projectId);
          const assignee = data.users.find((u) => u.id === task.assigneeId);
          return (
            <li key={task.id}>
              <Link
                className={`task-row ${task.status === "done" ? "task-completed" : ""}`}
                href={`/projects/${task.projectId}/tasks/${task.id}`}
                key={task.id}
              >
                <span
                  className={`task-check status-${task.status}`}
                  title={
                    data.projects
                      .find((p) => p.id === task.projectId)
                      ?.columns.find((c) => c.id === task.status)?.name || statusLabels[task.status]
                  }
                >
                  <span className="sr-only">
                    {data.projects
                      .find((p) => p.id === task.projectId)
                      ?.columns.find((c) => c.id === task.status)?.name ||
                      statusLabels[task.status]}
                  </span>
                  <Icon
                    name={
                      task.status === "done"
                        ? "checkCircle"
                        : task.status === "in_progress"
                          ? "progress"
                          : task.status === "in_review"
                            ? "review"
                            : "circle"
                    }
                    size={19}
                  />
                </span>
                <div className="task-row-title">
                  <strong>{task.title}</strong>
                  <UnreadComments task={task} />
                  <span>
                    {showProject && (
                      <>
                        <i className={`project-dot ${project?.color}`} />
                        {project?.name.split(" — ")[0]}
                        <span className="text-divider">/</span>
                      </>
                    )}
                    <span className="task-code">SIP-{task.id.slice(0, 4).toUpperCase()}</span>
                  </span>
                </div>
                <span className="task-row-status">
                  <StatusBadge status={task.status} projectId={task.projectId} />
                </span>
                <Deadline task={task} />
                <span className="task-row-assignee">
                  <Avatar user={assignee} size="xs" />
                </span>
                <Icon name="chevron" size={15} className="row-chevron" />
              </Link>
            </li>
          );
        })}
      </ul>
      {tasks.length > 20 && (
        <div className="task-list-pagination">
          <span aria-live="polite">
            Показано {Math.min(limit, tasks.length)} из {tasks.length}
          </span>
          {limit < tasks.length && (
            <Button variant="secondary" onClick={() => setLimit((value) => value + 20)}>
              Показать ещё
            </Button>
          )}
        </div>
      )}
    </>
  );
}
export type Filters = {
  query: string;
  status: string;
  assignee: string;
  period: string;
  mine: boolean;
};
export const defaultFilters: Filters = {
  query: "",
  status: "",
  assignee: "",
  period: "",
  mine: false,
};
export function filterTasks(tasks: Task[], filters: Filters, data: Snapshot) {
  return tasks
    .filter(
      (t) =>
        (!filters.query || t.title.toLowerCase().includes(filters.query.toLowerCase())) &&
        (!filters.status || t.status === filters.status) &&
        (!filters.assignee || isAssigned(t, filters.assignee)) &&
        (!filters.mine || isAssigned(t, data.sessionId)) &&
        (!filters.period ||
          (t.status !== "done" &&
            (filters.period === "overdue"
              ? urgency(t, data.now) === "overdue"
              : filters.period === "today"
                ? dayKey(t.deadlineAt) === dayKey(data.now)
                : Date.parse(t.deadlineAt) >= Date.parse(data.now) &&
                  Date.parse(t.deadlineAt) < Date.parse(data.now) + 7 * 86400000))),
    )
    .sort((a, b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt));
}
export function TaskFilters({
  filters,
  onChange,
  projectId,
  personal = false,
}: {
  filters: Filters;
  onChange: (value: Filters) => void;
  projectId?: string;
  personal?: boolean;
}) {
  const data = useReadyData();
  const [expanded, setExpanded] = useState(false);
  const active = Object.values(filters).some(Boolean);
  const set = (key: keyof Filters, value: string | boolean) =>
    onChange({ ...filters, [key]: value });
  return (
    <div className="task-filters">
      <div className="filter-top">
        <div className="search-field small">
          <Icon name="search" size={17} />
          <input
            aria-label="Найти задачу"
            placeholder="Найти задачу…"
            value={filters.query}
            onChange={(e) => set("query", e.target.value)}
          />
        </div>
        <Button
          variant="secondary"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className={expanded ? "filter-selected" : ""}
        >
          <Icon name="filter" size={16} />
          Фильтры{active && <i className="filter-dot" />}
        </Button>
      </div>
      {expanded && (
        <div className="filter-options">
          <label>
            <span>Статус</span>
            <select
              aria-label="Фильтр по статусу"
              value={filters.status}
              onChange={(e) => set("status", e.target.value)}
            >
              <option value="">Все статусы</option>
              {(projectId
                ? data.projects.find((p) => p.id === projectId)?.columns.map((c) => c.id) ||
                  statuses
                : [
                    ...new Set([
                      ...statuses,
                      ...data.projects.flatMap((p) => p.columns.map((c) => c.id)),
                    ]),
                  ]
              ).map((s) => (
                <option key={s} value={s}>
                  {(projectId
                    ? data.projects.find((p) => p.id === projectId)?.columns.find((c) => c.id === s)
                        ?.name
                    : statusLabels[s] ||
                      data.projects.flatMap((p) => p.columns).find((c) => c.id === s)?.name) ||
                    statusLabels[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Срок</span>
            <select
              aria-label="Фильтр по сроку"
              value={filters.period}
              onChange={(e) => set("period", e.target.value)}
            >
              <option value="">Любой срок</option>
              <option value="overdue">Просрочены</option>
              <option value="today">Сегодня</option>
              <option value="week">Ближайшие 7 дней</option>
            </select>
          </label>
          {!personal && (
            <>
              <label>
                <span>Исполнитель</span>
                <select
                  aria-label="Фильтр по исполнителю"
                  value={filters.assignee}
                  onChange={(e) => set("assignee", e.target.value)}
                >
                  <option value="">Все участники</option>
                  {data.memberships
                    .filter((m) => m.projectId === projectId && m.role !== "teacher")
                    .map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {data.users.find((u) => u.id === m.userId)?.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={filters.mine}
                  onChange={(e) => set("mine", e.target.checked)}
                />
                Только мои
              </label>
            </>
          )}
          {active && (
            <Button variant="ghost" onClick={() => onChange(defaultFilters)}>
              Сбросить
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
export function ProjectMiniCard({ id }: { id: string }) {
  const data = useReadyData();
  const project = data.projects.find((p) => p.id === id)!;
  const tasks = data.tasks.filter((t) => t.projectId === id);
  const done = tasks.filter((t) => t.status === "done").length;
  const members = data.memberships.filter((m) => m.projectId === id && m.role !== "teacher");
  return (
    <Link href={`/projects/${id}`} className="project-mini-card">
      <div className="project-mini-top">
        <span className={`project-icon ${project.color}`}>
          <ProjectSymbol project={project} />
        </span>
        <Icon name="upRight" size={17} />
      </div>
      <h3>{project.name}</h3>
      <p>
        {plural(tasks.length)} · {plural(members.length, ["участник", "участника", "участников"])}
      </p>
      <div className="project-progress-info">
        <span>Прогресс проекта</span>
        <strong>{tasks.length ? Math.round((done / tasks.length) * 100) : 0}%</strong>
      </div>
      <div className={`progress-track ${project.color}`}>
        <span style={{ width: `${tasks.length ? (done / tasks.length) * 100 : 0}%` }} />
      </div>
      <div className="project-mini-footer">
        <div className="avatar-stack">
          {members.slice(0, 4).map((m) => (
            <Avatar user={data.users.find((u) => u.id === m.userId)} key={m.userId} size="xs" />
          ))}
        </div>
        <span>
          {done} из {tasks.length} готово
        </span>
      </div>
    </Link>
  );
}

export function MyTasksView() {
  const data = useReadyData();
  const ui = useUi();
  const [scope, setScope] = useState<
    "Открытые" | "Требуют внимания" | "Завершённые" | "Скрытые задачи"
  >("Открытые");
  const [filters, setFilters] = useState(defaultFilters);
  const [chosen, setChosen] = useState("");
  const [pinned, togglePin] = useTaskSelection(data.sessionId!, "focus-task");
  const [hidden, toggleHidden] = useTaskSelection(data.sessionId!, "hidden-task");
  const [limit, setLimit] = useState(30);
  const mine = data.tasks.filter((task) => isAssigned(task, data.sessionId));
  const visible = mine.filter((task) => !hidden.includes(task.id));
  const active = visible.filter((task) => task.status !== "done");
  const closed = visible.filter((task) => task.status === "done");
  const attention = active.filter(
    (task) => Date.parse(task.deadlineAt) < Date.parse(data.now) + 7 * 86400000,
  );
  const scopes = {
    Открытые: active,
    "Требуют внимания": attention,
    Завершённые: closed,
    "Скрытые задачи": mine.filter((task) => hidden.includes(task.id)),
  };
  const filtered = filterTasks(scopes[scope], filters, data);
  const groups = [
    {
      name: "Закреплено",
      items: filtered.filter((t) => pinned.includes(t.id) && t.status !== "done"),
    },
  ];
  const buckets = new Map<string, Task[]>();
  for (const task of filtered) {
    if (pinned.includes(task.id) && task.status !== "done") continue;
    const name =
      task.status === "done"
        ? "Завершённые задачи"
        : urgency(task, data.now) === "overdue"
          ? "Просрочено"
          : !task.deadlineAt
            ? "Без срока"
            : dayKey(task.deadlineAt) === dayKey(data.now)
              ? "Сегодня"
              : "Предстоящие";
    if (!buckets.has(name)) buckets.set(name, []);
    buckets.get(name)!.push(task);
  }
  for (const name of ["Просрочено", "Сегодня", "Предстоящие", "Без срока", "Завершённые задачи"]) {
    const items = buckets.get(name);
    if (items) groups.push({ name, items });
  }
  const ordered = groups.flatMap((group) => group.items);
  const visibleIds = new Set(ordered.slice(0, limit).map((t) => t.id));
  const selected = ordered.find((t) => t.id === chosen && visibleIds.has(t.id)) ?? ordered[0];
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  const preview = selected && (
    <>
      <div className="reader-caption">{projects.get(selected.projectId)?.name}</div>
      <h2>{selected.title}</h2>
      <div className="reader-meta">
        <StatusBadge status={selected.status} projectId={selected.projectId} />
        <Deadline task={selected} />
      </div>
      {selected.description && <p className="reader-description">{selected.description}</p>}
      <div className="reader-actions">
        <Link
          className="btn btn-primary"
          href={`/projects/${selected.projectId}/tasks/${selected.id}`}
        >
          Открыть задачу <Icon name="arrow" size={16} />
        </Link>
        <button
          className="btn btn-ghost"
          onClick={() => {
            toggleHidden(selected.id);
            ui.notify(
              hidden.includes(selected.id) ? "Задача возвращена в список" : "Задача скрыта",
            );
          }}
        >
          {hidden.includes(selected.id) ? "Вернуть в список" : "Скрыть задачу"}
        </button>
        {selected.status !== "done" && (
          <button
            className="btn btn-ghost"
            aria-pressed={pinned.includes(selected.id)}
            onClick={() => togglePin(selected.id)}
          >
            {pinned.includes(selected.id) ? "Открепить" : "Закрепить"}
          </button>
        )}
      </div>
    </>
  );
  return (
    <div className="personal-desk">
      <header className="desk-heading">
        <h1>Мои задачи</h1>
        {data.projects.some((p) => canManage(data, p.id)) && (
          <Button onClick={() => ui.openTask()}>
            <Icon name="plus" size={17} />
            Новая задача
          </Button>
        )}
      </header>
      <div className="desk-columns">
        <section className="desk-queue" aria-label="Список задач">
          <div className="desk-scopes">
            {(Object.keys(scopes) as (keyof typeof scopes)[]).map((name) => (
              <button
                key={name}
                aria-pressed={scope === name}
                onClick={() => {
                  setScope(name);
                  setLimit(30);
                }}
              >
                {name} <small>{scopes[name].length}</small>
              </button>
            ))}
          </div>
          <TaskFilters
            personal
            filters={filters}
            onChange={(value) => {
              setFilters(value);
              setLimit(30);
            }}
          />
          {groups.map(
            (group) =>
              group.items.some((t) => visibleIds.has(t.id)) && (
                <section className="desk-group" key={group.name}>
                  <h2>{group.name}</h2>
                  {group.items
                    .filter((t) => visibleIds.has(t.id))
                    .map((task) => (
                      <div className="desk-item" key={task.id}>
                        <button
                          className="desk-row"
                          data-urgency={urgency(task, data.now)}
                          aria-pressed={selected?.id === task.id}
                          onClick={() => setChosen(task.id)}
                        >
                          <span className="desk-row-copy">
                            <strong>{task.title}</strong>
                            <small>
                              {projects.get(task.projectId)?.name}
                              <UnreadComments task={task} />
                            </small>
                          </span>
                          <Deadline task={task} />
                        </button>
                        {selected?.id === task.id && <div className="reader-inline">{preview}</div>}
                      </div>
                    ))}
                </section>
              ),
          )}
          {ordered.length > limit && (
            <Button variant="secondary" onClick={() => setLimit(limit + 30)}>
              Показать ещё
            </Button>
          )}
          {!selected && (
            <EmptyState
              icon="tasks"
              title={mine.length ? "Задач по этим условиям нет" : "Пока нет назначенных задач"}
              action={
                Object.values(filters).some(Boolean) ? (
                  <Button variant="secondary" onClick={() => setFilters(defaultFilters)}>
                    Сбросить фильтры
                  </Button>
                ) : (
                  <Link href="/projects">К проектам</Link>
                )
              }
            />
          )}
        </section>
        {selected && (
          <div className="desk-side">
            <aside className="desk-reader" aria-label="Выбранная задача">
              {preview}
            </aside>
            <DeadlineChart tasks={ordered} now={data.now} />
          </div>
        )}
      </div>
    </div>
  );
}

export function UnreadComments({ task }: { task: Task }) {
  if (!task.unreadCommentCount) return null;
  return (
    <span className="unread-comments">
      <Icon name="message" size={14} />
      <span>
        {plural(task.unreadCommentCount, [
          "новый комментарий",
          "новых комментария",
          "новых комментариев",
        ])}
      </span>
    </span>
  );
}

function DeadlineChart({ tasks, now }: { tasks: Task[]; now: string }) {
  const [week, setWeek] = useState(0);
  const start = Date.parse(dayKey(now)) + week * 7 * 86400000;
  const days = Array.from({ length: 7 }, (_, i) => new Date(start + i * 86400000).toISOString());
  const dated = tasks
    .filter((t) => t.deadlineAt)
    .sort((a, b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt));
  const rows = dated.filter(
    (t) =>
      Date.parse(dayKey(t.deadlineAt)) >= start &&
      Date.parse(dayKey(t.deadlineAt)) < start + 7 * 86400000,
  );
  const overdue = dated.filter((t) => urgency(t, now) === "overdue");
  if (!dated.length) return null;
  return (
    <section className="deadline-chart" aria-label="Сроки задач">
      <h2>Сроки задач</h2>
      <div className="chart-nav">
        <button aria-label="На неделю назад" onClick={() => setWeek(week - 1)}>
          ←
        </button>
        <button onClick={() => setWeek(0)} title="Вернуться к текущей неделе">
          {dateLabel(days[0])} – {dateLabel(days[6])}
        </button>
        <button aria-label="На неделю вперёд" onClick={() => setWeek(week + 1)}>
          →
        </button>
      </div>
      <div className="chart-grid">
        {days.map((day) => (
          <span key={day}>{day.slice(8, 10)}</span>
        ))}
      </div>
      {rows.map((t) => {
        const end = days.findIndex((day) => day.slice(0, 10) === dayKey(t.deadlineAt)) + 1;
        const first = Math.max(
          1,
          Math.min(end, 1 + (Date.parse(dayKey(t.createdAt)) - start) / 86400000),
        );
        return (
          <Link
            key={t.id}
            href={`/projects/${t.projectId}/tasks/${t.id}`}
            data-urgency={urgency(t, now)}
          >
            <span>{t.title}</span>
            <Deadline task={t} />
            <div className="chart-grid">
              <i style={{ gridColumn: `${first} / ${end + 1}` }} />
            </div>
          </Link>
        );
      })}
      {!rows.length && <p>На этой неделе сроков нет.</p>}
      <small>Полосы показывают время от создания до срока задачи.</small>
      {!!overdue.length && (
        <details>
          <summary>Просрочено · {overdue.length}</summary>
          {overdue.map((t) => (
            <Link key={t.id} href={`/projects/${t.projectId}/tasks/${t.id}`}>
              <span>{t.title}</span>
              <Deadline task={t} />
            </Link>
          ))}
        </details>
      )}
    </section>
  );
}
