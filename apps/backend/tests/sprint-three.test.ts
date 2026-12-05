import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { pool } from "../src/db/pool.js";
import { sendMail } from "../src/lib/mailer.js";
import { createGroup, day, signUp } from "./helpers.js";

vi.mock("../src/lib/mailer.js", () => ({ sendMail: vi.fn() }));
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

it("restringe o painel ao grupo, conta atrasos e reflete a conclusão", async () => {
  const owner = await signUp("Ana");
  const outsider = await signUp("Bruno");
  const group = await createGroup(owner);
  const url = `/api/groups/${group.id}`;
  const task = await owner.post(url + "/tasks", { title: "Introdução", dueDate: day(), assigneeId: owner.id }).expect(201);
  await owner.post(url + "/tasks", { title: "Revisão", dueDate: day(14) }).expect(201);
  await pool.query("UPDATE tasks SET due_date = $1 WHERE id = $2", [day(-1), task.body.task.id]);
  await outsider.get(url + "/progress").expect(404);
  await outsider.get(url + "/timeline").expect(404);
  const progress = await owner.get(url + "/progress").expect(200);
  expect(progress.body.members).toEqual([
    { id: owner.id, name: "Ana", total: 1, done: 0, inProgress: 0, overdue: 1 },
    { id: null, name: "Sem responsável", total: 1, done: 0, inProgress: 0, overdue: 0 },
  ]);
  expect((await owner.get(url + "/timeline").expect(200)).body.overdue).toHaveLength(1);
  await owner.patch(url + `/tasks/${task.body.task.id}/status`, { status: "done" }).expect(200);
  expect((await owner.get(url + "/progress").expect(200)).body.summary).toMatchObject({ overdue: 0, done: 1, percentDone: 50 });
  const hidden = (await owner.get(url + "/timeline").expect(200)).body;
  expect(hidden.overdue).toEqual([]);
  expect(hidden.thisWeek).toEqual([]);
  expect(hidden.upcoming).toHaveLength(1);
  expect((await owner.get(url + "/timeline?includeDone=true").expect(200)).body.thisWeek).toHaveLength(1);
});

it("agrupa lembretes, ignora concluídas e desativadas e evita duplicatas", async () => {
  vi.stubEnv("REMINDER_JOB_SECRET", "chave-de-teste");
  const owner = await signUp("Ana");
  const other = await signUp("Bruno");
  const group = await createGroup(owner);
  const otherGroup = await createGroup(other, "Outro grupo");
  const taskUrl = `/api/groups/${group.id}/tasks`;
  for (const title of ["Introdução", "Revisão", "Finalizada"]) {
    const task = await owner.post(taskUrl, { title, dueDate: day(1), assigneeId: owner.id }).expect(201);
    if (title === "Finalizada") {
      await owner.patch(`${taskUrl}/${task.body.task.id}/status`, { status: "done" }).expect(200);
    }
  }
  await other.post(`/api/groups/${otherGroup.id}/tasks`, { title: "Outro prazo", dueDate: day(1), assigneeId: other.id }).expect(201);
  expect((await owner.get("/api/me/reminder-settings").expect(200)).body).toEqual({ enabled: true, days: 1 });
  await other.put("/api/me/reminder-settings", { enabled: false, days: 3 }).expect(200);
  expect((await owner.get("/api/me/upcoming-tasks").expect(200)).body.tasks).toHaveLength(2);

  const url = "/api/internal/reminders";
  const run = () => request(app).post(url).set("X-Reminder-Key", "chave-de-teste").expect(200);
  await request(app).post(url).expect(403);
  await Promise.all([run(), run()]);
  expect(sendMail).toHaveBeenCalledTimes(1);
  const [to, , content] = vi.mocked(sendMail).mock.calls[0];
  expect(to).toBe("ana@example.com");
  expect(content).toContain("Introdução");
  expect(content).toContain("Revisão");
  expect(content).toContain(`/grupos/${group.id}`);
  expect(content).not.toContain("Finalizada");
  expect(content).not.toContain("Outro prazo");
  await run();
  expect(sendMail).toHaveBeenCalledTimes(1);
});
