"use client";

import { useState } from "react";
import { Button, Field, FormError, Modal, useAction } from "@/components/ui";
import { useUi } from "@/providers/UiContext";
import { client } from "@/services/client";

export function UsernameChangeForm({ currentUsername }: { currentUsername: string }) {
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const action = useAction();
  const ui = useUi();

  return (
    <>
      <div className="profile-username-control">
        <Field label="Никнейм">
          <input value={currentUsername} readOnly autoComplete="username" />
        </Field>
        <Button
          type="button"
          variant="secondary"
          aria-haspopup="dialog"
          onClick={() => {
            action.setError("");
            setUsername(currentUsername);
            setOpen(true);
          }}
        >
          Изменить ник
        </Button>
      </div>
      {open && (
        <Modal
          title="Изменить никнейм"
          description="По новому нику тебя смогут найти коллеги. Его также можно использовать для входа."
          busy={action.busy}
          onClose={() => setOpen(false)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void action.run(
                () => client.changeUsername(username),
                () => {
                  setOpen(false);
                  ui.notify("Никнейм изменён");
                },
              );
            }}
          >
            <Field
              label="Новый никнейм"
              hint="От 5 до 32 символов. Начни с латинской буквы, используй буквы, цифры или подчёркивание. Можно начать с @."
              required
            >
              <input
                value={username}
                onChange={(event) => {
                  setUsername(event.target.value);
                  action.setError("");
                }}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={Math.max(currentUsername.length, 33)}
                required
                disabled={action.busy}
              />
            </Field>
            <FormError error={action.error} />
            <div className="form-actions">
              <Button
                type="button"
                variant="secondary"
                disabled={action.busy}
                onClick={() => setOpen(false)}
              >
                Отмена
              </Button>
              <Button type="submit" loading={action.busy}>
                Сохранить никнейм
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
