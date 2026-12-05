import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { QueryError } from "@/components/query-error"
import { Progress } from "@/components/ui/progress"
import { sprintThreeApi } from "@/lib/api/sprint-three"
import { type Task, taskKeys } from "@/lib/api/tasks"
import { formatDate } from "@/lib/dates"

export function GroupProgress({ groupId }: { groupId: number }) {
  const query = useQuery({
    queryKey: [...taskKeys.list(groupId), "progress"],
    queryFn: () => sprintThreeApi.progress(groupId),
  })
  if (query.isPending) return <p role="status">Carregando progresso…</p>
  if (query.isError) return <QueryError error={query.error} onRetry={() => void query.refetch()} />
  return (
    <div className="space-y-4">
      <p>{query.data.summary.percentDone}% das tarefas do grupo concluídas</p>
      {query.data.members.map((member) => (
        <section key={member.id ?? "none"} className="space-y-2 rounded-xl border p-4">
          <h3 className="font-medium">{member.name}</h3>
          <Progress aria-label={`Progresso de ${member.name}`} value={member.total ? 100 * member.done / member.total : 0} />
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <span>{member.total} no total</span>
            <span>{member.done} concluídas</span>
            <span>{member.inProgress} em andamento</span>
            <span className={member.overdue ? "font-medium text-destructive" : undefined}>{member.overdue} atrasadas</span>
          </div>
        </section>
      ))}
    </div>
  )
}

const periods = [
  ["overdue", "Atrasadas"],
  ["thisWeek", "Esta semana"],
  ["upcoming", "Próximas"],
] as const
const labels = { todo: "A fazer", in_progress: "Em andamento", done: "Concluído" }

export function GroupTimeline({ groupId, onEdit }: { groupId: number; onEdit: (task: Task) => void }) {
  const [includeDone, setIncludeDone] = useState(false)
  const query = useQuery({
    queryKey: [...taskKeys.list(groupId), "timeline", includeDone],
    queryFn: () => sprintThreeApi.timeline(groupId, includeDone),
  })
  const data = query.data
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={includeDone} onChange={(event) => setIncludeDone(event.target.checked)} />
        Mostrar concluídas
      </label>
      {query.isPending && <p role="status">Carregando prazos…</p>}
      {query.isError && <QueryError error={query.error} onRetry={() => void query.refetch()} />}
      {data && periods.map(([key, title]) => (
        <section key={key} className="space-y-2">
          <h3 className={key === "overdue" ? "font-medium text-destructive" : "font-medium"}>{title}</h3>
          {data[key].length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma tarefa neste período.</p> : (
            <ul className="space-y-2">
              {data[key].map((task) => (
                <li key={task.id}>
                  <button type="button" onClick={() => onEdit(task)} className="block w-full rounded-lg border p-3 text-left hover:bg-muted focus-visible:ring-2">
                    <span className="block break-words font-medium">{task.title}</span>
                    <span className="text-sm text-muted-foreground">
                      {task.assignee?.name ?? "Sem responsável"} · {formatDate(task.dueDate)} · {labels[task.status]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}
