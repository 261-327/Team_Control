"use client";
import { useParams } from "next/navigation";
import { useReadyData } from "@/providers/DataProvider";
import { projectStatistics } from "@/lib/project-statistics";
import { EmptyState } from "@/components/ui";

export function ProjectStatisticsView() {
  const { projectId } = useParams<{ projectId: string }>();
  const data = useReadyData();
  if (!data.projects.some((project) => project.id === projectId)) {
    return (
      <EmptyState
        icon="lock"
        title="Проект недоступен"
        description="Нет права просмотра проекта."
      />
    );
  }
  const stats = projectStatistics(data, projectId);
  return (
    <section aria-label="Статистика задач проекта" className="panel statistics-panel">
      <h2>Статистика задач</h2>
      <p className="muted">
        Включены все задачи проекта, независимо от фильтров доски.
      </p>
      <div className="statistics-summary">
        {[
          ["Всего задач", stats.total],
          ["Выполнено", stats.completed],
          ["Активных", stats.active],
          ["Просрочено", stats.overdue],
          ["Без срока", stats.withoutDeadline],
          ["Выполнение", `${stats.completionPercent}%`],
        ].map(([label, value]) => (
          <div key={label}>
            <span className="muted">{label}</span>
            <p>{value}</p>
          </div>
        ))}
      </div>
      <progress aria-label="Доля выполненных задач" value={stats.completionPercent} max={100} />
      {!stats.total && <p>В проекте пока нет задач.</p>}
      <h3>По этапам</h3>
      <ul>
        {stats.statuses.map((status) => (
          <li key={status.id}>
            <span>{status.name}</span>
            <meter aria-label={status.name} min={0} max={stats.total || 1} value={status.count} />
            <strong>{status.count}</strong>
          </li>
        ))}
      </ul>
      <h3>По участникам</h3>
      <p className="muted">
        Задача с несколькими исполнителями учитывается у каждого. В сводке она считается один раз.
        Завершёнными считаются задачи этапа «Готово».
      </p>
      <div className="statistics-table">
        <table>
          <caption>Назначения участников проекта</caption>
          <thead>
            <tr>
              {["Участник", "Всего", "Выполнено", "Просрочено"].map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stats.members.map((member) => (
              <tr key={member.userId}>
                <th scope="row">
                  {data.users.find((user) => user.id === member.userId)?.name || "Участник"}
                </th>
                <td>{member.total}</td>
                <td>{member.completed}</td>
                <td>{member.overdue}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="statistics-remainder">
        Без исполнителя: {stats.unassigned.total}. С назначениями вне текущего состава:{" "}
        {stats.formerAssignees.total}.
      </p>
      <p className="muted">
        Назначения вне состава входят в общую сводку, но не в строки текущих участников. Суммы по
        участникам могут превышать общее число задач.
      </p>
    </section>
  );
}
