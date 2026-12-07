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

      <div className="statistics-table">
        <table aria-label="Назначения участников проекта">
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
    </section>
  );
}
