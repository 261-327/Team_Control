"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useReadyData } from "@/providers/DataProvider";
import { useUi } from "@/providers/UiContext";
import { client } from "@/services/client";
import { allowedTransitions, canManage } from "@/lib/permissions";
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
import { FilePicker } from "@/components/ui/FilePicker";
import { dateLabel } from "@/lib/format";
import { FILE_ACCEPT, fileError, formatFileSize } from "@/lib/attachments";
import { TaskClaimActions } from "./TaskClaimActions";
import { TaskAttachments } from "./TaskAttachments";
import { Deadline, StatusBadge } from "./TaskViews";

import type { Comment } from "@/types/domain";

function CommentActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  function close() {
    if (menu.current) menu.current.open = false;
    trigger.current?.focus();
  }
  return (
    <details
      ref={menu}
      name="comment-actions"
      className="comment-actions"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <summary ref={trigger} aria-label="Действия с комментарием" title="Действия с комментарием">
        <Icon name="more" size={18} />
      </summary>
      <div className="comment-action-options">
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            close();
            onEdit();
          }}
        >
          Редактировать
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            close();
            onDelete();
          }}
        >
          Удалить
        </Button>
      </div>
    </details>
  );
}

function CommentReactions({ comment }: { comment: Comment }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const action = useAction();
  const reactions = comment.reactions ?? [];
  const mine = reactions.find((r) => r.mine)?.emoji;
  function choose(emoji: string) {
    void action.run(
      () => client.reactToComment(comment.taskId, comment.id, mine === emoji ? "" : emoji),
      () => {
        if (picker.current?.contains(document.activeElement)) trigger.current?.focus();
        setOpen(false);
      },
    );
  }
  return (
    <div className="comment-reactions">
      {reactions.map((r) => (
        <button
          type="button"
          key={r.emoji}
          disabled={action.busy}
          aria-pressed={r.mine}
          onClick={() => choose(r.emoji)}
        >
          {r.emoji} {r.count}
        </button>
      ))}
      <button
        ref={trigger}
        type="button"
        className="comment-reaction-picker"
        aria-label="Выбрать эмодзи"
        title="Выбрать эмодзи"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="smile" size={18} />
      </button>
      {open && (
        <div ref={picker} role="group" aria-label="Выбери реакцию">
          {["👍", "❤️", "😂", "🎉", "👀", "😮", "😢", "🔥"].map((emoji) => (
            <button
              type="button"
              key={emoji}
              disabled={action.busy}
              aria-pressed={emoji === mine}
              onClick={() => choose(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      <FormError error={action.error} />
    </div>
  );
}

export function TaskDetailView() {
  const { projectId, taskId } = useParams<{ projectId: string; taskId: string }>();
  const data = useReadyData();
  const ui = useUi();
  const router = useRouter();
  const [tab, setTab] = useState("comments");
  const [commentFile, setCommentFile] = useState<File | null>(null);
  const [commentFileError, setCommentFileError] = useState("");
  const commentRequestId = useRef("");
  const [comment, setComment] = useState("");
  const [submittedComments, setSubmittedComments] = useState(0);
  const [result, setResult] = useState<string | null>(null);
  const [returnOpen, setReturnOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [editingComment, setEditingComment] = useState<{ id: string; original: string } | null>(
    null,
  );
  const [editText, setEditText] = useState("");
  const editAction = useAction();
  const [deletingComment, setDeletingComment] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const action = useAction();
  const commentsAction = useAction();
  const task = data.tasks.find((t) => t.id === taskId && t.projectId === projectId);
  const project = data.projects.find((p) => p.id === projectId);
  if (!task || !project)
    return (
      <EmptyState
        icon="lock"
        title="Задача недоступна"
        description="Проверь ссылку или попроси руководителя добавить тебя в команду."
        action={
          <Link href="/projects" className="btn btn-secondary">
            К моим проектам
          </Link>
        }
      />
    );
  const assignee = data.users.find((u) => u.id === task.assigneeId);
  const creator = data.users.find((u) => u.id === task.createdBy);
  const manage = canManage(data, projectId);
  const transitions = allowedTransitions(data, task);
  const comments = data.comments.filter((c) => c.taskId === task.id);
  const history = data.events.filter((e) => e.taskId === task.id);
  return (
    <div className="task-detail-page">
      <Link href={`/projects/${projectId}`} className="back-link">
        <Icon name="back" size={17} />К задачам проекта
      </Link>
      <div className="task-detail-heading">
        <div>
          <span className="eyebrow">ЗАДАЧА · SIP-{task.id.slice(0, 4).toUpperCase()}</span>
          <h1>{task.title}</h1>
          <div className="task-title-meta">
            <StatusBadge status={task.status} projectId={projectId} />
            {task.tag && <span className="tag">{task.tag}</span>}
            <span>Создана {dateLabel(task.createdAt)}</span>
          </div>
        </div>
        {manage && (
          <div className="button-wrap">
            <Button variant="secondary" onClick={() => ui.openTask(projectId, task)}>
              <Icon name="edit" size={16} />
              Редактировать
            </Button>
            <IconButton icon="trash" label="Удалить задачу" onClick={() => setDeleting(true)} />
          </div>
        )}
      </div>
      <TaskClaimActions task={task} />
      <div className="task-detail-grid">
        <div>
          {(transitions.length > 0 ||
            task.resultUrl ||
            task.submittedAt ||
            task.status === "done") && (
            <section className="panel task-result">
              <div className="section-heading">
                <h2>
                  {task.status === "done"
                    ? "Результат принят"
                    : task.status === "in_review"
                      ? "Результат на проверке"
                      : "Следующий шаг"}
                </h2>
                <Icon name={task.status === "done" ? "checkCircle" : "flag"} size={20} />
              </div>
              {task.resultUrl && ["in_review", "done"].includes(task.status) && (
                <a
                  className="result-link"
                  href={task.resultUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span>
                    <Icon name="link" size={18} />
                    {task.resultUrl}
                  </span>
                  <Icon name="upRight" size={17} />
                </a>
              )}
              {(task.submittedAt || task.acceptedAt) && (
                <p className="field-hint">
                  {[
                    task.submittedAt ? `Отправлено ${dateLabel(task.submittedAt, true)} МСК` : "",
                    task.acceptedAt ? `Принято ${dateLabel(task.acceptedAt, true)} МСК` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              {transitions.includes("in_review") && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void action.run(
                      () => client.transitionTask(task.id, "in_review", result ?? task.resultUrl),
                      () => {
                        setResult(null);
                        ui.notify("Результат отправлен на проверку");
                      },
                    );
                  }}
                >
                  <p className="muted">
                    Готово? Поделись результатом и передай задачу руководителю.
                  </p>
                  <Field
                    label="Ссылка на результат"
                    hint="Необязательно. Подойдут GitHub, Figma или документ"
                  >
                    <input
                      type="url"
                      placeholder="https://…"
                      value={result ?? task.resultUrl}
                      onChange={(e) => setResult(e.target.value)}
                    />
                  </Field>
                  <FormError error={action.error} />
                  <Button loading={action.busy}>
                    <Icon name="send" size={16} />
                    Отправить на проверку
                  </Button>
                </form>
              )}
              {transitions.includes("in_progress") && task.status === "todo" && (
                <>
                  <FormError error={action.error} />
                  <Button
                    loading={action.busy}
                    onClick={() =>
                      void action.run(
                        () => client.transitionTask(task.id, "in_progress"),
                        () => ui.notify("Задача в работе"),
                      )
                    }
                  >
                    <Icon name="progress" size={16} />
                    Начать работу
                  </Button>
                </>
              )}
              {transitions.includes("done") && (
                <>
                  <p className="muted">
                    Проверь результат по критериям задачи. Если нужны правки, укажи, что доработать.
                  </p>
                  <FormError error={action.error} />
                  <div className="button-wrap">
                    <Button
                      loading={action.busy}
                      onClick={() =>
                        void action.run(
                          () => client.transitionTask(task.id, "done"),
                          () => ui.notify("Результат принят"),
                        )
                      }
                    >
                      <Icon name="check" size={17} />
                      Принять результат
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={action.busy}
                      onClick={() => setReturnOpen(true)}
                    >
                      Вернуть на доработку
                    </Button>
                  </div>
                </>
              )}
            </section>
          )}
          <section className="panel detail-description">
            <h2>О задаче</h2>
            <TaskDescription
              key={task.id}
              text={task.description || "Описание пока не добавлено."}
            />
          </section>
          <TaskAttachments projectId={projectId} taskId={taskId} />
          <section className="panel discussion-panel">
            <div className="tabs">
              <button
                className={tab === "comments" ? "active" : ""}
                onClick={() => setTab("comments")}
              >
                Обсуждение <span className="count-pill">{comments.length}</span>
              </button>
              <button
                className={tab === "history" ? "active" : ""}
                onClick={() => setTab("history")}
              >
                История <span className="count-pill">{history.length}</span>
              </button>
            </div>
            {tab === "comments" ? (
              <>
                <DiscussionList
                  key={task.id}
                  taskId={task.id}
                  lastCommentId={comments.at(-1)?.id}
                  submittedComments={submittedComments}
                >
                  {comments.length ? (
                    comments.map((c) => {
                      const user = data.users.find((u) => u.id === c.userId);
                      return (
                        <article className="comment" key={c.id}>
                          <Avatar user={user} />
                          <div>
                            <header>
                              <strong>{user?.name || "Бывший участник"}</strong>
                              <time>{dateLabel(c.createdAt, true)} МСК</time>
                              {c.userId === data.sessionId && (
                                <CommentActions
                                  onEdit={() => {
                                    setEditingComment({ id: c.id, original: c.text });
                                    setEditText(c.text);
                                  }}
                                  onDelete={() => setDeletingComment(c.id)}
                                />
                              )}
                            </header>
                            <p className="pre-wrap">{c.text}</p>
                            <CommentReactions comment={c} />
                            {c.editedAt && (
                              <small className="muted">
                                Изменено · {dateLabel(c.editedAt, true)} МСК
                              </small>
                            )}
                            {c.attachments?.map((file) => (
                              <a key={file.id} href={file.downloadUrl}>
                                <Icon name="paperclip" size={16} /> {file.fileName} ·{" "}
                                {formatFileSize(file.fileSize)}
                              </a>
                            ))}
                          </div>
                        </article>
                      );
                    })
                  ) : (
                    <div className="discussion-empty">
                      <Icon name="message" size={25} />
                      <p>Комментариев пока нет.</p>
                    </div>
                  )}
                </DiscussionList>
                <form
                  className="comment-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void commentsAction.run(
                      () => {
                        if (!commentRequestId.current)
                          commentRequestId.current = crypto.randomUUID();
                        return commentFile
                          ? client.addCommentFile(
                              task.id,
                              comment,
                              commentFile,
                              commentRequestId.current,
                            )
                          : client.addComment(task.id, comment);
                      },
                      () => {
                        setComment("");
                        setCommentFile(null);
                        commentRequestId.current = "";
                        setSubmittedComments((count) => count + 1);
                        ui.notify("Комментарий добавлен");
                      },
                    );
                  }}
                >
                  <label className="sr-only" htmlFor="comment">
                    Твой комментарий
                  </label>
                  <textarea
                    id="comment"
                    placeholder="Обсудить задачу с командой…"
                    rows={3}
                    maxLength={2000}
                    value={comment}
                    onChange={(e) => {
                      setComment(e.target.value);
                      commentRequestId.current = "";
                    }}
                    disabled={commentsAction.busy}
                  />
                  <div className="comment-file-picker">
                    Прикрепить файл к комментарию (до 3 МБ)
                    <FilePicker
                      mode="compact"
                      label="Выбрать файл"
                      aria-label="Прикрепить файл к комментарию (до 3 МБ)"
                      accept={FILE_ACCEPT}
                      disabled={commentsAction.busy}
                      onFile={(file) => {
                        const error = fileError(file);
                        setCommentFileError(error);
                        if (!error) {
                          setCommentFile(file);
                          commentRequestId.current = "";
                        }
                      }}
                    />
                  </div>
                  {commentFileError && <p role="alert">{commentFileError}</p>}
                  {commentFile && (
                    <div>
                      <span>
                        {commentFile.name} · {formatFileSize(commentFile.size)}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          const url = URL.createObjectURL(
                            new Blob([commentFile], {
                              type:
                                (
                                  {
                                    png: "image/png",
                                    jpg: "image/jpeg",
                                    jpeg: "image/jpeg",
                                    pdf: "application/pdf",
                                    txt: "text/plain",
                                    md: "text/plain",
                                    csv: "text/plain",
                                  } as Record<string, string>
                                )[commentFile.name.split(".").pop()?.toLowerCase() || ""] ||
                                "application/octet-stream",
                            }),
                          );
                          window.open(url, "_blank", "noopener,noreferrer");
                          setTimeout(() => URL.revokeObjectURL(url), 60000);
                        }}
                      >
                        Просмотреть вложение
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={commentsAction.busy}
                        onClick={() => {
                          setCommentFile(null);
                          commentRequestId.current = "";
                        }}
                      >
                        Убрать вложение
                      </Button>
                    </div>
                  )}
                  <div>
                    <span>{comment.length}/2000 · МСК</span>
                    <Button loading={commentsAction.busy} disabled={!comment.trim()}>
                      <Icon name="send" size={15} />
                      Отправить
                    </Button>
                  </div>
                  <FormError error={commentsAction.error} />
                </form>
              </>
            ) : (
              <div className="history-list" role="region" aria-label="История задачи" tabIndex={0}>
                {history.map((event) => (
                  <div key={event.id}>
                    <span className="history-dot" />
                    <div>
                      <p>
                        <strong>
                          {data.users.find((u) => u.id === event.userId)?.name || "Бывший участник"}
                        </strong>{" "}
                        {event.text}
                      </p>
                      <time>{dateLabel(event.createdAt, true)} МСК</time>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
        <aside className="task-detail-aside">
          <section className="panel task-properties">
            <h2>Детали задачи</h2>
            <dl>
              <div>
                <dt>Исполнитель</dt>
                <dd>
                  <Avatar user={assignee} size="xs" />
                  <span>{assignee?.name || "Нужно назначить"}</span>
                </dd>
              </div>
              <div>
                <dt>Срок выполнения</dt>
                <dd>
                  <Deadline task={task} />
                </dd>
                <dd className="exact-deadline">{dateLabel(task.deadlineAt, true)} МСК</dd>
              </div>
              <div>
                <dt>Проект</dt>
                <dd>
                  <Link href={`/projects/${projectId}`}>
                    <span className={`project-dot ${project.color}`} />
                    <span>{project.name}</span>
                  </Link>
                </dd>
              </div>
              <div>
                <dt>Автор</dt>
                <dd>
                  <Avatar user={creator} size="xs" />
                  <span>{creator?.name || "Бывший участник"}</span>
                </dd>
              </div>
              {task.tag && (
                <div>
                  <dt>Направление</dt>
                  <dd>
                    <span className="tag">{task.tag}</span>
                  </dd>
                </div>
              )}
            </dl>
          </section>
          <button
            className="task-ai-hint"
            onClick={() => ui.openAssistant(`Разбей на шаги задачу «${task.title}»`)}
          >
            <span>
              <Icon name="sparkles" size={23} />
            </span>
            <strong>Помощник по задаче</strong>
            <span className="text-link">
              Спросить Сипи AI
              <Icon name="arrow" size={15} />
            </span>
          </button>
        </aside>
      </div>
      {returnOpen && (
        <Modal
          title="Вернуть на доработку"
          description="Помоги исполнителю понять, что нужно улучшить"
          onClose={() => setReturnOpen(false)}
          busy={action.busy}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void action.run(
                () => client.transitionTask(task.id, "in_progress", "", reason),
                () => {
                  setReturnOpen(false);
                  setReason("");
                  ui.notify("Задача возвращена в работу");
                },
              );
            }}
          >
            <Field label="Что нужно доработать?" required>
              <textarea
                autoFocus
                rows={5}
                maxLength={2000}
                placeholder="Опиши конкретные замечания…"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
              />
            </Field>
            <FormError error={action.error} />
            <div className="form-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setReturnOpen(false)}
                disabled={action.busy}
              >
                Отмена
              </Button>
              <Button loading={action.busy} disabled={!reason.trim()}>
                Вернуть в работу
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {editingComment && (
        <Modal
          title="Редактировать комментарий"
          onClose={() => setEditingComment(null)}
          busy={editAction.busy}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void editAction.run(async () => {
                await client.editComment(
                  task.id,
                  editingComment.id,
                  editText,
                  editingComment.original,
                );
                setEditingComment(null);
                ui.notify("Комментарий изменён");
              });
            }}
          >
            <Field label="Текст комментария" required>
              <textarea
                value={editText}
                onChange={(event) => setEditText(event.target.value)}
                maxLength={2000}
                required
                disabled={editAction.busy}
              />
            </Field>
            <p className="muted">Прикреплённый файл сохранится.</p>
            <FormError error={editAction.error} />
            <div className="form-actions">
              <Button
                type="button"
                variant="secondary"
                disabled={editAction.busy}
                onClick={() => setEditingComment(null)}
              >
                Отмена
              </Button>
              <Button loading={editAction.busy} disabled={!editText.trim()}>
                Сохранить комментарий
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {deletingComment && (
        <ConfirmDialog
          title="Удалить свой комментарий?"
          description="Комментарий и связанные уведомления будут удалены. Восстановить его нельзя."
          onClose={() => setDeletingComment(null)}
          onConfirm={async () => {
            await client.deleteComment(task.id, deletingComment);
            setDeletingComment(null);
            ui.notify("Комментарий удалён");
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Удалить задачу?"
          description={`«${task.title}» и её обсуждение будут удалены из проекта.`}
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            await client.deleteTask(task.id);
            ui.notify("Задача удалена");
            router.push(`/projects/${projectId}`);
          }}
        />
      )}
    </div>
  );
}

function DiscussionList({
  children,
  taskId,
  lastCommentId,
  submittedComments,
}: {
  children: ReactNode;
  taskId: string;
  lastCommentId?: string;
  submittedComments: number;
}) {
  const list = useRef<HTMLDivElement>(null);
  const readMarker = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const lastSubmission = useRef(submittedComments);
  const lastRead = useRef("");
  const markRead = useCallback(() => {
    if (
      !lastCommentId ||
      lastRead.current === lastCommentId ||
      document.visibilityState !== "visible" ||
      !followLatest.current
    )
      return;
    const marker = readMarker.current?.getBoundingClientRect();
    const region = list.current?.getBoundingClientRect();
    if (
      !marker ||
      !region ||
      marker.top < Math.max(0, region.top) ||
      marker.bottom > Math.min(window.innerHeight, region.bottom)
    )
      return;
    lastRead.current = lastCommentId;
    void client.readComments(taskId, lastCommentId).catch(() => {
      lastRead.current = "";
    });
  }, [lastCommentId, taskId]);
  useEffect(() => {
    const node = list.current;
    const ownMessage = lastSubmission.current !== submittedComments;
    lastSubmission.current = submittedComments;
    // Keep the reader's position when they scroll up through older messages.
    if (node && (followLatest.current || ownMessage)) {
      node.scrollTop = node.scrollHeight;
      followLatest.current = true;
    }
  }, [lastCommentId, submittedComments]);
  useEffect(() => {
    const observer = new IntersectionObserver(markRead, { threshold: 1 });
    if (readMarker.current) observer.observe(readMarker.current);
    markRead();
    document.addEventListener("visibilitychange", markRead);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", markRead);
    };
  }, [markRead]);
  return (
    <div
      className="comments-list"
      ref={list}
      role="region"
      aria-label="Сообщения задачи"
      tabIndex={0}
      onScroll={(event) => {
        const node = event.currentTarget;
        followLatest.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
        markRead();
      }}
    >
      {children}
      <div ref={readMarker} className="comments-read-marker" aria-hidden="true" />
    </div>
  );
}

function TaskDescription({ text }: { text: string }) {
  const descriptionId = useId();
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const node = paragraph.current;
    if (!node) return;
    const measure = () => setOverflows(node.scrollHeight > 192);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, [text]);
  return (
    <div className="task-description-content">
      <p
        id={descriptionId}
        ref={paragraph}
        className={`pre-wrap task-description-text ${expanded ? "expanded" : "collapsed"}`}
      >
        {text}
      </p>
      {overflows && (
        <Button
          type="button"
          variant="ghost"
          aria-expanded={expanded}
          aria-controls={descriptionId}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Свернуть" : "Показать полностью"}
        </Button>
      )}
    </div>
  );
}
