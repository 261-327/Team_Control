"use client";

import Link from "next/link";
import { ProjectSymbol } from "@/components/ui";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReadyData } from "@/providers/DataProvider";
import { useUi } from "@/providers/UiContext";
import { client } from "@/services/client";
import { canManage } from "@/lib/permissions";
import { ProjectPassport } from "./ProjectPassport";
import {
  Avatar,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  FormError,
  IconButton,
  Modal,
  useAction,
} from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { dateLabel, professions, plural, pluralWord, statusIcon } from "@/lib/format";
import {
  defaultFilters,
  filterTasks,
  ProjectMiniCard,
  TaskFilters,
  TaskList,
} from "@/features/tasks/TaskViews";
import { TaskBoard } from "@/features/tasks/TaskBoard";
import { useBoardPreference } from "@/lib/use-preference";
import type { Status } from "@/types/domain";

import { RoleFields, initialRole, RoleEditor } from "./RoleFields";
export { RoleFields, initialRole } from "./RoleFields";

export function ProjectsView() {
  const data = useReadyData();
  const ui = useUi();
  const [query, setQuery] = useState("");
  const [passportProjectId, setPassportProjectId] = useState<string | null>(null);
  const projects = data.projects.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Мои проекты</h1>
          <p>
            {data.projects.length}{" "}
            {pluralWord(data.projects.length, ["проект", "проекта", "проектов"])} в твоём
            пространстве.
          </p>
        </div>
        <div className="project-create-actions">
          <button
            className="btn btn-secondary project-ai"
            onClick={() =>
              ui.openAssistant(
                "Создай проект «Название» — здесь опиши идею. Добавь 5 задач для начала работы.",
              )
            }
          >
            <Icon name="sparkles" size={17} /> Создать с помощником
          </button>
          <Link className="btn btn-primary" href="/projects/new">
            <Icon name="plus" size={18} />
            Создать проект
          </Link>
        </div>
      </div>
      <div className="project-list-toolbar">
        <div className="search-field">
          <Icon name="search" size={18} />
          <input
            aria-label="Поиск моих проектов"
            placeholder="Найти свой проект…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <Link href="/projects/search" className="btn btn-secondary">
          <Icon name="compass" size={17} />
          Найти команду
        </Link>
      </div>
      <div className="projects-grid">
        {projects.map((p) => (
          <div className="project-list-card" key={p.id}>
            <ProjectMiniCard id={p.id} />
            <div className="project-list-description">
              <button
                type="button"
                className="btn btn-secondary project-card-passport"
                title="Открыть паспорт проекта"
                onClick={() => setPassportProjectId(p.id)}
              >
                <Icon name="info" size={16} /> Паспорт проекта
              </button>
              <span>
                <Icon name={canManage(data, p.id) ? "flag" : "user"} size={14} />
                {canManage(data, p.id)
                  ? "Руководитель проекта"
                  : data.memberships.find(
                        (m) => m.projectId === p.id && m.userId === data.sessionId,
                      )?.role === "teacher"
                    ? "Куратор проекта"
                    : "Участник команды"}
              </span>
            </div>
          </div>
        ))}
      </div>
      {query && !projects.length && (
        <EmptyState
          icon="search"
          title="Проект не найден"
          description="Попробуй другое название или найди новую команду через поиск проектов."
        />
      )}
      {passportProjectId && (
        <ProjectPassport projectId={passportProjectId} onClose={() => setPassportProjectId(null)} />
      )}
    </>
  );
}
export function ProjectLayout({ children }: { children: React.ReactNode }) {
  const { projectId } = useParams<{ projectId: string }>();
  const data = useReadyData();
  const [passportOpen, setPassportOpen] = useState(false);
  const pathname = usePathname();
  const tabs = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = tabs.current;
    if (!nav) return;
    const key = "sipi-project-tabs-" + projectId;
    try {
      nav.scrollLeft = Number(sessionStorage.getItem(key)) || 0;
    } catch {
      /* Private browsing */
    }
    const active = nav.querySelector("[aria-current]")?.getBoundingClientRect();
    const bounds = nav.getBoundingClientRect();
    if (active && (active.left < bounds.left || active.right > bounds.right))
      nav.scrollLeft +=
        active.left < bounds.left ? active.left - bounds.left : active.right - bounds.right;
    return () => {
      try {
        sessionStorage.setItem(key, String(nav.scrollLeft));
      } catch {
        /* Private browsing */
      }
    };
  }, [pathname, projectId]);
  const ui = useUi();
  const project = data.projects.find((p) => p.id === projectId);
  const members = data.memberships.filter((member) => member.projectId === projectId);
  const manage = canManage(data, projectId);
  if (!project)
    return (
      <EmptyState
        icon="lock"
        title="Проект недоступен"
        description="Ссылка могла измениться или у тебя пока нет доступа к команде."
        action={
          <Link href="/projects" className="btn btn-secondary">
            К моим проектам
          </Link>
        }
      />
    );
  if (pathname.includes("/tasks/")) return children;
  const projectTasks = data.tasks.filter((task) => task.projectId === projectId);
  const reviewTask =
    pathname === `/projects/${projectId}` && manage
      ? projectTasks.find((task) => task.status === "in_review")
      : undefined;
  return (
    <div className="project-page">
      <Link href="/projects" className="back-link">
        <Icon name="back" size={16} />
        Все проекты
      </Link>
      <header className="project-strip">
        <h1 title={project.name}>{project.name}</h1>
        <span className="strip-semester">Осень 2026</span>
        <button className="btn btn-secondary strip-passport" onClick={() => setPassportOpen(true)}>
          <Icon name="info" size={16} /> Паспорт проекта
        </button>
        {reviewTask && (
          <Link className="strip-review" href={`/projects/${projectId}/tasks/${reviewTask.id}`}>
            <span>На проверке</span>
            <strong>{reviewTask.title}</strong>
            <Icon name="arrow" size={15} />
          </Link>
        )}
        {manage && (
          <Button onClick={() => ui.openTask(projectId)}>
            <Icon name="plus" size={16} /> Новая задача
          </Button>
        )}
      </header>
      <nav ref={tabs} className="project-section-links" aria-label="Разделы проекта">
        {[
          {
            path: "",
            label: "Задачи",
            icon: "board",
            count: projectTasks.length,
          },
          { path: "/members", label: "Команда", icon: "users", count: members.length },
          {
            path: "/materials",
            label: "Материалы",
            icon: "folder",
            count: data.materials.filter((m) => m.projectId === projectId).length,
          },
          { path: "/meetings", label: "Встречи", icon: "microphone", count: undefined },
          { path: "/statistics", label: "Статистика", icon: "tasks", count: undefined },
          { path: "/settings", label: "Настройки", icon: "settings", count: undefined },
        ].map((tab) => (
          <Link
            key={tab.path}
            href={`/projects/${projectId}${tab.path}`}
            className={pathname === `/projects/${projectId}${tab.path}` ? "active" : ""}
            aria-current={pathname === `/projects/${projectId}${tab.path}` ? "page" : undefined}
          >
            <Icon name={tab.icon} size={17} />
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span className="count-pill" aria-label={`${tab.count} элементов`}>
                {tab.count}
              </span>
            )}
          </Link>
        ))}
      </nav>
      {children}
      {passportOpen && (
        <ProjectPassport projectId={projectId} onClose={() => setPassportOpen(false)} />
      )}
    </div>
  );
}
export function ProjectTasksView() {
  const { projectId } = useParams<{ projectId: string }>();
  const data = useReadyData();
  const ui = useUi();
  const [filters, setFilters] = useState(defaultFilters);
  const [view, setView] = useBoardPreference();
  const [column, setColumn] = useState<Status | "new" | null>(null);
  const allTasks = data.tasks.filter((t) => t.projectId === projectId);
  const tasks = filterTasks(allTasks, filters, data);
  const manage = canManage(data, projectId);
  return (
    <>
      <div className="board-toolbar">
        <TaskFilters filters={filters} onChange={setFilters} projectId={projectId} />
        <div className="view-switch" role="group" aria-label="Вид задач">
          <button
            className={view === "board" ? "active" : ""}
            aria-pressed={view === "board"}
            onClick={() => setView("board")}
          >
            <Icon name="board" size={16} />
            Доска
          </button>
          <button
            className={view === "list" ? "active" : ""}
            aria-pressed={view === "list"}
            onClick={() => setView("list")}
          >
            <Icon name="list" size={16} />
            Список
          </button>
        </div>
        {manage && (
          <Button variant="secondary" onClick={() => setColumn("new")}>
            <Icon name="plus" size={16} /> Добавить этап
          </Button>
        )}
      </div>
      {view === "board" ? (
        <TaskBoard
          projectId={projectId}
          tasks={tasks}
          onColumnSettings={setColumn}
          onCreate={() => ui.openTask(projectId)}
        />
      ) : (
        <section className="panel project-task-list">
          <div className="task-list-header">
            <span>Задача</span>
            <span>Статус / срок / исполнитель</span>
          </div>
          {tasks.length ? (
            <TaskList tasks={tasks} showProject={false} />
          ) : (
            <EmptyState
              icon="tasks"
              title={allTasks.length ? "Нет совпадений" : "В проекте пока нет задач"}
              description={
                allTasks.length
                  ? "Попробуй изменить фильтры."
                  : "Добавь первую задачу и начни работу над проектом."
              }
              action={
                manage ? (
                  <Button onClick={() => ui.openTask(projectId)}>
                    <Icon name="plus" size={17} />
                    Создать задачу
                  </Button>
                ) : undefined
              }
            />
          )}
        </section>
      )}
      <div className="board-footnote">
        <span>
          <Icon name="clock" size={13} />
          МСК (GMT+3)
        </span>
        <span>
          {plural(tasks.length)}
          {tasks.length !== allTasks.length ? ` из ${allTasks.length}` : ""}
        </span>
      </div>
      {column && (
        <ColumnEditor
          projectId={projectId}
          columnId={column === "new" ? undefined : column}
          onClose={() => setColumn(null)}
        />
      )}
    </>
  );
}
export function ColumnEditor({
  projectId,
  columnId,
  onClose,
}: {
  projectId: string;
  columnId?: Status;
  onClose: () => void;
}) {
  const data = useReadyData();
  const ui = useUi();
  const columns = data.projects.find((p) => p.id === projectId)!.columns;
  const column = columns.find((c) => c.id === columnId);
  const [removing, setRemoving] = useState(false);
  const [target, setTarget] = useState("");
  const [name, setName] = useState(column?.name || "");
  const [limit, setLimit] = useState(column?.limit ?? 15);
  const action = useAction();
  const count = data.tasks.filter((t) => t.projectId === projectId && t.status === columnId).length;
  if (removing && columnId) {
    return (
      <Modal title={`Удалить этап «${column?.name}»?`} onClose={onClose} busy={action.busy}>
        {count > 0 ? (
          <Field label="Перенести задачи в">
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Выберите этап</option>
              {columns
                .filter((c) => c.id !== columnId)
                .map((c) => {
                  const used = data.tasks.filter(
                    (t) => t.projectId === projectId && t.status === c.id,
                  ).length;
                  const full = used + count > c.limit;
                  return (
                    <option key={c.id} value={c.id} disabled={full}>
                      {c.name}
                      {full && " — не хватает места"}
                    </option>
                  );
                })}
            </select>
          </Field>
        ) : (
          <p>В этом этапе нет задач.</p>
        )}
        <FormError error={action.error} />
        <div className="form-actions">
          <Button
            variant="secondary"
            disabled={action.busy}
            onClick={() => {
              setRemoving(false);
              action.setError("");
            }}
          >
            Назад
          </Button>
          <Button
            variant="danger"
            loading={action.busy}
            disabled={count > 0 && !target}
            onClick={() =>
              void action.run(
                () => client.removeColumn(projectId, columnId, target),
                () => {
                  ui.notify("Этап удалён");
                  onClose();
                },
              )
            }
          >
            Удалить этап
          </Button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal
      title={columnId ? "Настройки этапа" : "Новый этап"}
      description="Название и лимит задач на доске"
      onClose={onClose}
      busy={action.busy}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(
            () =>
              columnId
                ? client.updateColumn(projectId, columnId, name, limit)
                : client.createColumn(projectId, name, limit),
            () => {
              ui.notify(columnId ? "Настройки этапа сохранены" : "Этап добавлен");
              onClose();
            },
          );
        }}
      >
        <Field label="Название" required>
          <input
            autoFocus
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </Field>
        <Field
          label="Лимит задач"
          hint={`Сейчас в колонке: ${count}. Допустимый лимит: от 1 до 15.`}
          required
        >
          <input
            type="number"
            min={1}
            max={15}
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            required
          />
        </Field>
        <p className="form-note">
          Дополнительные этапы помогают разделить работу. Задачу принимает руководитель в этапе
          «Готово».
        </p>
        <FormError error={action.error} />
        <div className="form-actions">
          {columnId?.startsWith("column_") && (
            <Button
              type="button"
              variant="danger"
              disabled={action.busy}
              onClick={() => {
                setRemoving(true);
                action.setError("");
              }}
            >
              Удалить этап
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onClose} disabled={action.busy}>
            Отмена
          </Button>
          <Button loading={action.busy}>{columnId ? "Сохранить" : "Добавить этап"}</Button>
        </div>
      </form>
    </Modal>
  );
}
export function CreateProjectView() {
  const data = useReadyData();
  const router = useRouter();
  const ui = useUi();
  const action = useAction();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [role, setRole] = useState(initialRole);
  const [leader, setLeader] = useState(
    data.users.find((u) => u.id === data.sessionId)?.kind === "staff"
      ? data.users.find((u) => u.kind === "student")?.id || ""
      : data.sessionId || "",
  );
  const [teacher, setTeacher] = useState("");
  const staff = data.users.find((u) => u.id === data.sessionId)?.kind === "staff";
  return (
    <div className="narrow-page">
      <Link className="back-link" href="/projects">
        <Icon name="back" size={17} />
        Все проекты
      </Link>
      <div className="page-heading">
        <div>
          <h1>Новый проект</h1>
        </div>
      </div>
      <section className="panel project-form-panel">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(
              () =>
                client.createProject(
                  name,
                  description,
                  role,
                  staff ? leader : undefined,
                  teacher || undefined,
                ),
              (project) => {
                ui.notify("Проект создан");
                router.push(`/projects/${project.id}`);
              },
            );
          }}
        >
          <div className="form-section-label">
            <span>01</span>
            <h2>О проекте</h2>
          </div>
          <Field label="Название проекта" required>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={255}
              placeholder="Например, Сервис навигации по кампусу"
              required
            />
          </Field>
          <Field
            label="Описание"
            hint="Цель проекта, для кого он и какой результат вы хотите получить"
          >
            <textarea
              rows={4}
              maxLength={10000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Мы создаём…"
            />
          </Field>
          <div className="form-section-label">
            <span>02</span>
            <h2>Команда</h2>
          </div>
          <div className="form-grid">
            <RoleFields value={role} onChange={setRole} />
          </div>
          {staff && (
            <>
              <Field label="Руководитель" required>
                <select value={leader} onChange={(e) => setLeader(e.target.value)} required>
                  <option value="">Выбери руководителя</option>
                  {data.users
                    .filter((u) => u.kind === "student")
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Преподаватель">
                <select value={teacher} onChange={(e) => setTeacher(e.target.value)}>
                  <option value="">Пока не назначен</option>
                  {data.users
                    .filter((u) => u.kind === "teacher")
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </select>
              </Field>
            </>
          )}
          <p className="form-note">
            <Icon name="users" size={17} />
            {staff
              ? "Руководитель и преподаватель получат доступ к новому проекту."
              : "Ты станешь руководителем проекта. Участников можно добавить после создания."}
          </p>
          <FormError error={action.error} />
          <div className="form-actions">
            <Link href="/projects" className="btn btn-secondary">
              Отмена
            </Link>
            <Button loading={action.busy}>
              <Icon name="plus" size={17} />
              Создать проект
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
export function MembersView() {
  const { projectId } = useParams<{ projectId: string }>();
  const data = useReadyData();
  const ui = useUi();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editingRole, setEditingRole] = useState("");
  const [remove, setRemove] = useState("");
  const members = data.memberships
    .filter((m) => m.projectId === projectId)
    .sort((a, b) => {
      const priority = (role: string) => (role === "leader" ? 0 : role === "teacher" ? 1 : 2);

      return priority(a.role) - priority(b.role);
    });
  const manage = canManage(data, projectId);
  const invitations = data.invitations.filter(
    (i) => i.projectId === projectId && i.status === "pending",
  );
  const action = useAction();
  return (
    <>
      <div className="section-heading section-top">
        <div>
          <h2>Участники проекта</h2>
        </div>
        {manage && (
          <Button onClick={() => setInviteOpen(true)}>
            <Icon name="plus" size={17} />
            Пригласить участника
          </Button>
        )}
      </div>
      <section className="members-panel">
        {members.map((m) => {
          const user = data.users.find((u) => u.id === m.userId)!;
          return (
            <div className="member-row" key={m.userId}>
              <Avatar user={user} size="md" />
              <div className="member-info">
                <strong>
                  {user.name}
                  {m.userId === data.sessionId && <span>это ты</span>}
                </strong>
                <span>{user.email}</span>
              </div>
              <div className="member-profession">
                <strong>
                  {m.profession === "other" ? m.customRole : professions[m.profession]}
                </strong>
                <span>
                  {m.specialization === "frontend"
                    ? "Фронтенд"
                    : m.specialization === "backend"
                      ? "Бэкенд"
                      : m.specialization === "ios"
                        ? "iOS"
                        : m.specialization === "android"
                          ? "Android"
                          : m.specialization || "Проектная команда"}
                </span>
              </div>
              <div className="member-access">
                <span className={`role-badge role-${m.role}`}>
                  {m.role === "leader"
                    ? "Руководитель"
                    : m.role === "teacher"
                      ? "Преподаватель"
                      : "Участник"}
                </span>
                {(m.userId === data.sessionId || manage) && (
                  <Button variant="secondary" onClick={() => setEditingRole(m.userId)}>
                    Изменить роль
                  </Button>
                )}
              </div>
              {manage && m.role !== "leader" && (
                <IconButton
                  icon="trash"
                  label={`Удалить ${user.name} из команды`}
                  onClick={() => setRemove(user.id)}
                />
              )}
            </div>
          );
        })}
      </section>
      {manage && invitations.length > 0 && (
        <section className="pending-invitations">
          <h3>
            Ожидают присоединения <span className="count-pill">{invitations.length}</span>
          </h3>
          {invitations.map((i) => (
            <div key={i.id}>
              <span className="invitation-mail">
                <Icon name="mail" size={18} />
              </span>
              <div>
                <strong>{i.email}</strong>
                <span>Приглашение · до {dateLabel(i.expiresAt)}</span>
              </div>
              <Link href={`/invitations/${i.id}`} className="text-link">
                Открыть ссылку
                <Icon name="upRight" size={14} />
              </Link>
              <IconButton
                icon="close"
                label={`Отменить приглашение ${i.email}`}
                disabled={action.busy}
                onClick={() =>
                  void action.run(
                    () => client.cancelInvitation(i.id),
                    () => ui.notify("Приглашение отменено"),
                  )
                }
              />
            </div>
          ))}
          <FormError error={action.error} />
        </section>
      )}
      <div className="info-callout">
        <Icon name="users" size={22} />
        <p>
          <strong>Роль относится к этому проекту.</strong> В другой команде у тебя может быть другая
          профессия и другие права.
        </p>
      </div>
      {editingRole && (
        <RoleEditor
          key={editingRole}
          projectId={projectId}
          userId={editingRole}
          onClose={() => setEditingRole("")}
        />
      )}
      {inviteOpen && <InviteDialog projectId={projectId} onClose={() => setInviteOpen(false)} />}{" "}
      {remove && (
        <ConfirmDialog
          title="Убрать участника из команды?"
          description={`${data.users.find((u) => u.id === remove)?.name} потеряет доступ к этому проекту. Незавершённые задачи сначала нужно переназначить.`}
          confirmLabel="Убрать из команды"
          onClose={() => setRemove("")}
          onConfirm={async () => {
            await client.removeMember(projectId, remove);
            ui.notify("Состав команды обновлён");
          }}
        />
      )}
    </>
  );
}
function InviteDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const action = useAction();
  return (
    <Modal
      title={link ? "Приглашение готово" : "Пригласить участника"}
      description="Создай ссылку для участника. Принять её можно с указанной почтой."
      onClose={onClose}
      busy={action.busy}
    >
      {link ? (
        <div className="invite-success">
          <span className="success-icon">
            <Icon name="check" size={27} />
          </span>
          <p>
            Приглашение для <strong>{email}</strong>
          </p>
          <Field label="Ссылка на приглашение">
            <input readOnly value={link} onFocus={(e) => e.target.select()} />
          </Field>
          <Button
            onClick={() => {
              void action.run(
                async () => {
                  await navigator.clipboard.writeText(link);
                },
                () => setCopied(true),
              );
            }}
            variant="secondary"
          >
            <Icon name={copied ? "check" : "link"} size={16} />
            {copied ? "Скопировано" : "Скопировать ссылку"}
          </Button>
          <FormError error={action.error} />
          <p className="field-hint">
            Отправь эту ссылку участнику. Для входа ему понадобится аккаунт с указанной почтой.
          </p>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(
              () => client.invite(projectId, email),
              (invitation) => setLink(`${window.location.origin}/invitations/${invitation.id}`),
            );
          }}
        >
          <InviteColleague projectId={projectId} />
          <Field label="Почта участника" hint="Почта, с которой участник войдёт в Сипи" required>
            <input
              autoFocus
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </Field>
          <FormError error={action.error} />
          <div className="form-actions">
            <Button type="button" variant="secondary" onClick={onClose} disabled={action.busy}>
              Отмена
            </Button>
            <Button loading={action.busy}>
              <Icon name="mail" size={16} />
              Создать приглашение
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
function ProjectNameForm({ id, name }: { id: string; name: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const action = useAction();
  const ui = useUi();
  const value = draft ?? name;
  return (
    <form
      className="panel settings-panel project-name-form"
      onSubmit={(event) => {
        event.preventDefault();
        const nextName = value.trim();
        if (!nextName || nextName === name) return;
        void action.run(
          () => client.renameProject(id, nextName),
          () => {
            setDraft(null);
            ui.notify("Название проекта сохранено");
          },
        );
      }}
    >
      <Field label="Название проекта" required>
        <input
          value={value}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={255}
          required
          disabled={action.busy}
        />
      </Field>
      <FormError error={action.error} />
      <Button loading={action.busy} disabled={!value.trim() || value.trim() === name}>
        Сохранить название
      </Button>
    </form>
  );
}

export function ProjectSettingsView() {
  const { projectId } = useParams<{ projectId: string }>();
  const data = useReadyData();
  const ui = useUi();
  const router = useRouter();
  const project = data.projects.find((p) => p.id === projectId)!;
  const manage = canManage(data, projectId);
  const [column, setColumn] = useState<Status | "new" | null>(null);
  const [confirm, setConfirm] = useState("");
  const iconAction = useAction();
  const [showAssignmentConfirm, setShowAssignmentConfirm] = useState(false);
  const [confirmCoordinatorDemotion, setConfirmCoordinatorDemotion] = useState(false);
  const currentLeaderId =
    data.memberships.find((m) => m.projectId === projectId && m.role === "leader")?.userId ?? "";
  const currentTeacherId =
    data.memberships.find((m) => m.projectId === projectId && m.role === "teacher")?.userId ?? "";
  const [leaderId, setLeaderId] = useState<string | null>(null);
  const [teacherId, setTeacherId] = useState<string | null>(null);
  const selectedLeaderId = leaderId ?? currentLeaderId;
  const selectedTeacherId = teacherId ?? currentTeacherId;
  const currentLeaderName = data.users.find((u) => u.id === currentLeaderId)?.name ?? "Не выбран";
  const selectedLeaderName = data.users.find((u) => u.id === selectedLeaderId)?.name ?? "Не выбран";
  const currentTeacherName =
    data.users.find((u) => u.id === currentTeacherId)?.name ?? "Не назначен";
  const selectedTeacherName = selectedTeacherId
    ? (data.users.find((u) => u.id === selectedTeacherId)?.name ?? "Не выбран")
    : "Не назначен";
  const leaderChanged = selectedLeaderId !== currentLeaderId;
  const teacherChanged = selectedTeacherId !== currentTeacherId;
  const selectedLeaderIsCoordinator =
    data.users.find((u) => u.id === selectedLeaderId)?.scopeProjectIds?.includes(projectId) ??
    false;
  return (
    <div className="settings-page">
      <section className="panel settings-panel settings-access">
        <h2>Доступ по приглашению</h2>
        <p className="muted">
          Проект виден его участникам. Новых участников приглашает руководитель через раздел
          «Команда».
        </p>
      </section>
      <section className="panel settings-panel">
        <div className="settings-section-heading">
          <h2>Этапы работы</h2>
          {manage && (
            <Button variant="secondary" onClick={() => setColumn("new")}>
              <Icon name="plus" size={16} />
              Добавить этап
            </Button>
          )}
        </div>
        {project.columns.map((c) => (
          <div className="column-settings-row" key={c.id}>
            <span className={`column-marker status-${c.id}`}>
              <Icon name={statusIcon(c.id)} size={18} />
            </span>
            <strong>{c.name}</strong>
            <span>
              {data.tasks.filter((t) => t.projectId === projectId && t.status === c.id).length} /{" "}
              {plural(c.limit)}
            </span>
            {manage && (
              <IconButton
                icon="edit"
                label={`Изменить колонку «${c.name}»`}
                onClick={() => setColumn(c.id)}
              />
            )}
          </div>
        ))}
      </section>
      {manage && (
        <div className="project-settings-column">
          <ProjectNameForm key={projectId} id={projectId} name={project.name} />
          <section className="panel settings-panel">
            <h2>Назначения проекта</h2>
            <p className="muted" style={{ marginBottom: "6px" }}>
              Измени руководителя или преподавателя проекта.
            </p>
            <Field label="Руководитель" required>
              <select
                value={selectedLeaderId}
                onChange={(e) => setLeaderId(e.target.value)}
                required
              >
                <option value="">Выбери руководителя</option>
                {data.users
                  .filter((u) => u.kind === "student")
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </Field>

            <Field label="Преподаватель">
              <select value={selectedTeacherId} onChange={(e) => setTeacherId(e.target.value)}>
                <option value="">Пока не назначен</option>
                {data.users
                  .filter((u) => u.kind === "teacher")
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Button
              onClick={() => {
                if (selectedLeaderId === selectedTeacherId && selectedTeacherId !== "") {
                  ui.notify(
                    "Один человек не может быть одновременно руководителем и преподавателем.",
                  );
                  return;
                }

                setConfirmCoordinatorDemotion(
                  selectedLeaderIsCoordinator && selectedLeaderId !== currentLeaderId,
                );
                if (!leaderChanged && !teacherChanged) {
                  ui.notify("Изменений нет");
                  return;
                }
                setShowAssignmentConfirm(true);
              }}
            >
              Изменить назначения
            </Button>
          </section>
          <section className="panel settings-panel project-icon-settings">
            <h2>
              <span className={`project-icon ${project.color}`} aria-hidden="true">
                <ProjectSymbol project={project} />
              </span>
              Значок проекта
            </h2>
            <Field label="Готовый значок">
              <select
                value={project.iconImage ? "" : project.symbol}
                disabled={iconAction.busy}
                onChange={(event) => {
                  const value = event.target.value;
                  void iconAction.run(() => client.setProjectIcon(projectId, value));
                }}
              >
                {project.iconImage && (
                  <option value="" disabled>
                    Своё изображение
                  </option>
                )}
                <option value="projects">Проект</option>
                <option value="chart">График</option>
                <option value="calendar">Календарь</option>
                <option value="tasks">Задачи</option>
                <option value="image">Картина</option>
              </select>
            </Field>
            <Field label="Загрузить изображение">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={iconAction.busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void iconAction.run(() => client.setProjectIcon(projectId, file));
                }}
              />
            </Field>
            <FormError error={iconAction.error} />
          </section>
        </div>
      )}
      <section className="panel settings-panel danger-zone">
        <h2>{manage ? "Удаление проекта" : "Участие в проекте"}</h2>
        <p>
          {manage
            ? "Проект, задачи и обсуждения будут удалены. Это действие нельзя отменить."
            : "После выхода проект исчезнет из твоего пространства. История твоих комментариев сохранится."}
        </p>
        <Button variant="danger" onClick={() => setConfirm(manage ? "delete" : "leave")}>
          <Icon name={manage ? "trash" : "logout"} size={17} />
          {manage ? "Удалить проект" : "Покинуть проект"}
        </Button>
      </section>
      {column && (
        <ColumnEditor
          projectId={projectId}
          columnId={column === "new" ? undefined : column}
          onClose={() => setColumn(null)}
        />
      )}{" "}
      {confirm && (
        <ConfirmDialog
          title={confirm === "delete" ? `Удалить «${project.name}»?` : "Покинуть команду?"}
          description={
            confirm === "delete"
              ? "Все задачи, материалы и обсуждения проекта будут удалены."
              : "Твои задачи останутся в проекте без исполнителя. Сообщи команде, если их нужно передать."
          }
          challenge={confirm === "delete" ? "УДАЛИТЬ" : undefined}
          confirmLabel={confirm === "delete" ? "Удалить проект" : "Покинуть"}
          onClose={() => setConfirm("")}
          onConfirm={async () => {
            if (confirm === "delete") await client.deleteProject(projectId);
            else await client.leaveProject(projectId);
            ui.notify(confirm === "delete" ? "Проект удалён" : "Ты покинул проект");
            router.push("/projects");
          }}
        />
      )}
      {showAssignmentConfirm && (
        <ConfirmDialog
          title="Подтвердить изменения назначений?"
          hideIcon
          description="Проверь изменения перед сохранением."
          confirmLabel="Подтвердить изменения"
          onClose={() => setShowAssignmentConfirm(false)}
          onConfirm={async () => {
            await client.updateProjectAssignments(
              projectId,
              selectedLeaderId,
              selectedTeacherId,
              confirmCoordinatorDemotion,
            );

            ui.notify("Назначения проекта обновлены");
            setShowAssignmentConfirm(false);
            router.refresh();
          }}
        >
          <div className="assignment-confirm-details">
            <div className="assignment-confirm-card">
              <strong>Руководитель проекта</strong>
              <div className="assignment-confirm-comparison">
                <div>
                  <span>Сейчас</span>
                  <p>{currentLeaderName}</p>
                </div>
                <span aria-hidden="true">→</span>
                <div>
                  <span>После изменения</span>
                  <p>{selectedLeaderName}</p>
                </div>
              </div>
              <p className="muted">
                {leaderChanged ? "Назначение изменится" : "Останется без изменений"}
              </p>
            </div>

            <div className="assignment-confirm-card">
              <strong>Преподаватель</strong>
              <div className="assignment-confirm-comparison">
                <div>
                  <span>Сейчас</span>
                  <p>{currentTeacherName}</p>
                </div>
                <span aria-hidden="true">→</span>
                <div>
                  <span>После изменения</span>
                  <p>{selectedTeacherName}</p>
                </div>
              </div>
              <p className="muted">
                {teacherChanged ? "Назначение изменится" : "Останется без изменений"}
              </p>
            </div>

            <p className="muted">
              Прежние руководитель и преподаватель останутся участниками проекта.
            </p>

            {confirmCoordinatorDemotion && (
              <p>
                Внимание: роль координатора нового руководителя изменится только в этом проекте.
              </p>
            )}
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}

function InviteColleague({ projectId }: { projectId: string }) {
  const data = useReadyData();
  const [colleagues, setColleagues] = useState<
    {
      id: number;
      userId: number;
      name: string;
      username: string;
      state: string;
      pendingProjectIds: number[];
    }[]
  >([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sent, setSent] = useState<string[]>([]);
  const action = useAction();
  const ui = useUi();
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/colleagues", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok)
          throw new Error("Не удалось загрузить коллег. Можно пригласить по почте.");
        return response.json();
      })
      .then((result) => {
        setColleagues(
          result.colleagues.filter((row: { state: string }) => row.state === "accepted"),
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);
  return (
    <div className="invite-colleagues">
      <h3>Пригласить коллегу</h3>
      <Field label="Поиск коллеги">
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected("");
          }}
          placeholder="Имя или никнейм"
        />
      </Field>
      <Field label="Коллега">
        <select
          value={selected}
          onChange={(event) => setSelected(event.target.value)}
          disabled={loading}
        >
          <option value="">{loading ? "Загрузка…" : "Выбери коллегу"}</option>
          {colleagues
            .filter((row) =>
              `${row.name} ${row.username}`.toLowerCase().includes(query.toLowerCase()),
            )
            .map((row) => {
              const member = data.memberships.some(
                (m) => m.projectId === projectId && m.userId === String(row.userId),
              );
              const pending =
                sent.includes(String(row.id)) || row.pendingProjectIds.includes(Number(projectId));
              return (
                <option key={row.id} value={row.id} disabled={member || pending}>
                  {row.name} (@{row.username})
                  {member ? " · В команде" : pending ? " · Приглашён" : ""}
                </option>
              );
            })}
        </select>
      </Field>
      {!loading && !colleagues.length && (
        <p className="field-hint">
          Добавь коллег в профиле или используй приглашение по почте ниже.
        </p>
      )}
      <Button
        type="button"
        variant="secondary"
        disabled={!selected}
        loading={action.busy}
        onClick={() =>
          void action.run(
            () => client.inviteColleague(projectId, selected),
            () => {
              setSent((values) => [...values, selected]);
              setSelected("");
              ui.notify("Приглашение отправлено. Коллега увидит его в уведомлениях.");
            },
          )
        }
      >
        Пригласить коллегу
      </Button>
      <FormError error={loadError || action.error} />
      <p className="form-note">Или создай приглашение по почте</p>
    </div>
  );
}
