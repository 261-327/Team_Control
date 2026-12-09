"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

type FilePickerProps = {
  accept: string;
  onFile: (file: File) => void;
  disabled?: boolean;
  fileName?: string;
  fileSize?: string;
  mode?: "dropzone" | "compact";
  label?: string;
  icon?: ReactNode;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
};

export function FilePicker({
  accept,
  onFile,
  disabled = false,
  fileName,
  fileSize,
  mode = "dropzone",
  label = "Выбрать файл",
  icon,
  className = "",
  ...aria
}: FilePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const pick = (file?: File) => {
    if (!file) return;
    onFile(file);
    if (inputRef.current) inputRef.current.value = "";
  };
  const open = () => {
    if (!disabled) inputRef.current?.click();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open();
    }
  };

  return (
    <div className={`file-picker file-picker--${mode} ${className}`}>
      <input
        ref={inputRef}
        className="file-picker__input"
        type="file"
        accept={accept}
        disabled={disabled}
        aria-label={aria["aria-label"] || label}
        aria-labelledby={aria["aria-labelledby"]}
        aria-describedby={aria["aria-describedby"]}
        onChange={(event) => pick(event.currentTarget.files?.[0])}
      />
      <button
        type="button"
        className={`file-picker__control${dragging ? " is-dragging" : ""}`}
        disabled={disabled}
        onClick={open}
        onKeyDown={mode === "dropzone" ? onKeyDown : undefined}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!disabled) pick(event.dataTransfer.files[0]);
        }}
        {...aria}
      >
        {mode === "compact" ? (
          <>
            {icon}
            <span>{label}</span>
          </>
        ) : (
          <>
            <span className="file-picker__icon" aria-hidden="true">
              ↑
            </span>
            <span className="file-picker__copy">
              <strong>{fileName || "Перетащите файл сюда"}</strong>
              <span>
                {fileName
                  ? `${fileSize ? `${fileSize} · ` : "Файл выбран · "}Нажмите, чтобы заменить`
                  : "или нажмите, чтобы выбрать на устройстве"}
              </span>
            </span>
            <span className="file-picker__action">Выбрать файл</span>
          </>
        )}
      </button>
    </div>
  );
}
