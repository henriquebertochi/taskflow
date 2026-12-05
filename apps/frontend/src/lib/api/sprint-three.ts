import { request } from "./client"
import type { Task } from "./tasks"

type Counts = { total: number; done: number; inProgress: number; overdue: number }
export type ReminderSettings = { enabled: boolean; days: 1 | 3 }
export type UpcomingTask = Task & { groupName: string }

export const sprintThreeApi = {
  progress: (id: number) => request<{
    summary: Counts & { percentDone: number }
    members: (Counts & { id: number | null; name: string })[]
  }>(`/groups/${id}/progress`, { auth: true }),
  timeline: (id: number, includeDone: boolean) => request<{
    total: number; overdue: Task[]; thisWeek: Task[]; upcoming: Task[]
  }>(`/groups/${id}/timeline?includeDone=${includeDone}`, { auth: true }),
  upcoming: () => request<{ tasks: UpcomingTask[] }>("/me/upcoming-tasks", { auth: true }),
  settings: () => request<ReminderSettings>("/me/reminder-settings", { auth: true }),
  saveSettings: (body: ReminderSettings) =>
    request<ReminderSettings>("/me/reminder-settings", { method: "PUT", auth: true, body }),
}

export const upcomingKey = ["me", "upcoming-tasks"] as const
