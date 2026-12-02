"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useReadyData } from "@/providers/DataProvider";
import { client } from "@/services/client";
import { canManage } from "@/lib/permissions";
import { fromInputDate, toInputDate } from "@/lib/format";
import { Button, ConfirmDialog, Field, FormError, Modal, useAction } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { FILE_ACCEPT, FILE_FORMATS, fileError, formatFileSize } from "@/lib/attachments";
import type {
  AssistantAttachment,
  AssistantDraft,
  AssistantHistory,
  AssistantMode,
  AssistantTurn,
} from "@/types/domain";

const modes: { id: AssistantMode; label: string; icon: string }[] = [
  { id: "chat", label: "Помощник", icon: "sparkles" },
  { id: "tasks", label: "Черновик задач", icon: "tasks" },
  { id: "logo", label: "Логотип", icon: "image" },
];
const inFlight = (turn: AssistantTurn) => ["queued", "running"].includes(turn.status);

function ResizeHandle({ horizontal }: { horizontal?: boolean }) {
  const start = useRef<{ coordinate: number; size: number } | null>(null);
  const label = horizontal ? "Ширина панели" : "Высота области ввода";
  const target = (element: HTMLElement) =>
    horizontal
      ? element.closest<HTMLElement>(".sheet")!
      : (element.nextElementSibling as HTMLElement);
  const size = (element: HTMLElement) => (horizontal ? element.offsetWidth : element.offsetHeight);
  const resize = (element: HTMLElement, value: number) => {
    const maximum = horizontal ? window.innerWidth : element.parentElement!.clientHeight * 0.65;
    element.style.setProperty(
      horizontal ? "--ai-width" : "--ai-height",
      Math.min(maximum, Math.max(horizontal ? 320 : 100, value)) + "px",
    );
  };
  return (
    <button
      type="button"
      className={horizontal ? "ai-width-handle" : "ai-height-handle"}
      aria-label={label}
      title={label + " · потяните или используйте стрелки"}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        start.current = {
          coordinate: horizontal ? e.clientX : e.clientY,
          size: size(target(e.currentTarget)),
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (start.current)
          resize(
            target(e.currentTarget),
            start.current.size + start.current.coordinate - (horizontal ? e.clientX : e.clientY),
          );
      }}
      onLostPointerCapture={() => {
        start.current = null;
      }}
      onKeyDown={(e) => {
        const direction = horizontal ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
        if (!direction.includes(e.key)) return;
        e.preventDefault();
        const element = target(e.currentTarget);
        resize(element, size(element) + (e.key === direction[0] ? 24 : -24));
      }}
    />
  );
}

