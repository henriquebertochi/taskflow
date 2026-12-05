# TaskFlow

Gestor de compromissos para trabalhos em grupo. Monorepo com npm workspaces:

```
apps/
  backend/   API em Express + PostgreSQL (TypeScript)
  frontend/  React + TypeScript + Vite + shadcn/ui
```

## Rodando

Requisitos: Node 22+ e Docker.

```bash
npm install
npm run db:up                       # Postgres (5432) + Mailpit (SMTP 1025, UI http://localhost:8025)
cp apps/backend/.env.example apps/backend/.env
npm run db:migrate
npm run dev:backend                 # http://localhost:3333
npm run dev:frontend                # http://localhost:5173 (proxy de /api para o backend)
npm test                            # usa o banco taskflow_test
```

Os e-mails de recuperação de senha enviados em desenvolvimento aparecem no Mailpit
(http://localhost:8025).

## CI/CD (GitHub Actions)

`.github/workflows/ci.yml` roda em todo pull request e em todo push na `main`: sobe um PostgreSQL,
executa os testes do backend e do frontend, o lint e o build. Em push na `main`, se tudo passar,
dispara o deploy no Render pelo deploy hook (secret `RENDER_DEPLOY_HOOK` do repositório). O
auto-deploy do próprio Render fica desligado, então só vai para o ar o que passou no CI.

## Deploy (Render + Neon)

Um único serviço web no Render entrega a API e o frontend; o banco é PostgreSQL no Neon.

| Render | Valor |
|---|---|
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` (aplica as migrations pendentes e sobe a API) |
| Health check | `/api/health` |

Variáveis: `DATABASE_URL` (connection string do Neon, com `sslmode=require`), `SERVE_FRONTEND=true`,
`APP_URL` e `CORS_ORIGIN` (ambas com a URL pública do serviço) e, para a recuperação de senha,
`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` e `MAIL_FROM`.

Com `SERVE_FRONTEND=true`, a API serve `apps/frontend/dist`: `/api/*` continua sendo a API e qualquer
outra rota devolve o `index.html` (rotas do React como `/grupos/1` e `/convite/:código`).

## API — Sprint 1 (autenticação)

Base: `/api`. A autenticação usa token de sessão no header
`Authorization: Bearer <token>`. O token fica salvo no banco (só o hash), então o
logout invalida de verdade a sessão.

| Método | Rota | Auth | Descrição |
|---|---|---|---|
| POST | `/auth/register` | — | `{ name, email, password, passwordConfirmation }` → 201 |
| POST | `/auth/login` | — | `{ email, password }` → `{ token, expiresAt, user }` |
| POST | `/auth/logout` | ✓ | Encerra a sessão atual → 204 |
| GET | `/auth/me` | ✓ | Usuário logado |
| POST | `/auth/forgot-password` | — | `{ email }` → envia link (resposta igual se o e-mail não existir) |
| GET | `/auth/reset-password/:token` | — | Verifica se o link é válido (para o frontend) |
| POST | `/auth/reset-password` | — | `{ token, password, passwordConfirmation }` |

O link de redefinição aponta para `${APP_URL}/redefinir-senha?token=...`, expira em
60 minutos (`RESET_TOKEN_TTL_MINUTES`) e só pode ser usado uma vez. Redefinir a senha
encerra todas as sessões abertas do usuário.

### Formato de erro

Todas as rotas respondem erros no mesmo formato:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Verifique os campos informados",
    "fields": { "email": "E-mail inválido", "password": "A senha deve ter no mínimo 8 caracteres" }
  }
}
```

| Status | `code` | Quando |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Campo vazio ou inválido (`fields` diz qual) |
| 400 | `INVALID_RESET_TOKEN` | Link de redefinição inválido, expirado ou já usado |
| 401 | `INVALID_CREDENTIALS` | "E-mail ou senha inválidos" |
| 401 | `UNAUTHENTICATED` | Rota protegida sem token ou com sessão expirada |
| 409 | `EMAIL_TAKEN` | E-mail já cadastrado |
| 403 | `FORBIDDEN` | Ação permitida só a quem criou o grupo |
| 404 | `INVALID_INVITE` | "Convite inválido ou expirado" (código inexistente ou substituído) |
| 404 | `TASK_NOT_FOUND` | "Tarefa não encontrada" (inexistente ou de outro grupo) |
| 404 | `GROUP_NOT_FOUND` | "Grupo não encontrado": não existe ou o usuário não é integrante |
| 404 | `NOT_FOUND` | Rota inexistente |
| 500 | `INTERNAL_ERROR` | Erro inesperado |

Novas rotas internas devem usar o middleware `requireAuth`
(`apps/backend/src/middleware/auth.ts`).

## API — Sprint 2 (grupos e tarefas)

Todas as rotas exigem login. Toda rota `/groups/:id/...` passa pelo middleware
`requireGroupMember` (`apps/backend/src/middleware/group-access.ts`): quem não é integrante
recebe `404 GROUP_NOT_FOUND`, a mesma resposta de um grupo inexistente.

### Grupos (RF05)

| Método | Rota | Descrição |
|---|---|---|
| POST | `/groups` | `{ name, description? }` (nome até 60 caracteres) → 201 `{ group }`; quem cria entra como `creator` |
| GET | `/groups` | `{ groups: [{ id, name, description, role, memberCount, createdAt }] }`, só os grupos do usuário |
| GET | `/groups/:id` | `{ group: { id, name, description, inviteCode, role, createdAt } }` |

### Convites e integrantes (RF06)

| Método | Rota | Auth | Descrição |
|---|---|---|---|
| GET | `/groups/:id/members` | ✓ | `{ members: [{ id, name, role, joinedAt }] }`, criador primeiro |
| POST | `/groups/:id/invite` | ✓ (criador) | Gera um novo código → `{ inviteCode }`; o anterior deixa de funcionar |
| GET | `/invites/:code` | — | `{ group: { id, name, memberCount } }` para a tela de convite, mesmo sem login |
| POST | `/invites/:code/join` | ✓ | Entra no grupo → `{ group: { id, name }, joined }` (`joined: false` se já era integrante) |

### Tarefas (RF07)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/groups/:id/tasks` | `{ tasks, summary: { total, done, overdue, percentDone } }`, tarefas por prazo |
| POST | `/groups/:id/tasks` | `{ title, description?, assigneeId?, dueDate }` → 201 `{ task }`, sempre com status `todo` |
| PUT | `/groups/:id/tasks/:taskId` | Mesmo corpo do POST → `{ task }` |
| DELETE | `/groups/:id/tasks/:taskId` | → 204 |

Tarefa: `{ id, groupId, title, description, status, dueDate, assignee: { id, name } | null, overdue, createdAt, updatedAt }`.
`dueDate` é `AAAA-MM-DD`. Regras: título (até 120) e prazo obrigatórios; `assigneeId: null` = "Sem
responsável"; responsável fora do grupo → `400` em `fields.assigneeId`; prazo passado → `400` em
`fields.dueDate` (na edição, o prazo atual pode ser mantido mesmo vencido). "Hoje" segue o fuso
`APP_TIMEZONE` (padrão `America/Sao_Paulo`).

### Quadro e progresso (RF08)

| Método | Rota | Descrição |
|---|---|---|
| PATCH | `/groups/:id/tasks/:taskId/status` | `{ status: "todo" \| "in_progress" \| "done" }` → `{ task }` |

`overdue` (atrasada) = prazo antes de hoje e status diferente de `done`. `percentDone` é a % de
tarefas concluídas, arredondada. No frontend o quadro aplica a mudança de status na hora e, se a
API recusar, devolve o cartão à coluna anterior com uma mensagem de erro; o destaque "Atrasada" e o
resumo do topo são recalculados no navegador com a mesma regra, para atualizarem na hora.

O link de convite é `${APP_URL}/convite/<inviteCode>`. Sem login, a tela mostra o grupo e leva ao
login ou cadastro, que voltam ao convite em seguida.

## Frontend (`apps/frontend`)

React 19 + TypeScript + Vite, Tailwind v4 e shadcn/ui (componentes copiados para
`src/components/ui`, então o código é nosso). Formulários com react-hook-form + zod; testes com
Vitest, Testing Library e MSW (`npm test -w @taskflow/frontend`).

Rotas: `/login`, `/cadastro`, `/esqueci-senha`, `/redefinir-senha?token=…` (caminho fixo, é o link
do e-mail) `/convite/:código` e as protegidas `/` (Meus grupos), `/grupos/novo` e `/grupos/:id`.

**Design system centralizado** — ainda sem specs de design, então tudo é neutro e mora em dois lugares:

- `src/styles/theme.css`: tokens (cores, raio, fonte; claro e escuro). Trocar a identidade visual = editar só este arquivo.
- `src/config/brand.ts` + `src/components/logo.tsx`: nome, slogan e logo.

Os componentes usam apenas tokens semânticos (`bg-primary`, `text-muted-foreground`…); não
usar cores cruas. Novos componentes: `npx shadcn@latest add <nome>` dentro de `apps/frontend`.

**Sessão:** o backend usa Bearer token, então o token fica em `localStorage`
(`taskflow:session`), legível por qualquer script da página (risco de XSS). Um 401 em rota
protegida encerra a sessão local. Em produção, defina `VITE_API_URL` se a API não for servida em `/api`.

## Sprint 3 — progresso, linha do tempo e lembretes

### Contratos da API

As rotas abaixo usam o prefixo `/api`. As rotas de grupo exigem sessão Bearer e participação no grupo. As rotas `/me` usam o usuário da sessão.

| Método e caminho | Entrada | Resposta |
| --- | --- | --- |
| `GET /groups/:id/progress` | ID do grupo | `{ summary, members }`. Ambos usam os campos numéricos `total`, `done`, `inProgress` e `overdue`. O resumo inclui `percentDone`. Cada linha inclui `id` e `name`. A linha “Sem responsável” tem `id: null`. |
| `GET /groups/:id/timeline` | `includeDone=true` para mostrar concluídas | `{ total, overdue, thisWeek, upcoming }`. As listas usam o mesmo objeto de tarefa do quadro e são ordenadas por data e ID. |
| `GET /me/upcoming-tasks` | Sessão Bearer | `{ tasks }`, com tarefas pendentes atribuídas ao usuário nos grupos dos quais participa. Cada objeto inclui `groupName`. A ordenação por data coloca as atrasadas primeiro. |
| `GET /me/reminder-settings` | Sessão Bearer | `{ enabled, days }`. Padrão `{ "enabled": true, "days": 1 }`. |
| `PUT /me/reminder-settings` | JSON com `enabled` booleano e `days` igual a `1` ou `3` | Preferências salvas no mesmo formato. |
| `POST /internal/reminders` | Cabeçalho `X-Reminder-Key` com a chave do servidor | `{ sent, failed }` com o número de e-mails enviados e com falha. Chave incorreta ou ausente recebe 403. |

O atraso usa o fuso `APP_TIMEZONE`. Na linha do tempo, “Esta semana” reúne prazos até domingo que não estão atrasados, incluindo concluídas de prazos passados quando o filtro está ativo. “Próximas” reúne prazos após domingo.

### Teste local com recebimento do e-mail

1. Na raiz do projeto, use Node.js 22 ou superior e execute `npm ci` e `npm run db:up`.
2. Crie `apps/backend/.env` a partir de `apps/backend/.env.example` se ainda não existir. Preserve os valores do seu ambiente se já estiver configurado. Para usar o Mailpit local, configure `SMTP_HOST=localhost`, `SMTP_PORT=1025` e `APP_URL=http://localhost:5173`.
3. Gere uma chave com `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` e preencha `REMINDER_JOB_SECRET` no `.env`. Rode `npm run db:migrate` para aplicar a migration 003.
4. Rode `npm run dev:backend` e `npm run dev:frontend` em terminais separados. Faça login, crie um grupo e uma tarefa atribuída à sua conta com prazo para amanhã.
5. Envie a requisição abaixo usando a chave local. No PowerShell do Windows, use `curl.exe` no lugar de `curl`.

```bash
curl -i -X POST http://localhost:3333/api/internal/reminders -H "X-Reminder-Key: COLE_SUA_CHAVE_LOCAL"
```

6. Abra o Mailpit em <http://localhost:8025> e confira os links do e-mail. Repita o disparo. A segunda chamada deverá retornar `{"sent":0,"failed":0}` para o mesmo conjunto. A rotina registra um envio por usuário e data e cada tarefa por ID e prazo. Uma falha de SMTP permite nova tentativa e o processamento dos demais usuários continua.

### Publicação

No Render, adicione `REMINDER_JOB_SECRET` nas variáveis do backend e configure SMTP e `APP_URL` com os dados da aplicação publicada. No GitHub, em **Settings → Secrets and variables → Actions**, cadastre o secret `REMINDER_JOB_SECRET` com o mesmo valor e a variável `TASKFLOW_URL` com a URL pública do serviço Render, sem o sufixo `/api`.

O workflow `.github/workflows/reminders.yml` dispara diariamente às 11h17 UTC (8h17 em São Paulo) na branch padrão. A opção **Run workflow** em **Actions → Lembretes de prazo** permite rodar a demonstração manualmente após a publicação.

Rode `npm test`, `npm run lint -w @taskflow/frontend` e `npm run build`. Os testes do backend usam o banco separado `taskflow_test` configurado pelo Docker Compose.
