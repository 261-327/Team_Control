export type Status = "todo" | "in_progress" | "in_review" | "done" | `column_${number}`;
export type Profession = "developer" | "designer" | "analyst" | "security" | "tester" | "other";
export type User = {
  id: string;
  name: string;
  email: string;
  username: string;
  firstName?: string;
  lastName?: string;
  avatar?: string;
  bio: string;
  color: string;
  kind: "student" | "teacher" | "staff";
  scopeProjectIds?: string[];
};
export type Membership = {
  projectId: string;
  userId: string;
  role: "leader" | "member" | "teacher";
  profession: Profession;
  specialization: string;
  customRole: string;
};
export type Project = {
  id: string;
  name: string;
  description: string;
  color: string;
  iconImage?: string;
  symbol: string;
  createdAt: string;
  columns: { id: Status; name: string; limit: number }[];
};
export type Task = {
  unreadCommentCount?: number;
  position?: number;
  id: string;
  projectId: string;
  title: string;
  description: string;
  assigneeId: string;
  assigneeIds?: string[];
  deadlineAt: string;
  status: Status;
  tag: string;
  resultUrl: string;
  createdBy: string;
  createdAt: string;
  submittedAt?: string;
  acceptedAt?: string;
};
export type TaskEvent = {
  id: string;
  taskId: string;
  userId: string;
  text: string;
  createdAt: string;
};
export type Comment = {
  reactions?: { emoji: string; count: number; mine: boolean }[];
  editedAt?: string;
  attachments?: {
    id: string;
    fileName: string;
    fileSize: number;
    contentType: string;
    downloadUrl: string;
  }[];
  id: string;
  taskId: string;
  userId: string;
  text: string;
  createdAt: string;
};
export type Material = {
  id: string;
  projectId: string;
  title: string;
  description: string;
  url: string;
  kind?: "link" | "file";
  taskId?: string;
  fileName?: string;
  fileSize?: number;
  contentType?: string;
  createdBy: string;
  createdAt: string;
};
export type Invitation = {
  id: string;
  projectId: string;
  email: string;
  createdBy: string;
  expiresAt: string;
  status: "pending" | "accepted" | "cancelled";
  projectName?: string;
};
export type Database = {
  version: 1;
  now: string;
  sessionId: string | null;
  users: User[];
  projects: Project[];
  memberships: Membership[];
  tasks: Task[];
  events: TaskEvent[];
  comments: Comment[];
  materials: Material[];
  invitations: Invitation[];
};
export type AuthChallenge = {
  email: string;
  mode: "login" | "register";
  expiresAt: number;
  resendAt: number;
  delivery: "console" | "email";
};
export type Snapshot = Database & { connectionError: string; authChallenge?: AuthChallenge | null };
export type TaskInput = Pick<
  Task,
  "projectId" | "title" | "description" | "assigneeId" | "deadlineAt" | "tag"
>;
export type RoleInput = { profession: Profession; specialization: string; customRole: string };
export type AssistantMode = "chat" | "tasks" | "logo";
export type AssistantDraft = Omit<TaskInput, "projectId">;
export type AssistantReply = {
  text: string;
  readOnly?: boolean;
  created?: {
    kind: "create_project" | "create_tasks";
    projectId: string;
    projectName: string;
    href: string;
    tasks: { id: string; title: string; href: string }[];
  };
  taskIds?: string[];
  drafts?: AssistantDraft[];
  sources?: { title: string; href: string }[];
  imageUrl?: string;
};
export type AssistantAttachment = {
  id: string;
  fileName: string;
  fileSize: number;
  contentType: string;
  url: string;
};
export type AssistantTurn = {
  attachments?: AssistantAttachment[];
  id: string;
  message: string;
  mode: AssistantMode;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  reply: AssistantReply;
  error: string;
  createdAt: string;
  confirmedAt: string;
};
export type AssistantHistory = {
  pendingAttachments?: AssistantAttachment[];
  turns: AssistantTurn[];
  capabilities: {
    model: string;
    chatReady: boolean;
    imagesReady: boolean;
    local: boolean;
    attachmentsReady?: boolean;
    visionReady?: boolean;
  };
};

export type NotificationItem = {
  id: string;
  kind: "colleague" | "project" | "legacy_project" | "comment" | "task_transfer";
  taskId?: string;
  title: string;
  description: string;
  createdAt: string;
  projectId?: string;
};

export interface MeetingRecording {
  id: string;
  title: string;
  status: "queued" | "running" | "ready" | "failed";
  createdAt: string;
  error: string;
  canEdit: boolean;
  revision: number;
  duration: number;
  transcript?: string;
  segments?: { start: number; end: number; text: string }[];
}
export interface MeetingRecordings {
  ready: boolean;
  dailyLimit?: number | null;
  maxBytes: number;
  maxSeconds: number;
  recordings: MeetingRecording[];
}

export type TaskTransferRequest = {
  id: string;
  requesterId: string;
  requesterName: string;
  recipientId: string;
  recipientName: string;
  status: string;
  expiresAt: string;
};
