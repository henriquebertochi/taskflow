import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool.js";
import { AppError } from "../../lib/errors.js";
import { requireAuth } from "../../middleware/auth.js";
import { runReminders, upcomingTasks } from "./reminders.service.js";

const settingsSchema = z.object({ enabled: z.boolean(), days: z.union([z.literal(1), z.literal(3)]) });
export const meRouter = Router();
export const reminderJobRouter = Router();

meRouter.use(requireAuth);
meRouter.get("/upcoming-tasks", async (req, res) => {
  res.json({ tasks: await upcomingTasks(req.user!.id) });
});
meRouter.get("/reminder-settings", async (req, res) => {
  const { rows } = await pool.query(
    'SELECT reminders_enabled AS enabled, reminder_days AS days FROM users WHERE id = $1',
    [req.user!.id],
  );
  res.json(rows[0]);
});
meRouter.put("/reminder-settings", async (req, res) => {
  const settings = settingsSchema.parse(req.body);
  await pool.query("UPDATE users SET reminders_enabled = $1, reminder_days = $2 WHERE id = $3", [
    settings.enabled, settings.days, req.user!.id,
  ]);
  res.json(settings);
});

reminderJobRouter.post("/reminders", async (req, res) => {
  const secret = Buffer.from(process.env.REMINDER_JOB_SECRET ?? "");
  const provided = Buffer.from(req.get("X-Reminder-Key") ?? "");
  if (!secret.length || secret.length !== provided.length || !timingSafeEqual(secret, provided)) {
    throw new AppError(403, "FORBIDDEN", "Chave de lembretes inválida");
  }
  res.json(await runReminders());
});
