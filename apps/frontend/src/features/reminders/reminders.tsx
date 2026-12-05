import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Link } from "react-router"
import { QueryError } from "@/components/query-error"
import { Button } from "@/components/ui/button"
import { type ReminderSettings, sprintThreeApi, upcomingKey } from "@/lib/api/sprint-three"
import { formatDate } from "@/lib/dates"

export function UpcomingTasks() {
  const query = useQuery({ queryKey: upcomingKey, queryFn: sprintThreeApi.upcoming })
  return (
    <section aria-labelledby="upcoming-title" className="space-y-3 rounded-xl border p-4">
      <h2 id="upcoming-title" className="text-lg font-medium">Meus próximos prazos</h2>
      {query.isPending && <p role="status">Carregando prazos…</p>}
      {query.isError && <QueryError error={query.error} onRetry={() => void query.refetch()} />}
      {query.data?.tasks.length === 0 && <p className="text-muted-foreground">Você não tem tarefas pendentes.</p>}
      {!!query.data?.tasks.length && (
        <ul className="divide-y">
          {query.data.tasks.map((task) => (
            <li key={task.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2">
              <Link className="break-words underline" to={`/grupos/${task.groupId}`}>
                {task.title} <span className="text-muted-foreground">· {task.groupName}</span>
              </Link>
              <span className={task.overdue ? "text-sm text-destructive" : "text-sm"}>
                {task.overdue && "Atrasada · "}{formatDate(task.dueDate)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const settingsKey = ["me", "reminder-settings"] as const

function ReminderForm({ initial }: { initial: ReminderSettings }) {
  const [settings, setSettings] = useState(initial)
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: sprintThreeApi.saveSettings,
    onSuccess: (data) => queryClient.setQueryData(settingsKey, data),
  })
  return (
    <form className="flex max-w-md flex-col items-start gap-4" onSubmit={(event) => {
      event.preventDefault()
      mutation.mutate(settings)
    }}>
      <label className="flex gap-2">
        <input type="checkbox" checked={settings.enabled}
          onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} />
        Receber lembretes por e-mail
      </label>
      <label className="flex flex-col gap-1">
        Antecedência
        <select className="rounded-md border bg-background p-2" value={settings.days} disabled={!settings.enabled}
          onChange={(event) => setSettings({ ...settings, days: event.target.value === "3" ? 3 : 1 })}>
          <option value={1}>1 dia</option>
          <option value={3}>3 dias</option>
        </select>
      </label>
      <Button type="submit" disabled={mutation.isPending}>Salvar preferências</Button>
      {mutation.isSuccess && <p role="status">Preferências salvas.</p>}
      {mutation.isError && <p role="alert">{mutation.error.message}</p>}
    </form>
  )
}

export function ReminderSettingsPage() {
  const query = useQuery({ queryKey: settingsKey, queryFn: sprintThreeApi.settings })
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-medium">Preferências de lembrete</h1>
      {query.isPending && <p role="status">Carregando preferências…</p>}
      {query.isError && <QueryError error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && <ReminderForm initial={query.data} />}
    </section>
  )
}
