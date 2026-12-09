import type { DataClient } from "./contracts";
import type {
  AuthChallenge,
  MeetingRecording,
  MeetingRecordings,
  Database,
  Invitation,
  Project,
  RoleInput,
  Snapshot,
  Status,
  Task,
  TaskInput,
  Material,
  AssistantMode,
  AssistantAttachment,
  AssistantDraft,
  AssistantTurn,
  AssistantHistory,
  NotificationItem,
} from "@/types/domain";

const empty = (): Snapshot => ({
  version: 1,
  now: new Date().toISOString(),
  sessionId: null,
  users: [],
  projects: [],
  memberships: [],
  tasks: [],
  events: [],
  comments: [],
  materials: [],
  invitations: [],
  connectionError: "",
});
class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

class HttpClient implements DataClient {
  private snapshot: Snapshot | null = null;
  private listeners = new Set<() => void>();
  private started = false;
  private revision = 0;
  private fileRequests = new WeakMap<File, string>();
  private authRevision = 0;
  private mutations: Promise<void> = Promise.resolve();
  private refreshing: Promise<void> | null = null;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.snapshot;
  private publish(data: Database & { authChallenge?: AuthChallenge | null }) {
    if (this.snapshot && this.snapshot.sessionId !== data.sessionId) this.authRevision++;
    this.snapshot = { ...data, connectionError: "" };
    this.listeners.forEach((listener) => listener());
  }
  private async request<T>(
    path: string,
    method = "GET",
    body?: unknown,
    timeoutMs = 95000,
    signal?: AbortSignal,
  ): Promise<T> {
    try {
      const csrf = document.cookie
        .split("; ")
        .find((item) => item.startsWith("csrftoken="))
        ?.split("=")
        .slice(1)
        .join("=");
      const [route, query] = path.split("?");
      const response = await fetch(`/api/${route}${query ? `?${query}` : ""}`, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(csrf ? { "X-CSRFToken": decodeURIComponent(csrf) } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
          : AbortSignal.timeout(timeoutMs),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 401) {
          this.revision++;
          this.publish(empty());
        }
        throw new ApiRequestError(
          response.status,
          data?.error?.message || "Не удалось выполнить запрос. Попробуйте ещё раз.",
        );
      }
      return data as T;
    } catch (error) {
      if (
        error instanceof TypeError ||
        (error instanceof DOMException && ["TimeoutError", "AbortError"].includes(error.name))
      )
        throw new Error(
          "Не удалось связаться с сервером. Проверьте подключение и попробуйте ещё раз.",
        );
      throw error;
    }
  }
  initialize = () => {
    if (!this.started) {
      this.started = true;
      void this.refresh();
    }
  };
  refresh = (): Promise<void> => {
    if (this.refreshing) return this.refreshing;
    const revision = this.revision;
    this.refreshing = this.request<Database & { authChallenge?: AuthChallenge }>("bootstrap")
      .then((data) => {
        if (revision === this.revision) this.publish(data);
      })
      .catch((error: Error) => {
        if (revision !== this.revision) return;
        this.snapshot = { ...(this.snapshot || empty()), connectionError: error.message };
        this.listeners.forEach((listener) => listener());
      })
      .finally(() => {
        this.refreshing = null;
      });
    return this.refreshing;
  };
  private mutate<T extends object = Record<string, never>>(
    path: string,
    method = "POST",
    input?: unknown,
  ): Promise<T> {
    const authRevision = this.authRevision;
    const pending = this.mutations.then(async () => {
      if (authRevision !== this.authRevision)
        throw new Error("Сессия изменилась. Открой форму заново.");
      this.revision++;
      const result = await this.request<T & { snapshot: Database }>(path, method, input);
      this.revision++;
      if (authRevision === this.authRevision) this.publish(result.snapshot);
      return result;
    });
    this.mutations = pending.then(
      () => undefined,
      () => undefined,
    );
    return pending;
  }
  recordings = (projectId: string) =>
    this.request<MeetingRecordings>(`projects/${projectId}/recordings/`);
  recording = (id: string) => this.request<{ recording: MeetingRecording }>(`recordings/${id}/`);
  uploadRecording = (
    projectId: string,
    title: string,
    file: File,
    onProgress: (percent: number) => void,
    signal?: AbortSignal,
  ) =>
    this.upload<{ recording: MeetingRecording; snapshot?: Database }>(
      `projects/${projectId}/recordings/upload/`,
      { title, file },
      onProgress,
      signal,
    );
  saveTranscript = (id: string, transcript: string, revision: number) =>
    this.request<{ recording: MeetingRecording }>(`recordings/${id}/`, "PATCH", {
      transcript,
      revision,
    });
  retryRecording = (id: string) =>
    this.request<{ recording: MeetingRecording }>(`recordings/${id}/retry/`, "POST", {});
  deleteRecording = async (id: string) => {
    await this.request(`recordings/${id}/`, "DELETE");
  };
  requestCode = (username: string, password: string) =>
    this.request<AuthChallenge>("auth/login", "POST", { username, password });
  resendCode = () => this.request<AuthChallenge>("auth/resend", "POST", {});
  requestPasswordReset = (email: string) =>
    this.request<{ message: string }>("auth/password-reset", "POST", { email });
  confirmPasswordReset = (input: {
    uid: string;
    token: string;
    password: string;
    passwordConfirm: string;
  }) => this.request<{ message: string }>("auth/password-reset/confirm", "POST", input);
  register = (input: {
    name: string;
    username: string;
    email: string;
    password: string;
    passwordConfirm: string;
  }) => this.request<AuthChallenge>("auth/register", "POST", input);
  verifyCode = async (code: string) => {
    this.revision++;
    this.authRevision++;
    const data = await this.request<Database>("auth/verify", "POST", { code });
    this.revision++;
    this.publish(data);
  };
  logout = async () => {
    this.revision++;
    this.authRevision++;
    const data = await this.request<Database>("auth/logout", "POST", {});
    this.revision++;
    this.publish(data);
  };
  getNotifications = () => this.request<{ notifications: NotificationItem[] }>("notifications");
  respondNotification = (
    kind: NotificationItem["kind"],
    id: string,
    action: "accept" | "decline",
    role?: RoleInput,
  ) =>
    this.mutate<{ notifications: NotificationItem[] }>(
      `notifications/${kind}/${id}/respond`,
      "POST",
      { action, role },
    );
  requestEmailChange = (email: string, password: string) =>
    this.request<{ expiresAt: string; resendAt: string }>("profile/email-change", "POST", {
      email,
      password,
    });
  confirmEmailChange = async (code: string) => {
    const result = await this.request<{ snapshot: Database }>(
      "profile/email-change/confirm",
      "POST",
      { code },
    );
    this.revision++;
    this.publish(result.snapshot);
  };
  changeUsername = async (username: string) => {
    await this.mutate("profile/username", "PATCH", { username });
  };
  deleteAvatar = async () => {
    await this.mutate("profile/avatar/", "DELETE");
  };
  uploadAvatar = async (file: File) => {
    await this.upload("profile/avatar/", { file }, () => {});
  };
  renameProject = async (id: string, name: string) => {
    await this.mutate(`projects/${id}/settings`, "PATCH", { name });
  };
  setProjectIcon = async (id: string, value: File | string) => {
    const input: Record<string, File | string> =
      typeof value === "string" ? { symbol: value } : { file: value };
    await this.upload(`projects/${id}/icon/`, input, () => {});
  };
  updateProfile = async (firstName: string, lastName: string, bio: string) => {
    const name = [firstName.trim(), lastName.trim()].filter(Boolean).join(" ");
    await this.mutate("profile", "PATCH", { firstName, lastName, name, bio });
  };
  claimTask = async (taskId: string) => {
    await this.mutate(`tasks/${taskId}/claim`, "POST", {});
  };
  taskTransfers = (taskId: string) =>
    this.request<{ requests: import("@/types/domain").TaskTransferRequest[] }>(
      `tasks/${taskId}/transfer-requests`,
    );
  requestTaskTransfer = (taskId: string, recipientId: string) =>
    this.request<{ requests: import("@/types/domain").TaskTransferRequest[] }>(
      `tasks/${taskId}/transfer-requests`,
      "POST",
      { recipientId },
    );
  respondTaskTransfer = (
    taskId: string,
    requestId: string,
    action: "accept" | "decline" | "cancel",
  ) =>
    this.mutate<{ requests: import("@/types/domain").TaskTransferRequest[] }>(
      `tasks/${taskId}/transfer-requests/${requestId}/respond`,
      "POST",
      { action },
    );
  createTask = async (input: TaskInput) =>
    (await this.mutate<{ task: Task }>("tasks", "POST", input)).task;
  updateTask = async (id: string, input: TaskInput) => {
    await this.mutate(`tasks/${id}`, "PATCH", input);
  };
  transitionTask = async (id: string, status: Status, resultUrl?: string, reason?: string) => {
    await this.mutate(`tasks/${id}/move`, "POST", { status, resultUrl, reason });
  };
  moveTask = async (id: string, status: Status, beforeTaskId?: string, reason?: string) => {
    await this.mutate(`tasks/${id}/move`, "POST", { status, beforeTaskId, reason });
  };
  deleteTask = async (id: string) => {
    await this.mutate(`tasks/${id}`, "DELETE");
  };
  editComment = async (taskId: string, commentId: string, text: string, originalText: string) => {
    await this.mutate(`tasks/${taskId}/comments/${commentId}`, "PATCH", { text, originalText });
  };
  reactToComment = async (taskId: string, commentId: string, emoji: string) => {
    await this.mutate(`tasks/${taskId}/comments/${commentId}/reaction`, "POST", { emoji });
  };
  deleteComment = async (taskId: string, commentId: string) => {
    const response = await this.request<{ snapshot: Database }>(
      `tasks/${taskId}/comments/${commentId}`,
      "DELETE",
    );
    this.publish(response.snapshot);
  };
  deleteAssistantMessage = async (turnId: string) => {
    await this.request(`assistant/turns/${turnId}/message`, "DELETE");
  };
  addCommentFile = async (taskId: string, text: string, file: File, requestId: string) => {
    await this.upload(`tasks/${taskId}/comments/files/`, { text, file, requestId }, () => {});
  };
  addComment = async (taskId: string, text: string) => {
    await this.mutate(`tasks/${taskId}/comments`, "POST", { text });
  };
  createProject = async (
    name: string,
    description: string,
    role: RoleInput,
    leaderId?: string,
    teacherId?: string,
  ) =>
    (
      await this.mutate<{ project: Project }>("projects", "POST", {
        name,
        description,
        role,
        leaderId,
        teacherId,
      })
    ).project;
  deleteProject = async (id: string) => {
    await this.mutate(`projects/${id}`, "DELETE");
  };
  updateProjectAssignments = async (
    id: string,
    leaderId: string,
    teacherId: string,
    confirmCoordinatorDemotion = false,
  ) =>
    await this.mutate<{ project: Project; snapshot: Snapshot }>(`projects/${id}`, "PATCH", {
      leaderId,
      teacherId,
      confirmCoordinatorDemotion,
    });
  directory = async (query: string) =>
    (await this.request<{ projects: Project[] }>(`directory?q=${encodeURIComponent(query)}`))
      .projects;
  updateProjectDescription = async (id: string, description: string) =>
    await this.mutate<{ project: Project; snapshot: Snapshot }>(
      `projects/${id}/description/`,
      "PATCH",
      {
        description,
      },
    );
  readComments = async (taskId: string, lastCommentId: string) => {
    await this.mutate(`tasks/${taskId}/comments/read`, "POST", { lastCommentId });
    window.dispatchEvent(new Event("comments-changed"));
  };
  updateMemberRole = async (projectId: string, userId: string, role: RoleInput) => {
    await this.mutate(`projects/${projectId}/members/${userId}/role`, "PATCH", role);
  };
  inviteColleague = async (projectId: string, connectionId: string) => {
    await this.request(`colleagues/${connectionId}/invite`, "POST", { projectId });
    await this.refresh();
  };
  updateMyRole = async (projectId: string, role: RoleInput) => {
    await this.mutate(`projects/${projectId}/my-role`, "PATCH", role);
  };
  joinProject = async (id: string, role: RoleInput) => {
    await this.mutate(`projects/${id}/join`, "POST", { role });
  };
  leaveProject = async (id: string) => {
    await this.mutate(`projects/${id}/leave`, "POST", {});
  };
  removeMember = async (projectId: string, userId: string) => {
    await this.mutate(`projects/${projectId}/members/${userId}`, "DELETE");
  };
  invite = async (projectId: string, email: string) =>
    (
      await this.mutate<{ invitation: Invitation }>(`projects/${projectId}/invitations`, "POST", {
        email,
      })
    ).invitation;
  cancelInvitation = async (id: string) => {
    await this.mutate(`invitations/${id}`, "DELETE");
  };
  acceptInvitation = async (id: string, role: RoleInput) => {
    await this.mutate(`invitations/${id}`, "POST", { role });
  };
  saveMaterial = async (
    projectId: string,
    input: Pick<Material, "title" | "description" | "url">,
    id?: string,
  ) => {
    await this.mutate(
      id ? `materials/${id}` : `projects/${projectId}/materials`,
      id ? "PATCH" : "POST",
      input,
    );
  };
  deleteMaterial = async (id: string) => {
    await this.mutate(`materials/${id}`, "DELETE");
  };
  createColumn = async (projectId: string, name: string, limit: number) => {
    await this.mutate(`projects/${projectId}/columns`, "POST", { name, limit });
  };
  private upload<T extends { snapshot?: Database }>(
    path: string,
    input: Record<string, string | File>,
    onProgress: (percent: number) => void,
    signal?: AbortSignal,
  ): Promise<T> {
    const authRevision = this.authRevision;
    const pending = this.mutations.then(() => {
      if (authRevision !== this.authRevision)
        throw new Error("Сессия изменилась. Открой форму заново.");
      this.revision++;
      return new Promise<T>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException("Загрузка отменена.", "AbortError"));
          return;
        }
        const xhr = new XMLHttpRequest();
        const form = new FormData();
        for (const [name, value] of Object.entries(input)) form.append(name, value);
        if (input.file instanceof File && !input.requestId) {
          const requestId = this.fileRequests.get(input.file) || crypto.randomUUID();
          this.fileRequests.set(input.file, requestId);
          form.append("requestId", requestId);
        }
        xhr.open("POST", `/api/${path}`);
        xhr.withCredentials = true;
        xhr.timeout = 90000;
        xhr.setRequestHeader("Accept", "application/json");
        const csrf = document.cookie
          .split("; ")
          .find((item) => item.startsWith("csrftoken="))
          ?.split("=")
          .slice(1)
          .join("=");
        if (csrf) xhr.setRequestHeader("X-CSRFToken", decodeURIComponent(csrf));
        const abort = () => xhr.abort();
        signal?.addEventListener("abort", abort, { once: true });
        const cleanup = () => signal?.removeEventListener("abort", abort);
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
        };
        xhr.onload = () => {
          cleanup();
          if (authRevision !== this.authRevision) {
            reject(new Error("Сессия изменилась. Открой форму заново."));
            return;
          }
          let result: T & { error?: { message?: string } };
          try {
            result = JSON.parse(xhr.responseText);
          } catch {
            reject(
              new Error(
                xhr.status === 413
                  ? "Размер файла должен быть до 3 МБ."
                  : "Не удалось прочитать ответ сервера. Проверь список файлов перед повторной загрузкой.",
              ),
            );
            return;
          }
          if (xhr.status < 200 || xhr.status >= 300) {
            if (xhr.status === 401) this.publish(empty());
            reject(new Error(result.error?.message || "Не удалось загрузить файл."));
            return;
          }
          this.revision++;
          if (result.snapshot) this.publish(result.snapshot);
          onProgress(100);
          resolve(result);
        };
        xhr.onerror = () => {
          cleanup();
          reject(
            new Error(
              "Не удалось связаться с сервером. Проверь подключение и список файлов перед повторной загрузкой.",
            ),
          );
        };
        xhr.ontimeout = () => {
          cleanup();
          reject(
            new Error(
              "Загрузка заняла слишком много времени. Проверь список файлов перед повторной попыткой.",
            ),
          );
        };
        xhr.onabort = () => {
          cleanup();
          reject(new DOMException("Загрузка отменена.", "AbortError"));
        };
        xhr.send(form);
      });
    });
    this.mutations = pending.then(
      () => undefined,
      () => undefined,
    );
    return pending;
  }
  uploadMaterialFile = async (
    projectId: string,
    input: { title: string; description: string; file: File; taskId?: string },
    onProgress: (percent: number) => void,
    signal?: AbortSignal,
  ) => {
    await this.upload(
      `projects/${encodeURIComponent(projectId)}/materials/files/`,
      {
        file: input.file,
        title: input.title,
        description: input.description,
        ...(input.taskId ? { taskId: input.taskId } : {}),
      },
      onProgress,
      signal,
    );
  };
  uploadAssistantAttachment = async (
    file: File,
    projectId: string | undefined,
    onProgress: (percent: number) => void,
    signal?: AbortSignal,
  ) => {
    const response = await this.upload<{ attachment: AssistantAttachment; snapshot?: Database }>(
      "assistant/attachments/",
      { file, ...(projectId ? { projectId } : {}) },
      onProgress,
      signal,
    );
    return response.attachment;
  };
  deleteAssistantAttachment = async (id: string) => {
    try {
      await this.request(`assistant/attachments/${encodeURIComponent(id)}/`, "DELETE");
    } catch (error) {
      if (!(error instanceof ApiRequestError && error.status === 404)) throw error;
    }
  };
  removeColumn = async (projectId: string, id: Status, target: string) => {
    await this.mutate(`projects/${projectId}/columns/${id}/remove`, "POST", { target });
  };
  updateColumn = async (projectId: string, id: Status, name: string, limit: number) => {
    await this.mutate(`projects/${projectId}/columns/${id}`, "PATCH", { name, limit });
  };
  assistantHistory = (projectId?: string) =>
    this.request<AssistantHistory>(
      `assistant${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`,
    );
  clearAssistantHistory = async (projectId?: string) => {
    await this.request(
      `assistant${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`,
      "DELETE",
    );
  };
  askAssistant = async (
    message: string,
    mode: AssistantMode,
    requestId: string,
    projectId?: string,
    signal?: AbortSignal,
    attachmentIds: string[] = [],
  ) => {
    const authRevision = this.authRevision;
    const revision = this.revision;
    const result = await this.request<{ turn: AssistantTurn; snapshot?: Database }>(
      "assistant",
      "POST",
      { message, projectId, mode, requestId, attachmentIds },
      290000,
      signal,
    );
    if (result.snapshot && authRevision === this.authRevision && revision === this.revision) {
      this.revision++;
      this.publish(result.snapshot);
    } else if (result.snapshot && authRevision === this.authRevision) {
      // Wait for overlapping edits and older refreshes before reading current data.
      await this.mutations;
      if (this.refreshing) await this.refreshing;
      if (authRevision === this.authRevision) await this.refresh();
    }
    return result.turn;
  };
  assistantTurn = async (id: string) => {
    const authRevision = this.authRevision;
    const revision = this.revision;
    const result = await this.request<{ turn: AssistantTurn; snapshot?: Database }>(
      `assistant/turns/${id}`,
    );
    if (result.snapshot && authRevision === this.authRevision && revision === this.revision) {
      this.revision++;
      this.publish(result.snapshot);
    }
    return result.turn;
  };
  cancelAssistantTurn = async (id: string) => {
    const authRevision = this.authRevision;
    const revision = this.revision;
    const result = await this.request<{ turn: AssistantTurn; snapshot?: Database }>(
      `assistant/turns/${id}`,
      "DELETE",
    );
    if (result.snapshot && authRevision === this.authRevision && revision === this.revision) {
      this.revision++;
      this.publish(result.snapshot);
    } else if (result.snapshot && authRevision === this.authRevision) {
      await this.mutations;
      if (this.refreshing) await this.refreshing;
      if (authRevision === this.authRevision) await this.refresh();
    }
    return result.turn;
  };
  confirmAssistantTasks = async (id: string, tasks: AssistantDraft[]) =>
    (await this.mutate<{ turn: AssistantTurn }>(`assistant/turns/${id}/confirm`, "POST", { tasks }))
      .turn;
}
export const client: DataClient = new HttpClient();