export function AssistantPanel({
  projectId,
  initialMessage,
  initialMode,
  initialAttachmentId,
  onClose,
}: {
  projectId?: string;
  initialMessage?: string;
  initialMode?: AssistantMode;
  initialAttachmentId?: string;
  onClose: () => void;
}) {
  const data = useReadyData();
  const [selectedId, setSelectedId] = useState(projectId || "");
  const accessKey = data.projects
    .map((project) => project.id)
    .sort()
    .join(",");
  const unavailable = !!selectedId && !data.projects.some((project) => project.id === selectedId);
  return (
    <Modal
      title="Сипи AI"
      description="Помощник по твоим проектам"
      onClose={onClose}
      sheet
      focusSelector="#assistant-message"
    >
      <ResizeHandle horizontal />
      {unavailable ? (
        <div role="status">
          <p>Доступ к проекту изменился. Выбери другой контекст помощника.</p>
          <Button variant="secondary" onClick={() => setSelectedId("")}>
            Мои проекты
          </Button>
        </div>
      ) : (
        <AssistantChat
          key={`${data.sessionId}:${selectedId}:${accessKey}`}
          projectId={selectedId}
          initialMessage={initialMessage}
          initialMode={initialMode}
          initialAttachmentId={initialAttachmentId}
          onProjectChange={setSelectedId}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

function AssistantChat({
  projectId,
  initialMessage,
  initialMode,
  initialAttachmentId,
  onProjectChange,
  onClose,
}: {
  projectId: string;
  initialMessage?: string;
  initialMode?: AssistantMode;
  initialAttachmentId?: string;
  onProjectChange: (id: string) => void;
  onClose: () => void;
}) {
  const data = useReadyData();
  const [helpOpen, setHelpOpen] = useState(false);
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [capabilities, setCapabilities] = useState<AssistantHistory["capabilities"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [pollError, setPollError] = useState("");
  const [mode, setMode] = useState<AssistantMode>(initialMode || "chat");
  const [message, setMessage] = useState("");
  const [promptHint, setPromptHint] = useState(initialMessage || "");
  const [files, setFiles] = useState<AssistantAttachment[]>([]);
  const [uploading, setUploading] = useState<{ name: string; percent: number } | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const uploadController = useRef<AbortController | null>(null);
  const [deletingMessage, setDeletingMessage] = useState<string | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const action = useAction();
  const cancellation = useAction();
  const [sending, setSending] = useState<{
    id: string;
    message: string;
    mode: AssistantMode;
    status: "running";
    attachments: AssistantAttachment[];
  } | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const retryConnection = useRef<HTMLButtonElement>(null);
  const request = useRef<{
    id: string;
    text: string;
    mode: AssistantMode;
    attachmentIds: string[];
    controller: AbortController;
    cancelled: AssistantTurn | null;
  } | null>(null);
  const pending = turns.find(inFlight);
  const pendingId = pending?.id;
  const processing = pending || sending;
  const busy = action.busy || cancellation.busy || !!pending || !!uploading;
  const ready = mode === "logo" ? capabilities?.imagesReady : capabilities?.chatReady;
  const updateTurn = useCallback((turn: AssistantTurn) => {
    setTurns((old) =>
      old.some((t) => t.id === turn.id)
        ? old.map((t) => (t.id === turn.id ? turn : t))
        : [...old, turn],
    );
  }, []);

  useEffect(() => {
    let active = true;
    client
      .assistantHistory(projectId || undefined)
      .then((history) => {
        if (!active) return;
        setTurns(history.turns);
        setFiles(
          (history.pendingAttachments || []).filter(
            (file) => !initialAttachmentId || file.id === initialAttachmentId,
          ),
        );
        setCapabilities(history.capabilities);
        setLoadError("");
      })
      .catch((error: Error) => {
        if (active) setLoadError(error.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, reload, initialAttachmentId]);

  useEffect(() => {
    if (!pendingId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const turn = await client.assistantTurn(pendingId);
        if (!active) return;
        updateTurn(turn);
        setPollError("");
        if (!inFlight(turn)) return;
      } catch (error) {
        if (!active) return;
        setPollError(error instanceof Error ? error.message : "Не удалось получить ответ.");
      }
      if (active) timer = setTimeout(poll, 2000);
    };
    timer = setTimeout(poll, 800);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [pendingId, updateTurn]); // Only the job identity controls polling.

  const last = turns.at(-1);
  useEffect(() => {
    if (!loading) (textarea.current ?? retryConnection.current)?.focus({ preventScroll: true });
  }, [loading]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "instant", block: "end" });
  }, [turns.length, last?.status, sending?.id]);

  useEffect(() => () => uploadController.current?.abort(), []);

  const upload = async (file: File) => {
    if (busy || files.length >= 3) return;
    const validation = fileError(file);
    if (validation) {
      setUploadError(validation);
      return;
    }
    setUploading({ name: file.name, percent: 0 });
    setUploadError("");
    setFailedFile(null);
    const controller = new AbortController();
    uploadController.current = controller;
    try {
      const item = await client.uploadAssistantAttachment(
        file,
        projectId || undefined,
        (percent) => setUploading({ name: file.name, percent }),
        controller.signal,
      );
      setFiles((previous) =>
        previous.some((entry) => entry.id === item.id) ? previous : [...previous, item],
      );
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setUploadError(error instanceof Error ? error.message : "Не удалось прикрепить файл.");
        setFailedFile(file);
      }
    } finally {
      setUploading(null);
      uploadController.current = null;
    }
  };

  const removeFile = (file: AssistantAttachment) => {
    void action.run(async () => {
      await client.deleteAssistantAttachment(file.id);
      setFiles((previous) => previous.filter((entry) => entry.id !== file.id));
    });
  };

  const send = (text: string, chosenMode = mode) => {
    const currentText = text.trim() || (files.length ? "Разбери прикреплённые файлы." : "");
    if (!currentText || busy || loading) return;
    const attachmentIds = files.map((file) => file.id);
    const previous = request.current;
    const current = {
      id:
        previous?.text === currentText &&
        previous.mode === chosenMode &&
        previous.attachmentIds.join() === attachmentIds.join()
          ? previous.id
          : crypto.randomUUID(),
      text: currentText,
      attachmentIds,
      mode: chosenMode,
      controller: new AbortController(),
      cancelled: null as AssistantTurn | null,
    };
    request.current = current;
    setSending({
      id: current.id,
      message: current.text,
      mode: chosenMode,
      status: "running",
      attachments: files,
    });
    cancellation.setError("");
    void action.run(
      async () => {
        try {
          return await client.askAssistant(
            current.text,
            chosenMode,
            current.id,
            projectId || undefined,
            current.controller.signal,
            current.attachmentIds,
          );
        } catch (error) {
          if (current.cancelled) return current.cancelled;
          throw error;
        } finally {
          setSending(null);
        }
      },
      (turn) => {
        updateTurn(turn);
        request.current = null;
        setMessage("");
        setFiles([]);
        textarea.current?.focus();
      },
    );
  };

  return (
    <>
      <div className="assistant-toolbar">
        <label htmlFor="assistant-project">Контекст</label>
        <select
          id="assistant-project"
          value={projectId}
          disabled={busy}
          onChange={(e) => onProjectChange(e.target.value)}
        >
          <option value="">Все мои проекты</option>
          {data.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="icon-button"
          aria-label="Очистить историю помощника"
          title="Очистить переписку в выбранном контексте"
          disabled={busy || (!turns.length && !files.length)}
          onClick={() => setClearOpen(true)}
        >
          <Icon name="trash" size={17} />
        </button>
      </div>
      <div className="assistant-messages" aria-busy={loading}>
        <FormError error={loadError} />
        {loadError && (
          <Button variant="secondary" onClick={() => setReload((n) => n + 1)}>
            Повторить подключение
          </Button>
        )}
        {loading && <p role="status">Загружаем переписку…</p>}
        {!loading && !loadError && !turns.length && !sending && (
          <div className="assistant-welcome">
            <span className="assistant-orb">
              <Icon name="sparkles" size={28} />
            </span>
            <h3>С чего начнём?</h3>
            <p>
              Могу создать проект, добавить задачи на доску или разобраться в том, что уже есть.
            </p>
            <div className="assistant-prompts">
              {[
                {
                  title: "Что осталось до сдачи?",
                  mode: "chat" as const,
                  icon: "calendar",
                  text: "Что осталось сделать по проекту? Покажи ближайшие сроки и задачи, которым нужно внимание.",
                },
                {
                  title: projectId ? "Добавить задачи на доску" : "Начать новый проект",
                  mode: "chat" as const,
                  icon: "plus",
                  text: projectId
                    ? "Создай 5 задач по описанию проекта."
                    : "Создай проект «Название» — здесь опиши идею. Добавь 5 задач для начала работы.",
                },
                {
                  title: "Идея для логотипа",
                  mode: "logo" as const,
                  icon: "image",
                  text: "Придумай и нарисуй простой логотип по описанию проекта: лаконичный знак, чистый фон, без надписей.",
                },
              ].map((p) => (
                <button
                  key={p.title}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMode(p.mode);
                    setPromptHint(p.text);
                    textarea.current?.focus();
                  }}
                >
                  <span>
                    <Icon name={p.icon} size={19} />
                  </span>
                  {p.title}
                  <Icon name="arrow" size={15} />
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((turn) => (
          <div className="assistant-turn" key={turn.id}>
            <article className="chat-message chat-user">
              <p className="pre-wrap">{turn.message}</p>
              <AttachedFiles files={turn.attachments || []} />
              {!inFlight(turn) && (
                <Button type="button" variant="ghost" onClick={() => setDeletingMessage(turn.id)}>
                  Удалить сообщение и ответ
                </Button>
              )}
            </article>
            {turn.status === "succeeded" && (
              <article className="chat-message chat-assistant">
                <div className="chat-author">
                  <span>
                    <Icon name="sparkles" size={15} />
                  </span>
                  <strong>Сипи AI</strong>
                </div>
                <p className="pre-wrap">{turn.reply.text}</p>
                {turn.reply.readOnly && (
                  <p className="assistant-action-summary">Данные проекта не изменены.</p>
                )}
                {turn.reply.created && (
                  <div
                    className="assistant-receipt"
                    aria-label="Результат создания"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="assistant-receipt-heading">
                      <span>
                        <Icon name="checkCircle" size={20} />
                      </span>
                      <div>
                        <strong>{turn.reply.created.projectName}</strong>
                        <p>
                          {turn.reply.created.kind === "create_project"
                            ? "Проект создан"
                            : "Задачи на доске"}
                        </p>
                      </div>
                    </div>
                    {!!turn.reply.created.tasks.length && (
                      <ul>
                        {turn.reply.created.tasks.map((task) => (
                          <li key={task.id}>
                            <Link href={task.href} onClick={onClose}>
                              <Icon name="circle" size={16} />
                              <span>{task.title}</span>
                              <Icon name="upRight" size={14} />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Link
                      className="btn btn-secondary"
                      href={turn.reply.created.href}
                      onClick={onClose}
                    >
                      Открыть проект <Icon name="arrow" size={16} />
                    </Link>
                  </div>
                )}
                {!!turn.reply.sources?.length && (
                  <div className="assistant-sources" aria-label="Источники ответа">
                    {turn.reply.sources.map((source, i) => (
                      <Link key={`${source.href}:${i}`} href={source.href} onClick={onClose}>
                        <Icon name="upRight" size={14} />
                        {source.title}
                      </Link>
                    ))}
                  </div>
                )}
                {!!turn.reply.drafts?.length && (
                  <DraftPlan
                    turn={turn}
                    projectId={projectId}
                    onSaved={updateTurn}
                    onClose={onClose}
                  />
                )}
                {turn.reply.imageUrl && (
                  <figure className="assistant-generated-image">
                    <Image
                      src={turn.reply.imageUrl}
                      alt="Концепт логотипа по описанию проекта"
                      width={512}
                      height={512}
                      unoptimized
                    />
                    <figcaption>Концепт логотипа</figcaption>
                    <a
                      className="button button-secondary"
                      href={turn.reply.imageUrl}
                      download={`sipi-logo-${turn.id}.png`}
                    >
                      Скачать PNG
                    </a>
                  </figure>
                )}
              </article>
            )}
            {turn.status === "failed" && (
              <div className="assistant-turn-error" role="alert">
                <p>{turn.error}</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMode(turn.mode);
                    setMessage(turn.message);
                    setFiles(turn.attachments || []);
                    textarea.current?.focus();
                  }}
                >
                  Повторить запрос
                </button>
              </div>
            )}
            {turn.status === "cancelled" && (
              <p className="assistant-turn-cancelled">Запрос отменён.</p>
            )}
          </div>
        ))}
        {sending && !turns.some((turn) => turn.id === sending.id) && (
          <article className="chat-message chat-user">
            <p className="pre-wrap">{sending.message}</p>
            <AttachedFiles files={sending.attachments} />
          </article>
        )}
        {processing && (
          <div className="assistant-pending" role="status">
            <div className="assistant-thinking">
              <span>
                <Icon name="sparkles" size={16} />
              </span>
              <i />
              <i />
              <i />
              <span>
                {cancellation.busy
                  ? "Отменяем запрос…"
                  : processing.status === "queued"
                    ? "Запрос в очереди…"
                    : processing.mode === "logo"
                      ? "Рисуем концепт…"
                      : "Готовим ответ…"}
              </span>
            </div>
            <p>
              {capabilities?.local
                ? processing.mode === "logo"
                  ? "Генерация картинки может занять несколько минут."
                  : "Первый ответ может занять больше времени: модель загружается в память."
                : "Обрабатываем запрос в облаке."}{" "}
              Чат можно закрыть — ответ сохранится.
            </p>
            <button
              type="button"
              disabled={cancellation.busy}
              onClick={() =>
                void cancellation.run(async () => {
                  const turn = await client.cancelAssistantTurn(processing.id);
                  const current = request.current;
                  if (current?.id === turn.id && !inFlight(turn)) {
                    // Only stop waiting after the server confirms the final state.
                    current.cancelled = turn;
                    current.controller.abort();
                  }
                  return turn;
                }, updateTurn)
              }
            >
              {cancellation.busy ? "Отменяем…" : "Отменить запрос"}
            </button>
          </div>
        )}
        <FormError error={cancellation.error} />
        <FormError error={pollError} />
        <div ref={bottom} />
      </div>
      <ResizeHandle />
      <div className="assistant-composer">
        <div className="assistant-modes" role="group" aria-label="Режим помощника">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={mode === m.id}
              disabled={busy}
              onClick={() => {
                setMode(m.id);
                setPromptHint("");
              }}
            >
              <Icon name={m.icon} size={15} />
              {m.label}
            </button>
          ))}
        </div>
        {ready && (
          <>
            {mode === "tasks" && !projectId && (
              <p className="assistant-hint">
                Выбери проект в поле «Контекст», чтобы подготовить задачи.
              </p>
            )}
            <div className="assistant-attachment-controls">
              <label
                className="btn btn-ghost assistant-file-picker"
                aria-disabled={
                  busy || loading || !capabilities?.attachmentsReady || files.length >= 3
                }
              >
                <Icon name="paperclip" size={17} /> Прикрепить файл
                <input
                  type="file"
                  accept={FILE_ACCEPT}
                  aria-label="Прикрепить файл к сообщению"
                  disabled={busy || loading || !capabilities?.attachmentsReady || files.length >= 3}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void upload(file);
                  }}
                />
              </label>
              <span>До 3 файлов по 3 МБ</span>
            </div>
            {uploading && (
              <div className="file-upload-progress" role="status">
                <span>
                  {uploading.name} · {uploading.percent}%
                </span>
                <progress
                  max={100}
                  value={uploading.percent}
                  aria-label="Загрузка файла помощника"
                />
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => uploadController.current?.abort()}
                >
                  Отменить загрузку
                </Button>
              </div>
            )}
            <AttachedFiles files={files} onRemove={removeFile} disabled={busy} />
            <FormError error={uploadError} />
            {failedFile && !busy && (
              <Button type="button" variant="ghost" onClick={() => void upload(failedFile)}>
                Повторить загрузку
              </Button>
            )}
            <FormError error={action.error} />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(message);
              }}
            >
              <label className="sr-only" htmlFor="assistant-message">
                Сообщение помощнику
              </label>
              <textarea
                id="assistant-message"
                ref={textarea}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send(message);
                  }
                }}
                placeholder={
                  promptHint ||
                  (mode === "tasks"
                    ? "Опиши проект и что нужно подготовить…"
                    : mode === "logo"
                      ? "Какой логотип ты представляешь?"
                      : "Создай проект, добавь задачи или задай вопрос…")
                }
                rows={2}
                maxLength={4000}
                disabled={busy || loading}
              />
              <button
                className="send-message"
                disabled={
                  (!message.trim() && !files.length) ||
                  busy ||
                  loading ||
                  !ready ||
                  (mode === "tasks" && !projectId)
                }
                aria-label="Отправить сообщение"
              >
                {action.busy ? <span className="spinner" /> : <Icon name="arrow" size={20} />}
              </button>
            </form>
          </>
        )}
        {!loading && !ready && !loadError && (
          <div className="assistant-setup-note" role="status">
            {mode === "logo"
              ? "Генератор логотипов сейчас недоступен. Попробуй подключиться позже."
              : "Помощник сейчас недоступен. Попробуй подключиться ещё раз."}
            <button
              ref={retryConnection}
              type="button"
              disabled={busy}
              onClick={() => setReload((n) => n + 1)}
            >
              Проверить подключение
            </button>
          </div>
        )}
        <div className="assistant-composer-footer">
          <button
            type="button"
            className="icon-button"
            aria-label="Как работает помощник"
            title="Как работает помощник"
            onClick={() => setHelpOpen(true)}
          >
            <Icon name="help" size={18} />
          </button>
          {ready && <span>{message.length}/4000</span>}
        </div>
        {!!files.length && (
          <p className="assistant-file-hint">
            {FILE_FORMATS}. При отправке содержимое файлов получит{" "}
            {capabilities?.local ? "локальная модель" : "ИИ Cloudflare"}. Для документов
            используется ограниченный фрагмент текста.
          </p>
        )}
      </div>
      {helpOpen && (
        <Modal title="Как работает помощник" onClose={() => setHelpOpen(false)}>
          <p className="assistant-disclaimer">
            <Icon name="sparkles" size={11} />
            По просьбе «создай» помощник сразу добавит проект или задачи.
          </p>
          {capabilities && !capabilities.local && (
            <p className="assistant-disclaimer">
              <Icon name="lock" size={11} />
              Для ответа Cloudflare получает сообщение и часть данных доступных тебе проектов.
            </p>
          )}
        </Modal>
      )}
      {deletingMessage && (
        <ConfirmDialog
          title="Удалить сообщение и ответ?"
          description="Запрос, связанный ответ и сгенерированная картинка исчезнут из истории. Созданные задачи и загруженные файлы сохранятся. Уже переданный провайдеру контекст отозвать нельзя."
          onClose={() => setDeletingMessage(null)}
          onConfirm={async () => {
            await client.deleteAssistantMessage(deletingMessage);
            setTurns((current) => current.filter((turn) => turn.id !== deletingMessage));
            setDeletingMessage(null);
          }}
        />
      )}
      {clearOpen && (
        <ConfirmDialog
          title="Очистить переписку?"
          description="Сообщения, черновики и картинки будут удалены. Созданные задачи останутся на доске."
          confirmLabel="Очистить"
          onClose={() => setClearOpen(false)}
          onConfirm={async () => {
            await client.clearAssistantHistory(projectId || undefined);
            setTurns([]);
            setFiles([]);
            setFailedFile(null);
            setClearOpen(false);
          }}
        />
      )}
    </>
  );
}

