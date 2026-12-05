import { progress, timeline } from "./group-insights.js";
import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { requireGroupCreator, requireGroupMember } from "../../middleware/group-access.js";
import { tasksRouter } from "../tasks/tasks.routes.js";
import { createGroupSchema } from "./groups.schemas.js";
import * as groups from "./groups.service.js";

export const groupsRouter = Router();

groupsRouter.use(requireAuth);
// Toda rota /groups/:id/... passa pela verificação de integrante (RNF05).
groupsRouter.use("/:id", requireGroupMember);

groupsRouter.post("/", async (req, res) => {
  const input = createGroupSchema.parse(req.body ?? {});
  res.status(201).json({ group: await groups.createGroup(req.user!.id, input) });
});

groupsRouter.get("/", async (req, res) => {
  res.json({ groups: await groups.listGroups(req.user!.id) });
});

groupsRouter.get("/:id", async (req, res) => {
  res.json({ group: groups.publicGroup(req.group!) });
});

groupsRouter.get("/:id/members", async (req, res) => {
  res.json({ members: await groups.listMembers(req.group!.id) });
});

groupsRouter.post("/:id/invite", requireGroupCreator, async (req, res) => {
  res.json({ inviteCode: await groups.regenerateInviteCode(req.group!.id) });
});

groupsRouter.use("/:id/tasks", tasksRouter);

groupsRouter.get("/:id/progress", async (req, res) => {
  res.json(await progress(req.group!.id));
});

groupsRouter.get("/:id/timeline", async (req, res) => {
  res.json(await timeline(req.group!.id, req.query.includeDone === "true"));
});
