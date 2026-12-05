import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import { todayISO } from "@/lib/dates"
import { API, storeSession } from "../fixtures"
import { renderApp } from "../render"
import { server } from "../server"

const group = { id: 7, name: "Trabalho", description: null, inviteCode: "c", role: "member", createdAt: "" }
const task = { id: 1, groupId: 7, title: "Introdução", status: "todo", dueDate: todayISO(),
  description: null, assignee: null, overdue: false, createdAt: "", updatedAt: "" }

beforeEach(() => storeSession())

it("abre progresso, alterna concluídas na linha do tempo e abre a edição", async () => {
  const counts = { total: 1, done: 0, inProgress: 0, overdue: 0 }
  server.use(
    http.get(`${API}/groups/7`, () => HttpResponse.json({ group })),
    http.get(`${API}/groups/7/tasks`, () => HttpResponse.json({ tasks: [task] })),
    http.get(`${API}/groups/7/progress`, () => HttpResponse.json({
      summary: { ...counts, percentDone: 0 }, members: [{ ...counts, id: null, name: "Sem responsável" }],
    })),
    http.get(`${API}/groups/7/timeline`, ({ request }) => {
      const show = new URL(request.url).searchParams.get("includeDone") === "true"
      return HttpResponse.json({ total: 2, overdue: [], upcoming: [], thisWeek: [
        task, ...(show ? [{ ...task, id: 2, title: "Revisão", status: "done" }] : []),
      ] })
    }),
  )
  const user = userEvent.setup()
  renderApp("/grupos/7")
  expect(await screen.findByText("Vence hoje")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Progresso" }))
  expect(await screen.findByText("1 no total")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Linha do tempo" }))
  await screen.findByRole("button", { name: /Introdução/ })
  expect(screen.queryByRole("button", { name: /Revisão/ })).not.toBeInTheDocument()
  await user.click(screen.getByLabelText("Mostrar concluídas"))
  await user.click(await screen.findByRole("button", { name: /Revisão/ }))
  expect(await screen.findByRole("dialog")).toBeInTheDocument()
})

it("mostra prazos entre grupos e salva a preferência de lembrete", async () => {
  server.use(
    http.get(`${API}/me/upcoming-tasks`, () => HttpResponse.json({
      tasks: [{ ...task, overdue: true, groupName: group.name }],
    })),
    http.get(`${API}/me/reminder-settings`, () => HttpResponse.json({ enabled: true, days: 1 })),
    http.put(`${API}/me/reminder-settings`, async ({ request }) => {
      const payload = await request.json()
      expect(payload).toEqual({ enabled: false, days: 3 })
      return HttpResponse.json(payload)
    }),
  )
  renderApp("/")
  expect(await screen.findByRole("link", { name: /Introdução/ })).toHaveAttribute("href", "/grupos/7")
  expect(screen.getByText(/Atrasada ·/)).toBeInTheDocument()
  const user = userEvent.setup()
  await user.click(screen.getByRole("button", { name: /Ana/ }))
  await user.click(await screen.findByRole("menuitem", { name: "Preferências de lembrete" }))
  await user.selectOptions(await screen.findByLabelText("Antecedência"), "3")
  await user.click(screen.getByLabelText("Receber lembretes por e-mail"))
  await user.click(screen.getByRole("button", { name: "Salvar preferências" }))
  expect(await screen.findByText("Preferências salvas.")).toBeInTheDocument()
})