function DraftPlan({
  turn,
  projectId,
  onSaved,
  onClose,
}: {
  turn: AssistantTurn;
  projectId: string;
  onSaved: (turn: AssistantTurn) => void;
  onClose: () => void;
}) {
  const data = useReadyData();
  const [drafts, setDrafts] = useState(() =>
    (turn.reply.drafts || []).map((draft) => ({ ...draft, selected: true })),
  );
  const action = useAction();
  const editable = canManage(data, projectId);
  const members = data.memberships.filter(
    (m) =>
      m.projectId === projectId &&
      m.role !== "teacher" &&
      data.users.find((u) => u.id === m.userId)?.kind !== "teacher",
  );
  const update = (index: number, patch: Partial<AssistantDraft & { selected: boolean }>) =>
    setDrafts((old) => old.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  const selected = drafts.filter((d) => d.selected);
  if (turn.confirmedAt)
    return (
      <div className="assistant-created-tasks" role="status">
        <strong>
          <Icon name="checkCircle" size={17} />
          Задачи созданы
        </strong>
        {turn.reply.taskIds?.map((id) => {
          const task = data.tasks.find((t) => t.id === id);
          return task ? (
            <Link href={`/projects/${projectId}/tasks/${id}`} key={id} onClick={onClose}>
              {task.title}
              <Icon name="upRight" size={14} />
            </Link>
          ) : (
            <span key={id}>Задача удалена с доски</span>
          );
        })}
      </div>
    );
  return (
    <section className="assistant-plan" aria-label="Черновик задач">
      <h4>Проверь задачи перед созданием</h4>
      <p>
        Можно изменить текст, выбрать исполнителей и убрать лишнее. На доске пока ничего не
        изменилось.
      </p>
      {drafts.map((draft, index) => (
        <details className="assistant-draft" key={index} open={index === 0 ? true : undefined}>
          <summary>
            <span>
              {index + 1}. {draft.title}
            </span>
            <Icon name="down" size={16} />
          </summary>
          <div className="assistant-draft-fields">
            <label className="assistant-draft-select">
              <input
                type="checkbox"
                checked={draft.selected}
                disabled={!editable || action.busy}
                onChange={(e) => update(index, { selected: e.target.checked })}
              />
              Создать эту задачу
            </label>
            <Field label={`Название задачи ${index + 1}`}>
              <input
                maxLength={255}
                value={draft.title}
                disabled={!editable || action.busy}
                onChange={(e) => update(index, { title: e.target.value })}
              />
            </Field>
            <Field label={`Описание задачи ${index + 1}`}>
              <textarea
                rows={3}
                maxLength={10000}
                value={draft.description}
                disabled={!editable || action.busy}
                onChange={(e) => update(index, { description: e.target.value })}
              />
            </Field>
            <Field label={`Исполнитель задачи ${index + 1}`}>
              <select
                value={draft.assigneeId}
                disabled={!editable || action.busy}
                onChange={(e) => update(index, { assigneeId: e.target.value })}
              >
                <option value="">Выбери участника</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {data.users.find((u) => u.id === m.userId)?.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={`Срок задачи ${index + 1}`}>
              <input
                type="datetime-local"
                value={toInputDate(draft.deadlineAt)}
                disabled={!editable || action.busy}
                onChange={(e) =>
                  update(index, { deadlineAt: e.target.value ? fromInputDate(e.target.value) : "" })
                }
              />
            </Field>
            <Field label={`Направление задачи ${index + 1}`}>
              <input
                maxLength={60}
                value={draft.tag}
                disabled={!editable || action.busy}
                onChange={(e) => update(index, { tag: e.target.value })}
              />
            </Field>
          </div>
        </details>
      ))}
      <FormError error={action.error} />
      {editable ? (
        <>
          {selected.some((d) => !d.assigneeId) && (
            <p className="assistant-hint">Выбери исполнителя для каждой выбранной задачи.</p>
          )}
          <Button
            disabled={!selected.length || selected.some((d) => !d.assigneeId || !d.title.trim())}
            loading={action.busy}
            onClick={() =>
              void action.run(
                () =>
                  client.confirmAssistantTasks(
                    turn.id,
                    selected.map((draft) => ({
                      title: draft.title,
                      description: draft.description,
                      assigneeId: draft.assigneeId,
                      deadlineAt: draft.deadlineAt,
                      tag: draft.tag,
                    })),
                  ),
                onSaved,
              )
            }
          >
            Создать выбранные задачи ({selected.length})
          </Button>
        </>
      ) : (
        <p className="assistant-hint">Сохранить задачи на доску может руководитель проекта.</p>
      )}
    </section>
  );
}

function AttachedFiles({
  files,
  onRemove,
  disabled = false,
}: {
  files: AssistantAttachment[];
  onRemove?: (file: AssistantAttachment) => void;
  disabled?: boolean;
}) {
  if (!files.length) return null;
  return (
    <ul className="assistant-attached-files" aria-label="Прикреплённые файлы">
      {files.map((file) => (
        <li key={file.id}>
          <Icon name={file.contentType.startsWith("image/") ? "image" : "file"} size={18} />
          <a href={file.url}>
            <strong>{file.fileName}</strong>
            <span>{formatFileSize(file.fileSize)}</span>
          </a>
          {onRemove && (
            <button
              type="button"
              className="icon-button"
              disabled={disabled}
              onClick={() => onRemove(file)}
              aria-label={`Убрать файл «${file.fileName}»`}
            >
              <Icon name="close" size={16} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
