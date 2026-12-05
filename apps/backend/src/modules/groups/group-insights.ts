import { pool } from "../../db/pool.js";
import { listTasks, today } from "../tasks/tasks.service.js";

type Counts = { total: number; done: number; inProgress: number; overdue: number };
type MemberProgress = Counts & { id: number | null; name: string };

export async function progress(groupId: number) {
  const date = await today();
  const { rows: members } = await pool.query<MemberProgress>(`
    WITH owners AS (
      SELECT u.id, u.name
      FROM group_members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = $1
      UNION ALL SELECT NULL, 'Sem responsável'
    )
    SELECT o.id, o.name, count(t.id)::int AS total,
           count(*) FILTER (WHERE t.status = 'done')::int AS done,
           count(*) FILTER (WHERE t.status = 'in_progress')::int AS "inProgress",
           count(*) FILTER (WHERE t.status <> 'done' AND t.due_date < $2::date)::int AS overdue
    FROM owners o LEFT JOIN tasks t
      ON t.group_id = $1 AND t.assignee_id IS NOT DISTINCT FROM o.id
    GROUP BY o.id, o.name
    ORDER BY o.id IS NULL, o.name, o.id
  `, [groupId, date]);
  const summary = members.reduce((sum, member) => ({
    total: sum.total + member.total,
    done: sum.done + member.done,
    inProgress: sum.inProgress + member.inProgress,
    overdue: sum.overdue + member.overdue,
  }), { total: 0, done: 0, inProgress: 0, overdue: 0 });
  return { summary: {
    ...summary,
    percentDone: summary.total ? Math.round(summary.done * 100 / summary.total) : 0,
  }, members };
}

export async function timeline(groupId: number, includeDone: boolean) {
  const [date, tasks] = await Promise.all([today(), listTasks(groupId)]);
  const sunday = new Date(date + "T00:00:00Z");
  sunday.setUTCDate(sunday.getUTCDate() + (7 - sunday.getUTCDay()) % 7);
  const weekEnd = sunday.toISOString().slice(0, 10);
  const visible = tasks.filter((task) => includeDone || task.status !== "done");
  return {
    total: tasks.length,
    overdue: visible.filter((task) => task.overdue),
    thisWeek: visible.filter((task) => !task.overdue && task.dueDate <= weekEnd),
    upcoming: visible.filter((task) => task.dueDate > weekEnd),
  };
}
