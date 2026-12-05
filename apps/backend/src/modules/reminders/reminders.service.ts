import { config } from "../../config.js";
import { pool } from "../../db/pool.js";
import { sendMail } from "../../lib/mailer.js";
import { TASK_COLUMNS, toTask, today } from "../tasks/tasks.service.js";

export async function upcomingTasks(userId: number) {
  const { rows } = await pool.query(`
    SELECT ${TASK_COLUMNS}, g.name AS group_name
    FROM tasks t JOIN groups g ON g.id = t.group_id
    JOIN group_members m ON m.group_id = t.group_id AND m.user_id = t.assignee_id
    JOIN users u ON u.id = t.assignee_id
    WHERE t.assignee_id = $2 AND t.status <> 'done'
    ORDER BY t.due_date, t.id
  `, [config.timezone, userId]);
  return rows.map((row) => ({ ...toTask(row), groupName: String(row.group_name) }));
}

export async function runReminders() {
  const date = await today();
  const { rows: recipients } = await pool.query<{ id: number }>(`
    SELECT DISTINCT u.id FROM users u
    JOIN tasks t ON t.assignee_id = u.id
    JOIN group_members m ON m.group_id = t.group_id AND m.user_id = u.id
    WHERE u.reminders_enabled AND t.status <> 'done'
      AND t.due_date <= $1::date + u.reminder_days
  `, [date]);
  let sent = 0;
  let failed = 0;

  for (const { id } of recipients) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // A chave única serializa disparos concorrentes para o mesmo usuário e dia.
      const claim = await client.query(
        "INSERT INTO reminder_deliveries VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [id, date],
      );
      if (!claim.rowCount) {
        await client.query("ROLLBACK");
        continue;
      }
      const { rows: tasks } = await client.query<{
        id: number; group_id: number; title: string; due_date: string; email: string;
      }>(`
        SELECT t.id, t.group_id, t.title, t.due_date, u.email
        FROM tasks t JOIN users u ON u.id = t.assignee_id
        JOIN group_members m ON m.group_id = t.group_id AND m.user_id = u.id
        WHERE u.id = $1 AND u.reminders_enabled AND t.status <> 'done'
          AND t.due_date <= $2::date + u.reminder_days
          AND NOT EXISTS (
            SELECT 1 FROM reminder_tasks r WHERE r.task_id = t.id AND r.due_date = t.due_date
          )
        ORDER BY t.due_date, t.id
        FOR UPDATE OF t
      `, [id, date]);
      const eligible = [];
      for (const task of tasks) {
        const claimTask = await client.query(
          "INSERT INTO reminder_tasks VALUES ($1, $2) ON CONFLICT DO NOTHING",
          [task.id, task.due_date],
        );
        if (claimTask.rowCount) eligible.push(task);
      }
      if (!eligible.length) {
        await client.query("ROLLBACK");
        continue;
      }
      const lines = eligible.map((task) => {
        const dateLabel = task.due_date.split("-").reverse().join("/");
        const link = new URL(`/grupos/${task.group_id}`, config.appUrl);
        return `• ${task.title} — ${dateLabel}\n  ${link.href}`;
      });
      await sendMail(eligible[0].email, "TaskFlow | Seus prazos", "Confira suas tarefas com prazo próximo ou vencido:\n\n" + lines.join("\n"));
      await client.query("COMMIT");
      sent++;
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("Falha ao enviar lembrete do usuário", id, error);
      failed++;
    } finally {
      client.release();
    }
  }
  return { sent, failed };
}
