"use client";
import { useInterfacePreference, useRailActions } from "@/lib/use-preference";
import { isAssigned } from "@/lib/permissions";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useReadyData } from "@/providers/DataProvider";
import { useTheme } from "@/providers/ThemeProvider";
import { useUi } from "@/providers/UiContext";
import { client } from "@/services/client";
import { Avatar, Button, Field, FormError, useAction } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";

import { RoleEditor } from "@/features/projects/RoleFields";
import { professions, pluralWord } from "@/lib/format";

import { EmailChangeForm } from "./EmailChangeForm";
import { ColleaguesView } from "./ColleaguesView";

export function ProfileView() {
  const [railActions, setRailActions] = useRailActions();
  const [sidebar, setSidebar] = useInterfacePreference("sidebar");
  const [rounded, setRounded] = useInterfacePreference("rounded");
  const [compact, setCompact] = useInterfacePreference("compact");
  const data = useReadyData();
  const user = data.users.find((u) => u.id === data.sessionId)!;
  const taskCount = data.tasks.filter((t) => isAssigned(t, user.id)).length;
  const [name, setName] = useState(user.name);
  const [editingRole, setEditingRole] = useState("");
  const [bio, setBio] = useState(user.bio);
  const action = useAction();
  const logoutAction = useAction();
  const ui = useUi();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Мой профиль</h1>
        </div>
      </div>
      {editingRole && <RoleEditor projectId={editingRole} onClose={() => setEditingRole("")} />}
      <div className="profile-grid">
        <div className="profile-sidebar">
          <section className="panel profile-summary">
            <div className="profile-cover" aria-hidden="true" />
            <Avatar user={user} size="lg" />
            <h2>{user.name}</h2>
            <p className="profile-username">@{user.username}</p>
            <p>{user.email}</p>
            <span className="role-badge role-member">
              {user.kind === "teacher"
                ? "Преподаватель"
                : user.kind === "staff"
                  ? "Координатор"
                  : "Студент"}
            </span>
            <div className="profile-stat">
              <div>
                <strong>{data.projects.length}</strong>
                <span>{pluralWord(data.projects.length, ["проект", "проекта", "проектов"])}</span>
              </div>
              <div>
                <strong>{taskCount}</strong>
                <span>{pluralWord(taskCount)}</span>
              </div>
            </div>
            <Button
              variant="ghost"
              loading={logoutAction.busy}
              onClick={() =>
                void logoutAction.run(
                  () => client.logout(),
                  () => router.push("/login"),
                )
              }
            >
              <Icon name="logout" size={17} />
              Выйти из аккаунта
            </Button>
            <FormError error={logoutAction.error} />
          </section>
          <ColleaguesView />
        </div>
        <section className="panel profile-form">
          <h2>Личная информация</h2>
          <section
            id="appearance"
            className="profile-theme-settings"
            aria-labelledby="profile-theme-heading"
          >
            <div>
              <h3 id="profile-theme-heading">Оформление</h3>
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
          </section>
          <EmailChangeForm />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void action.run(
                () => client.updateProfile(name, bio),
                () => ui.notify("Профиль обновлён"),
              );
            }}
          >
            <Field label="Имя и фамилия" required>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                required
              />
            </Field>
            <Field label="Никнейм" hint="По этому нику тебя можно найти и добавить в коллеги.">
              <input value={user.username} readOnly autoComplete="username" />
            </Field>
            <Field
              label="Электронная почта"
              hint="Новый адрес станет действующим после подтверждения"
            >
              <input type="email" value={user.email} readOnly />
            </Field>
            <Field label="О себе" hint={`${bio.length}/500 символов`}>
              <textarea
                rows={5}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={500}
                placeholder="Чем увлекаешься? Что любишь делать в команде?"
              />
            </Field>
            <FormError error={action.error} />
            <div className="form-actions">
              <Button loading={action.busy}>
                <Icon name="check" size={17} />
                Сохранить изменения
              </Button>
            </div>
          </form>
          <div className="profile-project-roles">
            <h3>Роли в проектах</h3>
            {data.memberships
              .filter((m) => m.userId === user.id)
              .map((m) => (
                <div className="profile-role-row" key={m.projectId}>
                  <Link href={`/projects/${m.projectId}`}>
                    <strong>{data.projects.find((p) => p.id === m.projectId)?.name}</strong>
                  </Link>
                  <div className="profile-role-meta">
                    <span>
                      Профессия:{" "}
                      {m.profession === "other" ? m.customRole : professions[m.profession]}
                      {m.profession === "developer" && m.specialization
                        ? ` · ${{ ios: "iOS", android: "Android", frontend: "Фронтенд", backend: "Бэкенд" }[m.specialization] || m.specialization}`
                        : ""}
                    </span>
                    <span>
                      Права:{" "}
                      {m.role === "leader"
                        ? "Руководитель"
                        : m.role === "teacher"
                          ? "Преподаватель"
                          : "Участник"}
                    </span>
                  </div>
                  <Button variant="secondary" onClick={() => setEditingRole(m.projectId)}>
                    Изменить роль
                  </Button>
                </div>
              ))}
            {!data.memberships.some((m) => m.userId === user.id) && (
              <p className="muted">Здесь появятся роли после присоединения к проекту.</p>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
