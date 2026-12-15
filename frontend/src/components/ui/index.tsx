"use client";

import Image from "next/image";
import { cloneElement, isValidElement, useEffect, useId, useRef, useState } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactElement, ReactNode } from "react";
import type { User } from "@/types/domain";
import { initials } from "@/lib/format";
import { Icon } from "./Icon";

let openModalCount = 0;
let originalBodyOverflow = "";

export function Button({
  variant = "primary",
  loading,
  children,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  loading?: boolean;
}) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={`btn btn-${variant} ${className}`}
      aria-busy={loading || undefined}
    >
      {loading ? <span className="spinner" /> : null}
      {children}
    </button>
  );
}
export function IconButton({
  icon,
  label,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string }) {
  return (
    <button
      {...props}
      aria-label={label}
      title={label}
      className={`icon-button ${props.className || ""}`}
    >
      <Icon name={icon} />
    </button>
  );
}
export function Avatar({
  user,
  size = "sm",
}: {
  user?: Pick<User, "name" | "avatar"> & Partial<Pick<User, "color">>;
  size?: "xs" | "sm" | "md" | "lg";
}) {
  return (
    <span
      className={`avatar avatar-${size} ${user?.color || "neutral"}`}
      title={user?.name || "Не назначен"}
    >
      {user?.avatar ? (
        <Image
          src={user.avatar}
          width={128}
          height={128}
          alt=""
          className="uploaded-avatar"
          unoptimized
        />
      ) : user ? (
        initials(user.name)
      ) : (
        <Icon name="user" size={14} />
      )}
    </span>
  );
}
export function ProjectSymbol({
  project,
  size,
}: {
  project: { symbol: string; iconImage?: string };
  size?: number;
}) {
  return project.iconImage ? (
    <Image
      src={project.iconImage}
      alt=""
      width={128}
      height={128}
      className="uploaded-avatar"
      unoptimized
    />
  ) : (
    <Icon name={project.symbol} size={size} />
  );
}
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`logo ${compact ? "compact" : ""}`}>
      <Image
        className={compact ? "brand-symbol" : "brand-wordmark"}
        src={compact ? "/icons/sipi-192.png" : "/icons/sipi-wordmark.png"}
        width={compact ? 192 : 600}
        height={compact ? 192 : 185}
        alt="Сипи"
        unoptimized
      />
    </span>
  );
}
export function Modal({
  title,
  description,
  children,
  onClose,
  busy = false,
  wide = false,
  sheet = false,
  focusSelector,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
  sheet?: boolean;
  focusSelector?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement as HTMLElement | null;
    if (openModalCount === 0) originalBodyOverflow = document.body.style.overflow;
    openModalCount += 1;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    // React handles autoFocus before a closed dialog is focusable; focus after showModal.
    const field = dialog.querySelector<HTMLElement>(
      focusSelector || "input:not([type='hidden']),textarea,select",
    );
    field?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      openModalCount -= 1;
      if (openModalCount === 0) document.body.style.overflow = originalBodyOverflow;
      trigger?.focus({ preventScroll: true });
    };
  }, [focusSelector]);
  useEffect(() => {
    const viewport = window.visualViewport;
    const dialog = ref.current;
    if (!viewport || !dialog) return;
    const update = () => {
      dialog.style.setProperty("--dialog-viewport-height", `${viewport.height}px`);
      dialog.style.setProperty("--dialog-viewport-top", `${viewport.offsetTop}px`);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? "modal-wide" : ""} ${sheet ? "sheet" : ""}`}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current && !busy) {
          const bounds = ref.current!.getBoundingClientRect();
          if (
            event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom
          )
            onClose();
        }
      }}
    >
      <div className="modal-header">
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p id={descId}>{description}</p>}
        </div>
        <IconButton icon="close" label="Закрыть" onClick={onClose} disabled={busy} />
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}
export function Field({
  label,
  hint,
  children,
  required,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  required?: boolean;
}) {
  const labelId = useId();
  const hintId = useId();
  const control = isValidElement(children)
    ? cloneElement(
        children as ReactElement<{ "aria-labelledby"?: string; "aria-describedby"?: string }>,
        { "aria-labelledby": labelId, "aria-describedby": hint ? hintId : undefined },
      )
    : children;
  return (
    <label
      className="field"
      onInvalidCapture={(event) => {
        const field = event.target;
        if (!(
          field instanceof HTMLInputElement ||
          field instanceof HTMLSelectElement ||
          field instanceof HTMLTextAreaElement
        ))
          return;
        const validity = field.validity;
        if (validity.valueMissing) field.setCustomValidity("Заполни это поле.");
        else if (validity.typeMismatch)
          field.setCustomValidity(
            field instanceof HTMLInputElement && field.type === "email"
              ? "Введи почту в формате name@example.com."
              : "Введи полный адрес ссылки, начиная с https://.",
          );
        else if (validity.tooShort && "minLength" in field)
          field.setCustomValidity(`Нужно не менее ${field.minLength} символов.`);
        else if (validity.patternMismatch)
          field.setCustomValidity(
            "Проверь формат: значение должно соответствовать подсказке к полю.",
          );
        else if (validity.badInput) field.setCustomValidity("Проверь введённое значение.");
      }}
      onInputCapture={(event) => {
        const field = event.target;
        if (
          field instanceof HTMLInputElement ||
          field instanceof HTMLSelectElement ||
          field instanceof HTMLTextAreaElement
        )
          field.setCustomValidity("");
      }}
    >
      <span className="field-label">
        <span id={labelId}>{label}</span>
        {required && (
          <span className="required" aria-hidden="true">
            {" "}
            *
          </span>
        )}
      </span>
      {control}
      {hint && (
        <span className="field-hint" id={hintId}>
          {hint}
        </span>
      )}
    </label>
  );
}
export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <span className="password-control">
      <input {...props} ref={input} type={visible ? "text" : "password"} />
      <button
        type="button"
        className="password-toggle"
        aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
        aria-pressed={visible}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          const start = input.current?.selectionStart ?? null;
          const end = input.current?.selectionEnd ?? null;
          setVisible(!visible);
          requestAnimationFrame(() => {
            input.current?.focus();
            if (start !== null && end !== null) input.current?.setSelectionRange(start, end);
          });
        }}
      >
        {visible ? "Скрыть" : "Показать"}
      </button>
    </span>
  );
}

export function FormError({ error }: { error: string }) {
  return error ? (
    <div className="form-error" role="alert">
      <Icon name="alert" size={17} />
      <span>{error}</span>
    </div>
  ) : null;
}
export function EmptyState({
  title = "Пока ничего нет",
  description,
  action,
  icon = "folder",
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  icon?: string;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name={icon} size={27} />
      </span>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
export function LoadingState() {
  return (
    <div className="page-loading" role="status">
      <div className="edition-loading">
        <Logo />
        <span className="loading-track" aria-hidden="true">
          <i />
        </span>
        <p>Загрузка страницы…</p>
      </div>
    </div>
  );
}
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  async function run<T>(action: () => Promise<T>, success?: (result: T) => void) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await action();
      success?.(result);
      return result;
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Не удалось выполнить действие. Попробуйте ещё раз.",
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}
export function ConfirmDialog({
  title,
  description,
  confirmLabel = "Удалить",
  cancelLabel = "Отмена",
  onConfirm,
  onClose,
  challenge,
  hideIcon = false,
  children,
}: {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
  challenge?: string;
  hideIcon?: boolean;
  children?: React.ReactNode;
}) {
  const action = useAction();
  const [confirmation, setConfirmation] = useState("");
  return (
    <Modal title={title} description={description} onClose={onClose} busy={action.busy}>
      <form
        className={hideIcon && !challenge && !children ? "confirm-compact" : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          if (!challenge || confirmation === challenge) void action.run(onConfirm, onClose);
        }}
      >
        {!hideIcon && (
          <span className="confirm-icon">
            <Icon name="trash" size={27} />
          </span>
        )}
        {children}
        {challenge && (
          <Field label={`Для подтверждения введите «${challenge}»`} required>
            <input
              autoFocus
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              autoComplete="off"
            />
          </Field>
        )}
        <FormError error={action.error} />
        <div className="form-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={action.busy}>
            {cancelLabel}
          </Button>
          <Button
            variant="danger"
            loading={action.busy}
            disabled={!!challenge && confirmation !== challenge}
          >
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
