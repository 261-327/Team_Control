"use client";
import { useEffect, useState } from "react";
import { Button, ConfirmDialog, Field, FormError, useAction } from "@/components/ui";
import { useReadyData } from "@/providers/DataProvider";
import { client } from "@/services/client";
import type { Task, TaskTransferRequest } from "@/types/domain";

export function TaskClaimActions({ task }: { task: Task }) {
  const data = useReadyData();
  const [requests, setRequests] = useState<TaskTransferRequest[]>([]);
  const [recipient, setRecipient] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<TaskTransferRequest | null>(null);
  const action = useAction();
  const ids = task.assigneeIds ?? (task.assigneeId ? [task.assigneeId] : []);
  const own = !!data.sessionId && ids.includes(data.sessionId);
  const membership = data.memberships.find(
    (m) => m.projectId === task.projectId && m.userId === data.sessionId,
  );
  const allowed =
    !!membership &&
    membership.role !== "teacher" &&
    data.users.find((u) => u.id === data.sessionId)?.kind !== "teacher";
  const active = !["done", "in_review"].includes(task.status);
  useEffect(() => {
    let live = true;
    const load = () =>
      client
        .taskTransfers(task.id)
        .then((result) => {
          if (live) {
            setRequests(result.requests);
            setError("");
          }
        })
        .catch(() => {
          if (live) setError("Не удалось обновить запросы передачи.");
        });
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [task.id, data.sessionId]);
  const pending = requests.filter(
    (item) => item.status === "pending" && Date.parse(item.expiresAt) > Date.parse(data.now),
  );
  const selected = ids.includes(recipient) ? recipient : ids[0];
  return (
    <section className="panel task-result" aria-label="Назначение задачи">
      <h2>Исполнитель задачи</h2>
      {!ids.length && <p>У задачи пока нет исполнителя.</p>}
      {own && <p>Задача назначена тебе. Доступные действия со статусом показаны ниже.</p>}
      {allowed &&
        active &&
        !own &&
        (!ids.length ? (
          <Button
            loading={action.busy}
            onClick={() => void action.run(() => client.claimTask(task.id))}
          >
            Взять на себя
          </Button>
        ) : (
          <>
            <p>
              Задача уже назначена. Передача возможна только с согласия выбранного исполнителя;
              другие исполнители сохранятся.
            </p>
            <Field label="У кого запросить задачу">
              <select
                value={selected}
                disabled={action.busy}
                onChange={(event) => setRecipient(event.target.value)}
              >
                {ids.map((id) => (
                  <option key={id} value={id}>
                    {data.users.find((u) => u.id === id)?.name || "Исполнитель"}
                  </option>
                ))}
              </select>
            </Field>
            <Button
              loading={action.busy}
              disabled={pending.some(
                (item) => item.requesterId === data.sessionId && item.recipientId === selected,
              )}
              onClick={() =>
                void action.run(async () => {
                  const result = await client.requestTaskTransfer(task.id, selected);
                  setRequests(result.requests);
                })
              }
            >
              Запросить передачу задачи
            </Button>
          </>
        ))}
      {pending.map((item) => (
        <div key={item.id} className="field-hint">
          <p>
            {item.requesterId === data.sessionId
              ? `Запрос отправлен: ${item.recipientName}`
              : `${item.requesterName} просит передать ваше назначение на эту задачу.`}
          </p>
          {item.recipientId === data.sessionId ? (
            <>
              <Button disabled={action.busy} onClick={() => setConfirm(item)}>
                Принять передачу
              </Button>
              <Button
                variant="secondary"
                disabled={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    setRequests(
                      (await client.respondTaskTransfer(task.id, item.id, "decline")).requests,
                    );
                  })
                }
              >
                Отклонить запрос
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  setRequests(
                    (await client.respondTaskTransfer(task.id, item.id, "cancel")).requests,
                  );
                })
              }
            >
              Отменить запрос
            </Button>
          )}
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
      <FormError error={action.error} />
      {confirm && (
        <ConfirmDialog
          title="Передать своё назначение?"
          hideIcon
          description={`Вместо вас исполнителем станет ${confirm.requesterName}. Другие исполнители и статус задачи сохранятся.`}
          confirmLabel="Передать"
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            setRequests((await client.respondTaskTransfer(task.id, confirm.id, "accept")).requests);
            setConfirm(null);
          }}
        />
      )}
    </section>
  );
}
