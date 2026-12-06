import type { Page } from "@playwright/test";
import type { Database, Status } from "@/types/domain";
import { statusLabels, statuses } from "@/lib/format";

export async function mockEmptyTaskTransfers(page: Page) {
  await page.route("**/api/tasks/*/transfer-requests", (route) =>
    route.fulfill({ json: { requests: [] } }),
  );
}

export function createDatabase(): Database {
  const now = "2026-10-18T09:00:00.000Z";
  const due = (day: number, hour = 18) =>
    `2026-10-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00+03:00`;
  const columns = () => statuses.map((id) => ({ id, name: statusLabels[id], limit: 15 }));
  const seed: [string, string, string, string, Status, number, string][] = [
    ["1", "sipi", "Собрать дизайн-систему проекта", "alex", "in_progress", 18, "Дизайн"],
    ["2", "sipi", "Описать пользовательские сценарии", "alex", "todo", 17, "Аналитика"],
    ["3", "sipi", "Сверстать страницу проекта", "maria", "in_progress", 20, "Фронтенд"],
    ["4", "sipi", "Подготовить прототип личного кабинета", "danil", "in_review", 19, "Дизайн"],
    ["5", "sipi", "Настроить вход по университетской почте", "alex", "todo", 21, "Бэкенд"],
    ["6", "sipi", "Провести интервью со студентами", "danil", "done", 16, "Исследование"],
    ["7", "sipi", "Подготовить презентацию к защите", "alex", "todo", 23, "Команда"],
    ["8", "sipi", "Согласовать структуру базы данных", "maria", "done", 15, "Бэкенд"],
    ["9", "sipi", "Спроектировать панель ИИ-помощника", "danil", "todo", 22, "Дизайн"],
    [
      "10",
      "campus",
      "Собрать карту университетского кампуса",
      "alex",
      "in_progress",
      19,
      "Исследование",
    ],
    ["11", "campus", "Изучить сервисы навигации", "maria", "done", 16, "Аналитика"],
    ["12", "campus", "Подготовить макет мобильной карты", "alex", "todo", 24, "Дизайн"],
    ["13", "campus", "Описать API поиска аудиторий", "maria", "in_review", 20, "Бэкенд"],
    ["14", "robotics", "Проверить датчики прототипа", "danil", "todo", 22, "Разработка"],
  ];
  return {
    version: 1,
    now,
    sessionId: null,
    users: [
      {
        id: "alex",
        username: "alex",
        name: "Александр Соколов",
        email: "alex@example.com",
        bio: "Делаю сложное понятным. Разрабатываю Сипи вместе с командой.",
        color: "sage",
        kind: "student",
      },
      {
        id: "maria",
        username: "maria",
        name: "Мария Волкова",
        email: "maria@example.com",
        bio: "Фронтенд и немного магии.",
        color: "lilac",
        kind: "student",
      },
      {
        id: "danil",
        username: "danil",
        name: "Даниил Ким",
        email: "danil@example.com",
        bio: "Проектирую удобные интерфейсы.",
        color: "peach",
        kind: "student",
      },
      {
        id: "elena",
        username: "elena",
        name: "Елена Миронова",
        email: "teacher@example.com",
        bio: "Куратор проектной деятельности.",
        color: "blue",
        kind: "teacher",
      },
      {
        id: "staff",
        username: "staff",
        name: "Андрей Петров",
        email: "staff@example.com",
        bio: "Координатор учебных проектов.",
        color: "sand",
        kind: "staff",
        scopeProjectIds: ["sipi", "campus"],
      },
      {
        id: "new",
        username: "new",
        name: "Новый участник",
        email: "student@example.com",
        bio: "",
        color: "rose",
        kind: "student",
      },
    ],
    projects: [
      {
        id: "sipi",
        name: "Сипи — пространство команды",
        description:
          "Создаём удобную платформу для проектной деятельности: задачи, команда и все материалы в одном месте.",
        color: "sage",
        symbol: "layers",
        createdAt: due(1),
        columns: columns(),
      },
      {
        id: "campus",
        name: "Кампус в кармане",
        description:
          "Интерактивная карта университета, которая помогает найти аудиторию и не опоздать на пару.",
        color: "lilac",
        symbol: "compass",
        createdAt: due(3),
        columns: columns(),
      },
      {
        id: "robotics",
        name: "Лаборатория робототехники",
        description: "Разрабатываем автономного робота для университетской лаборатории.",
        color: "peach",
        symbol: "box",
        createdAt: due(5),
        columns: columns(),
      },
    ],
    memberships: [
      {
        projectId: "sipi",
        userId: "alex",
        role: "leader",
        profession: "developer",
        specialization: "frontend",
        customRole: "",
      },
      {
        projectId: "sipi",
        userId: "maria",
        role: "member",
        profession: "developer",
        specialization: "backend",
        customRole: "",
      },
      {
        projectId: "sipi",
        userId: "danil",
        role: "member",
        profession: "designer",
        specialization: "",
        customRole: "",
      },
      {
        projectId: "sipi",
        userId: "elena",
        role: "teacher",
        profession: "other",
        specialization: "",
        customRole: "Куратор проекта",
      },
      {
        projectId: "campus",
        userId: "maria",
        role: "leader",
        profession: "analyst",
        specialization: "",
        customRole: "",
      },
      {
        projectId: "campus",
        userId: "alex",
        role: "member",
        profession: "designer",
        specialization: "",
        customRole: "",
      },
      {
        projectId: "campus",
        userId: "elena",
        role: "teacher",
        profession: "other",
        specialization: "",
        customRole: "Куратор проекта",
      },
      {
        projectId: "robotics",
        userId: "danil",
        role: "leader",
        profession: "developer",
        specialization: "backend",
        customRole: "",
      },
    ],
    tasks: seed.map(([id, projectId, title, assigneeId, status, day, tag], position) => ({
      position,
      id,
      projectId,
      title,
      assigneeId,
      status,
      tag,
      description: `Нужно подготовить и согласовать результат с командой.\n\nОжидаемый результат:\n• Изучить текущие требования проекта\n• Подготовить первую версию и описать принятые решения\n• Обсудить результат с командой и внести правки`,
      deadlineAt: due(day),
      resultUrl:
        status === "in_review" || status === "done"
          ? "https://github.com/261-327/Team_Control"
          : "",
      createdBy: projectId === "campus" ? "maria" : projectId === "robotics" ? "danil" : "alex",
      createdAt: due(12, 10),
      ...(status === "in_review" || status === "done" ? { submittedAt: due(16, 14) } : {}),
      ...(status === "done" ? { acceptedAt: due(16, 16) } : {}),
    })),
    events: seed.map(([id, projectId, , , status]) => ({
      id: `event-${id}`,
      taskId: id,
      userId: projectId === "campus" ? "maria" : projectId === "robotics" ? "danil" : "alex",
      text: status === "todo" ? "создал задачу" : `изменил статус: ${statusLabels[status]}`,
      createdAt: due(16, 14),
    })),
    comments: [
      {
        id: "comment-1",
        taskId: "1",
        userId: "maria",
        text: "Давай сразу предусмотрим состояния ошибок и пустые экраны — пригодится при подключении API.",
        createdAt: due(17, 16),
      },
    ],
    materials: [
      {
        id: "m1",
        projectId: "sipi",
        title: "Репозиторий проекта",
        description: "Код, задачи и совместная работа команды.",
        url: "https://github.com/261-327/Team_Control",
        createdBy: "alex",
        createdAt: due(12),
      },
      {
        id: "m2",
        projectId: "sipi",
        title: "Макеты и исследования",
        description: "Рабочее пространство дизайна в Figma.",
        url: "https://www.figma.com/design/Y6lyRKkfrU6TXs424SttBa/",
        createdBy: "danil",
        createdAt: due(13),
      },
      {
        id: "m3",
        projectId: "sipi",
        title: "Проектная деятельность",
        description: "Информация о проектной деятельности Московского Политеха.",
        url: "https://mospolytech.ru/",
        createdBy: "alex",
        createdAt: due(14),
      },
      {
        id: "m4",
        projectId: "campus",
        title: "Университетский портал",
        description: "Информация о кампусах и корпусах университета.",
        url: "https://mospolytech.ru/",
        createdBy: "maria",
        createdAt: due(14),
      },
    ],
    invitations: [
      {
        id: "welcome",
        projectId: "sipi",
        email: "student@example.com",
        createdBy: "alex",
        expiresAt: due(30),
        status: "pending",
      },
    ],
  };
}
