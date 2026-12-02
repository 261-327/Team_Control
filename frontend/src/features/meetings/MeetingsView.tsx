"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { client } from "@/services/client";
import { useReadyData } from "@/providers/DataProvider";
import { useUi } from "@/providers/UiContext";
import { Button, ConfirmDialog, Field, FormError, Modal, useAction } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import type { MeetingRecording, MeetingRecordings } from "@/types/domain";

const MAX_BYTES = 3 * 1024 * 1024;
const labels = {
  queued: "В очереди",
  running: "Расшифровываем",
  ready: "Готово",
  failed: "Не обработано",
};

export function MeetingsView() {
  const { projectId } = useParams<{ projectId: string }>();
  const data = useReadyData();
  return <Meetings key={`${data.sessionId}:${projectId}`} projectId={projectId} />;
}

function Meetings({ projectId }: { projectId: string }) {
  const [list, setList] = useState<MeetingRecordings | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [percent, setPercent] = useState(0);
  const [selected, setSelected] = useState<MeetingRecording | null>(null);
  const [remove, setRemove] = useState<MeetingRecording | null>(null);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [starting, setStarting] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const mounted = useRef(true);
  const upload = useRef<AbortController | null>(null);
  const action = useAction();

  const stop = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    if (mounted.current) setRecording(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop();
      upload.current?.abort();
    };
  }, [stop]);

  useEffect(() => {
    let active = true;
    let poll: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const result = await client.recordings(projectId);
        if (active) {
          setList(result);
          setError("");
        }
      } catch (e) {
        if (active) {
          setError((e as Error).message);
          setList(null);
          setSelected(null);
        }
      }
      if (active) poll = setTimeout(load, 5000);
    };
    void load();
    return () => {
      active = false;
      clearTimeout(poll);
    };
  }, [projectId, reload]);

  async function start() {
    setStarting(true);
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined")
        throw new Error("В этом браузере запись недоступна. Загрузите готовое аудио.");
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(
        (type) => MediaRecorder.isTypeSupported(type),
      );
      const instance = new MediaRecorder(media, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 32000,
      });
      const chunks: Blob[] = [];
      let bytes = 0;
      instance.ondataavailable = (event) => {
        if (event.data.size) {
          chunks.push(event.data);
          bytes += event.data.size;
        }
        if (bytes >= MAX_BYTES - 128000 && instance.state === "recording") stop();
      };
      instance.onstop = () => {
        if (!mounted.current) return;
        const blob = new Blob(chunks, { type: instance.mimeType });
        if (!blob.size || blob.size > MAX_BYTES) {
          setError(
            "Запись не сохранилась или превысила 3 МБ. Попробуйте записать более короткий фрагмент.",
          );
          return;
        }
        const extension = instance.mimeType.includes("mp4")
          ? "m4a"
          : instance.mimeType.includes("ogg")
            ? "ogg"
            : "webm";
        setFile(new File([blob], `meeting.${extension}`, { type: blob.type }));
      };
      instance.onerror = () => {
        stop();
        setError("Микрофон прервал запись. Проверьте получившийся файл.");
      };
      recorder.current = instance;
      instance.start(1000);
      setFile(null);
      setRecording(true);
      setSeconds(0);
      const started = Date.now();
      timer.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - started) / 1000);
        setSeconds(elapsed);
        if (elapsed >= 600) stop();
      }, 1000);
    } catch (e) {
      stop();
      if (mounted.current)
        setError(
          e instanceof DOMException && e.name === "NotAllowedError"
            ? "Доступ к микрофону не разрешён. Разрешите его в браузере или загрузите файл."
            : (e as Error).message,
        );
    } finally {
      if (mounted.current) setStarting(false);
    }
  }

  return (
    <section className="meetings">
      <header className="meeting-heading">
        <h2>Встречи</h2>
      </header>
      {list?.dailyLimit && (
        <p className="muted">Лимит расшифровок за 24 часа для всех проектов: {list.dailyLimit}.</p>
      )}
      {!list && !error && <p role="status">Проверяем доступность распознавания…</p>}
      {list && !list.ready && (
        <p className="meeting-notice" role="status">
          Обработчик «Связи» пока не подключён. Сохранённые расшифровки доступны, новые записи можно
          будет загрузить после подключения.
        </p>
      )}
      <FormError error={error || action.error} />
      <form
        className="meeting-upload"
        onSubmit={(event) => {
          event.preventDefault();
          if (!file) return;
          upload.current = new AbortController();
          setPercent(0);
          void action.run(async () => {
            await client.uploadRecording(
              projectId,
              title,
              file,
              (value) => {
                if (mounted.current) setPercent(value);
              },
              upload.current!.signal,
            );
            if (mounted.current) {
              setFile(null);
              setTitle("");
              setReload((value) => value + 1);
            }
          });
        }}
      >
        <h3>Новая запись</h3>
        <Field label="Название встречи" required>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={160}
            required
            placeholder="Например, обсуждение прототипа"
            disabled={action.busy}
          />
        </Field>
        <div className="meeting-sources">
          <Button
            type="button"
            variant="secondary"
            disabled={!list?.ready || action.busy || starting}
            onClick={() => (recording ? stop() : void start())}
          >
            <Icon name="microphone" size={17} />
            {recording
              ? `Остановить · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
              : starting
                ? "Подключаем микрофон…"
                : "Записать с микрофона"}
          </Button>
          <label className="btn btn-secondary meeting-file">
            <Icon name="paperclip" size={17} /> Прикрепить аудио
            <input
              aria-label="Прикрепить аудио"
              type="file"
              accept=".wav,.mp3,.m4a,.mp4,.ogg,.flac,.webm"
              disabled={!list?.ready || recording || starting || action.busy}
              onChange={(e) => {
                const value = e.target.files?.[0];
                e.target.value = "";
                if (!value) return;
                if (!value.size || value.size > MAX_BYTES) {
                  setError("Выберите непустую запись до 3 МБ.");
                  return;
                }
                setFile(value);
                setError("");
              }}
            />
          </label>
        </div>
        <p className="muted">
          До 10 минут и 3 МБ. Перед записью спросите согласие участников. Расшифровку увидит команда
          проекта. После обработки аудио удалится.
        </p>
        {file && <AudioPreview file={file} />}
        {action.busy && (
          <p role="status">
            {percent < 100 ? `Загрузка: ${percent}%` : "Запись загружена. Дожидаемся расшифровки…"}
          </p>
        )}
        <Button
          disabled={!list?.ready || !file || !title.trim() || recording || starting || action.busy}
        >
          Расшифровать запись
        </Button>
      </form>
      <section className="meeting-archive">
        <h3>Записи проекта</h3>
        {list?.recordings.length === 0 && <p className="muted">Пока нет записей.</p>}
        <ul className="meeting-list">
          {list?.recordings.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <p className="muted">
                  {labels[item.status]} · {new Date(item.createdAt).toLocaleDateString("ru-RU")}
                </p>
                {item.error && <p>{item.error}</p>}
              </div>
              <div className="button-wrap">
                {item.status === "ready" && (
                  <Button
                    variant="secondary"
                    disabled={action.busy}
                    onClick={() =>
                      void action.run(async () => {
                        const result = await client.recording(item.id);
                        if (mounted.current) setSelected(result.recording);
                      })
                    }
                  >
                    Открыть текст
                  </Button>
                )}
                {item.status === "failed" && item.canEdit && (
                  <Button
                    variant="secondary"
                    disabled={!list.ready || action.busy}
                    onClick={() =>
                      void action.run(async () => {
                        await client.retryRecording(item.id);
                        setReload((v) => v + 1);
                      })
                    }
                  >
                    Повторить
                  </Button>
                )}
                {item.canEdit && (
                  <Button
                    variant="secondary"
                    disabled={action.busy}
                    onClick={() => setRemove(item)}
                  >
                    Удалить
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>
      {selected && (
        <Transcript
          key={selected.id}
          item={selected}
          projectId={projectId}
          onClose={() => setSelected(null)}
        />
      )}
      {remove && (
        <ConfirmDialog
          title="Удалить запись?"
          description="Расшифровка и оставшееся аудио будут удалены из проекта."
          onClose={() => setRemove(null)}
          onConfirm={async () => {
            await client.deleteRecording(remove.id);
            setRemove(null);
            setReload((v) => v + 1);
          }}
        />
      )}
    </section>
  );
}

function AudioPreview({ file }: { file: File }) {
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (audio.current) audio.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div>
      <p>
        {file.name} · {(file.size / 1024 / 1024).toFixed(1)} МБ
      </p>
      <audio ref={audio} controls aria-label="Прослушать запись перед загрузкой" />
    </div>
  );
}

function Transcript({
  item,
  projectId,
  onClose,
}: {
  item: MeetingRecording;
  projectId: string;
  onClose: () => void;
}) {
  const [saved, setSaved] = useState(item);
  const [value, setValue] = useState(item.transcript || "");
  const input = useRef<HTMLTextAreaElement>(null);
  const action = useAction();
  const ui = useUi();
  const changed = value !== saved.transcript;
  async function assistant(mode: "chat" | "tasks") {
    const from = input.current?.selectionStart || 0;
    const to = input.current?.selectionEnd || 0;
    const excerpt = (to > from ? value.slice(from, to) : value).trim();
    if (!excerpt || excerpt.length > 12000)
      throw new Error(
        "Для помощника выделите фрагмент до 12 000 знаков. Полный текст останется в проекте.",
      );
    const history = await client.assistantHistory(projectId);
    if (history.pendingAttachments?.length)
      throw new Error(
        "В помощнике уже есть неотправленные файлы. Сначала отправьте или уберите их, затем вернитесь к встрече.",
      );
    const file = new File([excerpt], "meeting-transcript.txt", { type: "text/plain" });
    const attachment = await client.uploadAssistantAttachment(file, projectId, () => {});
    onClose();
    ui.openAssistant(
      mode === "tasks"
        ? "Подготовь черновик задач по приложенной расшифровке. Используй только явно обсуждавшиеся поручения, не выдумывай исполнителей и сроки. Ничего не создавай без моего подтверждения."
        : "Подведи итоги приложенной расшифровки: решения, открытые вопросы и договорённости. Не добавляй фактов, которых нет в записи.",
      { mode, attachmentId: attachment.id },
    );
  }
  return (
    <Modal title={item.title} onClose={onClose}>
      <p className="muted">
        Проверьте имена, числа и сроки: распознавание может ошибаться. Имена говорящих автоматически
        не определяются.
      </p>
      <Field label="Расшифровка">
        <textarea
          ref={input}
          className="meeting-transcript"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          readOnly={!item.canEdit}
          maxLength={40000}
        />
      </Field>
      <p className="muted">
        {value.length.toLocaleString("ru-RU")} знаков. Для ИИ можно выделить нужный фрагмент, до 12
        000 знаков. Перед отправкой откроется помощник с вложением.
      </p>
      <FormError error={action.error} />
      <div className="button-wrap">
        {item.canEdit && (
          <Button
            disabled={!changed || !value.trim() || action.busy}
            onClick={() =>
              void action.run(async () => {
                const result = await client.saveTranscript(item.id, value, saved.revision);
                setSaved(result.recording);
                ui.notify("Расшифровка сохранена");
              })
            }
          >
            Сохранить текст
          </Button>
        )}
        <Button
          variant="secondary"
          disabled={action.busy || changed}
          onClick={() => void action.run(() => assistant("chat"))}
        >
          Итоги с ИИ
        </Button>
        <Button
          variant="secondary"
          disabled={action.busy || changed}
          onClick={() => void action.run(() => assistant("tasks"))}
        >
          Черновик задач
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([value], { type: "text/plain;charset=utf-8" }),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = "meeting-transcript.txt";
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          Скачать TXT
        </Button>
      </div>
      {changed && <p role="status">Сохраните правки перед передачей текста помощнику.</p>}
    </Modal>
  );
}
