"use client";
import { isAssigned } from "@/lib/permissions";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useReadyData } from "@/providers/DataProvider";
import { useUi } from "@/providers/UiContext";
import { client } from "@/services/client";
import { Avatar, Button, Field, FormError, Modal, useAction } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";

import { RoleEditor } from "@/features/projects/RoleFields";
import { professions, pluralWord } from "@/lib/format";

import { EmailChangeForm } from "./EmailChangeForm";
import { ColleaguesView } from "./ColleaguesView";
import { AppearanceSettings } from "./AppearanceSettings";

export function ProfileView() {
  const data = useReadyData();
  const user = data.users.find((u) => u.id === data.sessionId)!;
  const taskCount = data.tasks.filter((t) => isAssigned(t, user.id)).length;
  const [legacyFirstName, ...legacyLastName] = user.name.split(" ");
  const [firstName, setFirstName] = useState(user.firstName ?? legacyFirstName);
  const [lastName, setLastName] = useState(user.lastName ?? legacyLastName.join(" "));
  const [editingRole, setEditingRole] = useState("");
  const [bio, setBio] = useState(user.bio);
  const action = useAction();
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const avatarAction = useAction();
  const logoutAction = useAction();
  const ui = useUi();
  const router = useRouter();
  function closeAvatar() {
    setAvatarOpen(false);
    setAvatarFile(null);
    avatarAction.setError("");
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Мой профиль</h1>
        </div>
      </div>
      {editingRole && <RoleEditor projectId={editingRole} onClose={() => setEditingRole("")} />}
      <div className="profile-layout">
        <div className="profile-panels">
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
          <section
            className="panel profile-form profile-personal"
            aria-labelledby="profile-personal-title"
          >
            <h2 id="profile-personal-title">Личная информация</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void action.run(
                  () => client.updateProfile(firstName, lastName, bio),
                  () => ui.notify("Профиль обновлён"),
                );
              }}
            >
              <div className="profile-name-fields">
                <Field label="Имя" required>
                  <input
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    autoComplete="given-name"
                    maxLength={100}
                    required
                  />
                </Field>
                <Field label="Фамилия">
                  <input
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    autoComplete="family-name"
                    maxLength={100}
                  />
                </Field>
              </div>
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
          </section>
          <section
            className="panel profile-form profile-account"
            aria-labelledby="profile-account-title"
          >
            <h2 id="profile-account-title">Данные аккаунта</h2>
            <div className="profile-avatar-control">
              <span>Аватар</span>
              <Button
                type="button"
                variant="secondary"
                aria-label="Изменить аватар"
                aria-haspopup="dialog"
                onClick={() => setAvatarOpen(true)}
              >
                Изменить
              </Button>
            </div>
            {avatarOpen && (
              <Modal title="Изменить аватар" onClose={closeAvatar} busy={avatarAction.busy}>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!avatarFile) return;
                    void avatarAction.run(
                      () => client.uploadAvatar(avatarFile),
                      () => {
                        closeAvatar();
                        ui.notify("Аватар обновлён");
                      },
                    );
                  }}
                >
                  <Field label="Выбрать файл" hint="JPEG, PNG или WebP до 3 МБ и 20 мегапикселей.">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={avatarAction.busy}
                      onChange={(event) => {
                        setAvatarFile(event.target.files?.[0] ?? null);
                        avatarAction.setError("");
                      }}
                    />
                  </Field>
                  <FormError error={avatarAction.error} />
                  <div className="form-actions">
                    {user.avatar && (
                      <Button
                        type="button"
                        variant="danger"
                        disabled={avatarAction.busy}
                        onClick={() =>
                          void avatarAction.run(
                            () => client.deleteAvatar(),
                            () => {
                              closeAvatar();
                              ui.notify("Аватар удалён");
                            },
                          )
                        }
                      >
                        Удалить аватар
                      </Button>
                    )}
                    <Button type="submit" disabled={!avatarFile} loading={avatarAction.busy}>
                      Сохранить аватар
                    </Button>
                  </div>
                </form>
              </Modal>
            )}
            <Field label="Никнейм" hint="По этому нику тебя можно найти и добавить в коллеги.">
              <input value={user.username} readOnly autoComplete="username" />
            </Field>
            <EmailChangeForm currentEmail={user.email} />
          </section>
          <section
            className="panel profile-form profile-roles-panel"
            aria-labelledby="profile-roles-title"
          >
            <h2 id="profile-roles-title">Роли в проектах</h2>
            <div className="profile-project-roles">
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
          <AppearanceSettings />
        </div>
      </div>
    </>
  );
}
