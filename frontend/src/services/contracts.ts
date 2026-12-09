import type {
  AssistantMode,
  MeetingRecording,
  MeetingRecordings,
  AssistantAttachment,
  AssistantDraft,
  AssistantTurn,
  AssistantHistory,
  NotificationItem,
  Invitation,
  Material,
  Project,
  RoleInput,
  AuthChallenge,
  Snapshot,
  Status,
  Task,
  TaskInput,
} from "@/types/domain";

/** Session-authenticated Django API boundary. */
export interface DataClient {
  recordings(projectId: string): Promise<MeetingRecordings>;
  recording(id: string): Promise<{ recording: MeetingRecording }>;
  uploadRecording(
    projectId: string,
    title: string,
    file: File,
    onProgress: (percent: number) => void,
    signal?: AbortSignal,
  ): Promise<{ recording: MeetingRecording }>;
  saveTranscript(
    id: string,
    transcript: string,
    revision: number,
  ): Promise<{ recording: MeetingRecording }>;
  retryRecording(id: string): Promise<{ recording: MeetingRecording }>;
  deleteRecording(id: string): Promise<void>;
  subscribe(listener: () => void): () => void;
  getSnapshot(): Snapshot | null;
  initialize(): void;
  refresh(): Promise<void>;
  requestCode(username: string, password: string): Promise<AuthChallenge>;
  resendCode(): Promise<AuthChallenge>;
  requestPasswordReset(email: string): Promise<{ message: string }>;
  confirmPasswordReset(input: {
    uid: string;
    token: string;
    password: string;
    passwordConfirm: string;
  }): Promise<{ message: string }>;
  verifyCode(code: string): Promise<void>;
  register(input: {
    name: string;
    username: string;
    email: string;
    password: string;
    passwordConfirm: string;
  }): Promise<AuthChallenge>;
  logout(): Promise<void>;
  getNotifications(): Promise<{ notifications: NotificationItem[] }>;
  respondNotification(
    kind: NotificationItem["kind"],
    id: string,
    action: "accept" | "decline",
    role?: RoleInput,
  ): Promise<{ notifications: NotificationItem[] }>;
  requestEmailChange(
    email: string,
    password: string,
  ): Promise<{ expiresAt: string; resendAt: string }>;
  confirmEmailChange(code: string): Promise<void>;
  changeUsername(username: string): Promise<void>;
  uploadAvatar(file: File): Promise<void>;
  deleteAvatar(): Promise<void>;
  renameProject(id: string, name: string): Promise<void>;
  setProjectIcon(id: string, value: File | string): Promise<void>;
  updateProfile(firstName: string, lastName: string, bio: string): Promise<void>;
  updateMyRole(projectId: string, role: RoleInput): Promise<void>;
  updateMemberRole(projectId: string, userId: string, role: RoleInput): Promise<void>;
  inviteColleague(projectId: string, connectionId: string): Promise<void>;
  readComments(taskId: string, lastCommentId: string): Promise<void>;
  claimTask(taskId: string): Promise<void>;
  taskTransfers(
    taskId: string,
  ): Promise<{ requests: import("@/types/domain").TaskTransferRequest[] }>;
  requestTaskTransfer(
    taskId: string,
    recipientId: string,
  ): Promise<{ requests: import("@/types/domain").TaskTransferRequest[] }>;
  respondTaskTransfer(
    taskId: string,
    requestId: string,
    action: "accept" | "decline" | "cancel",
  ): Promise<{ requests: import("@/types/domain").TaskTransferRequest[] }>;
  createTask(input: TaskInput): Promise<Task>;
  updateTask(id: string, input: TaskInput): Promise<void>;
  transitionTask(id: string, status: Status, resultUrl?: string, reason?: string): Promise<void>;
  moveTask(id: string, status: Status, beforeTaskId?: string, reason?: string): Promise<void>;
  deleteTask(id: string): Promise<void>;
  editComment(taskId: string, commentId: string, text: string, originalText: string): Promise<void>;
  reactToComment(taskId: string, commentId: string, emoji: string): Promise<void>;
  deleteComment(taskId: string, commentId: string): Promise<void>;
  deleteAssistantMessage(turnId: string): Promise<void>;

  addCommentFile(taskId: string, text: string, file: File, requestId: string): Promise<void>;
  addComment(taskId: string, text: string): Promise<void>;
  createProject(
    name: string,
    description: string,
    role: RoleInput,
    leaderId?: string,
    teacherId?: string,
  ): Promise<Project>;
  deleteProject(id: string): Promise<void>;
  updateProjectDescription(
    id: string,
    description: string,
  ): Promise<{ project: Project; snapshot: Snapshot }>;
  updateProjectAssignments(
    id: string,
    leaderId: string,
    teacherId: string,
    confirmCoordinatorDemotion?: boolean,
  ): Promise<{ project: Project; snapshot: Snapshot }>;
  directory(
    query: string,
  ): Promise<Pick<Project, "id" | "name" | "description" | "color" | "symbol">[]>;
  joinProject(id: string, role: RoleInput): Promise<void>;
  leaveProject(id: string): Promise<void>;
  removeMember(projectId: string, userId: string): Promise<void>;
  invite(projectId: string, email: string): Promise<Invitation>;
  cancelInvitation(id: string): Promise<void>;
  acceptInvitation(id: string, role: RoleInput): Promise<void>;
  saveMaterial(
    projectId: string,
    input: Pick<Material, "title" | "description" | "url">,
    id?: string,
  ): Promise<void>;
  deleteMaterial(id: string): Promise<void>;
  createColumn(projectId: string, name: string, limit: number): Promise<void>;
  uploadMaterialFile(
    projectId: string,
    input: { title: string; description: string; file: File; taskId?: string },
    onProgress: (percent: number) => void,
    signal?: AbortSignal,
  ): Promise<void>;
  uploadAssistantAttachment(
    file: File,
    projectId: string | undefined,
    onProgress: (percent: number) => void,
    signal?: AbortSignal,
  ): Promise<AssistantAttachment>;
  deleteAssistantAttachment(id: string): Promise<void>;
  removeColumn(projectId: string, id: Status, target: string): Promise<void>;
  updateColumn(projectId: string, id: Status, name: string, limit: number): Promise<void>;
  assistantHistory(projectId?: string): Promise<AssistantHistory>;
  clearAssistantHistory(projectId?: string): Promise<void>;
  askAssistant(
    message: string,
    mode: AssistantMode,
    requestId: string,
    projectId?: string,
    signal?: AbortSignal,
    attachmentIds?: string[],
  ): Promise<AssistantTurn>;
  assistantTurn(id: string): Promise<AssistantTurn>;
  cancelAssistantTurn(id: string): Promise<AssistantTurn>;
  confirmAssistantTasks(id: string, tasks: AssistantDraft[]): Promise<AssistantTurn>;
}
