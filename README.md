# To Do app

A small REST API for a to-do list, built with **Express 5** and **Prisma 8** on **PostgreSQL**.

Users can register, log in with JWT authentication, and manage their own private list of
todos. A minimal static frontend is served straight from the API, so the whole app runs
from a single process.

The app itself is deliberately small. Most of the interesting part is **how it is
developed**: with **SpecPilot**, a set of GitHub Actions workflows driven by Claude,
an issue goes from a one-line request to a written spec, an implementation, and a
reviewed pull request. A human only answers questions and merges.

- [SpecPilot: AI-driven development](#specpilot-ai-driven-development)
- [Tech stack](#tech-stack) · [Getting started](#getting-started) · [API](#api) · [Docker](#docker)

## SpecPilot: AI-driven development

[SpecPilot](https://github.com/peter-85/spec-pilot) is a Claude Code plugin plus an Agent
SDK runner. In this repository it runs entirely in GitHub Actions and is controlled
through **issue labels and comments**. No local setup is needed to use it.

### The pipeline

```mermaid
flowchart LR
    A[Issue] -->|label: specpilot| B[Spec workflow<br/>Claude writes<br/>specs/issue-N.md]
    B -->|open questions| C{Blocking<br/>questions?}
    C -->|yes: spec:needs-input| D[Human answers<br/>in a comment]
    D --> E[Revise workflow<br/>Claude updates the spec]
    E --> C
    C -->|no: spec:approved| F[Implement workflow<br/>Agent writes code + tests]
    F -->|tests pass| G[Pull request]
    G --> H[Review workflow<br/>Claude checks code<br/>against the spec]
    H --> I[Human merges]
    I -->|push to main| J[Memory index<br/>specs, PRs, reviews<br/>become searchable]
    J -.->|context for| B
```

| Step | Workflow | Trigger | What the AI does | Model |
| ---- | -------- | ------- | ---------------- | ----- |
| 1. Spec | [`specpilot-spec.yml`](.github/workflows/specpilot-spec.yml) | Issue gets the `specpilot` label | Reads the issue and the codebase, searches project memory for related past work, and writes `specs/issue-<n>.md` on branch `specpilot/issue-<n>`: goal, requirements, acceptance criteria, files likely affected, out of scope and numbered open questions. Posts the questions on the issue. | Sonnet (Haiku with `model:haiku`) |
| 2. Revise | [`specpilot-revise.yml`](.github/workflows/specpilot-revise.yml) | Owner, member or collaborator comments on an issue labeled `spec:needs-input` | Applies the answers to the spec and posts a summary of what changed. If an answer is unclear or contradicts another, it asks a follow-up question instead of guessing. | Sonnet (Haiku with `model:haiku`) |
| 3. Implement | [`specpilot-implement.yml`](.github/workflows/specpilot-implement.yml) | Issue gets `spec:approved` | Plans and implements the approved spec on the spec branch, writes tests, and commits. The workflow re-runs the test suite against a real Postgres, pushes, and opens a pull request as the SpecPilot GitHub App, with the agent's plan in the description. | Sonnet (Haiku with `model:haiku`) |
| 4. Review | [`specpilot-review.yml`](.github/workflows/specpilot-review.yml) | PR from a `specpilot/` branch is opened, updated or reopened | Runs the `spec-reviewer` subagent, which checks the diff against the spec's acceptance criteria, decisions and out-of-scope list, and posts its report as a PR comment. | Sonnet |
| 5. Memory | [`specpilot-memory-index.yml`](.github/workflows/specpilot-memory-index.yml) | Push to `main`, issue closed, or by hand | Embeds specs, merged PRs, review reports and closed issues into a vector store, so later specs can build on earlier decisions. Only new or changed chunks are embedded. | Voyage embeddings |

The regular CI ([`prisma-deploy.yml`](.github/workflows/prisma-deploy.yml)) also runs on
every SpecPilot PR, so AI-written code goes through the same tests and deploy gate as
any other change.

### Using it

1. Open an issue that describes the change, in plain language.
2. Optional: add the `model:haiku` label first to run the spec, revise and implement steps
   on Haiku instead of Sonnet (cheaper). Reviews always use Sonnet.
3. Add the `specpilot` label. A few minutes later the issue gets a comment linking the
   draft spec and listing its open questions, and the label becomes `spec:needs-input`
   (or `spec:approved` if nothing blocks).
4. Answer all the questions in **one new comment**, for example
   `Q1: accept proposed. Q2: reject with 400.` Editing an existing comment does not start
   a run, and every new comment from someone with access starts a paid run while the
   issue has `spec:needs-input`.
5. Repeat until the label changes to `spec:approved`. Implementation starts on its own,
   and a pull request appears on the issue when it is done.
6. Read the review comment on the PR, check the diff and merge. Merging closes the issue
   and updates project memory.

### Example: issue #45

[Issue #45](https://github.com/peter-85/to-do-app-node/issues/45) reported that the auth
middleware answered a database outage with `401 Invalid token`, which looked to users
like being logged out. The history shows each step of the pipeline:

```
5b60203 docs(spec): draft spec for #45                       ← spec workflow
f548d6c docs(spec): revise spec for #45 with answers         ← revise workflow
7256b24 fix: database errors in auth return 503, not 401     ← implement workflow
11bde0d Merge pull request #46 from specpilot/issue-45       ← reviewed, merged by a human
```

The resulting spec, [`specs/issue-45.md`](specs/issue-45.md), shows the format: testable
acceptance criteria, an explicit out-of-scope list, and a record of the decisions made
while answering the questions. Every spec in [`specs/`](specs/) was produced this way.

### Guardrails

Letting an agent write code and push branches needs limits. These are enforced by the
workflows, not left to the prompt:

- **Narrow write scope.** The spec and revise jobs may change only `specs/issue-<n>.md`; a
  check step fails the run if anything else changed, and the workflow (not the model)
  does the commit and push. The implement job fails if the agent touches `specs/` or
  `.github/`, leaves uncommitted changes, or makes no commits.
- **Allow-listed tools.** The spec, revise and review steps each get an explicit
  `--allowedTools` list. The reviewer can only read files and run `git diff`, `git log`
  and a few `gh pr` commands.
- **Trust, but verify.** Whatever the agent reports, the workflow runs `npm test` itself
  before pushing, and CI runs the tests again on the PR.
- **Budgets.** Every run has a turn limit and a timeout; implementation is also capped at
  $1 per run.
- **No unattended questions.** In CI the model is told never to wait for input. When it
  is unsure, it writes a question to the issue and stops.
- **Only trusted people can steer it.** Revisions start only for comments from the owner,
  members or collaborators.
- **One run per issue at a time.** Spec, revise and implement share a concurrency group
  per issue, so runs queue instead of racing on the same branch.
- **A human merges.** Nothing is merged automatically.

### Cost visibility

Every run writes its model, outcome, cost in USD, number of turns and duration to the
run's **Summary** page in the Actions tab, so each issue's AI cost can be tracked.

### Setup

The workflows need these repository secrets:

| Secret | Used by |
| ------ | ------- |
| `ANTHROPIC_API_KEY` | spec, revise, implement, review |
| `SPECPILOT_APP_ID`, `SPECPILOT_APP_PRIVATE_KEY` | spec, revise, implement. A GitHub App token is needed because labels and PRs created with the default `GITHUB_TOKEN` do not trigger other workflows. |
| `MEMORY_DATABASE_URL`, `VOYAGE_API_KEY` | memory index, and memory search in the spec step |

The labels `specpilot`, `spec:needs-input`, `spec:approved` and `model:haiku` must exist
in the repository. `issues` and `issue_comment` workflows always run from the default
branch, so changes to them take effect only after merging.

### Working with Claude locally

[`CLAUDE.md`](CLAUDE.md) is the project's instruction file for Claude Code: commands, the
Prisma 8 API, deploy rules and invariants such as "every todo query is scoped by
`userId`". The CI agents read it too, which keeps local and automated work consistent.
With the SpecPilot plugin installed, `/specpilot:write-spec <n>` writes a spec from your
terminal, and the `spec-reviewer` subagent can check a branch before you open a PR.

## Tech stack

| Concern           | Choice                                                            |
| ----------------- | ----------------------------------------------------------------- |
| Runtime           | Node.js 24 (strips TypeScript types natively; no build needed to run from source) |
| Web framework     | Express 5                                                          |
| ORM               | Prisma 8 (`@prisma/orm-postgres`)                                 |
| Database          | PostgreSQL (managed Prisma Postgres)                              |
| Authentication    | JWT (`jsonwebtoken`), sent in the `Authorization` header           |
| Password storage  | bcrypt hashes (`bcryptjs`)                                        |
| Configuration     | `dotenv`                                                           |

## Requirements

- **Node.js 24 or newer.** The Prisma client lives in `src/prisma/db.ts` and is imported
  directly from JavaScript. Node 24 removes the TypeScript types at load time, so
  running from source needs no compile step and there is no `tsc` in the pipeline. Only
  the Prisma Compute deploy uses a build (`npm run build`, with esbuild).
- A PostgreSQL database you can reach over the network.

## Getting started

```bash
# 1. Install dependencies
npm install

# 2. Create your .env file (see the next section)
#    .env is git-ignored and must never be committed.

# 3. Make sure the database schema matches the contract
npx prisma db update

# 4. Start the app with auto-reload
npm run dev
```

The server listens on <http://localhost:8080> and serves the frontend from there.

### Environment variables

`DATABASE_URL` and `JWT_SECRET` are required. The app reads them from `.env` locally, or from the real
process environment when deployed.

| Variable       | Description                                                                 |
| -------------- | --------------------------------------------------------------------------- |
| `DATABASE_URL` | PostgreSQL connection string, e.g. `postgres://user:password@host:5432/dbname` |
| `JWT_SECRET`   | Long random string used to sign and verify JWTs                             |
| `PORT`         | Optional. Defaults to `8080`.                                               |
| `DATABASE_URL_TEST` | Only for `npm test`. A separate test database; never the development or production one |

Create the file by hand:

```ini
DATABASE_URL="postgres://user:password@host:5432/dbname"
JWT_SECRET="replace-me-with-a-long-random-string"
```

> `.env` is listed in `.gitignore`. Keep it that way — if a real credential ever lands in
> a commit, rotate it, because deleting the file in a later commit does **not** remove it
> from the repository history.

## npm scripts

| Script                 | What it does                                              |
| ---------------------- | --------------------------------------------------------- |
| `npm run dev`          | Starts the server with `--watch` and loads `.env`          |
| `npm run build`        | Bundles the app into `dist/` for Prisma Compute            |
| `npm start`            | Runs the build output (`dist/server.mjs`) without loading `.env`; run `npm run build` first |
| `npm test`             | Runs the API tests in `test/` against `DATABASE_URL_TEST`  |
| `npm run contract:emit`| Regenerates the Prisma 8 artifacts from the contract       |

## Prisma 8 notes

Prisma 8 is contract-first and no longer generates a client into `node_modules`.

- The data model lives in [`src/prisma/contract.prisma`](src/prisma/contract.prisma).
- [`src/prisma/db.ts`](src/prisma/db.ts) builds the client with `postgres({ contract, url })`
  from `@prisma/orm-postgres/runtime` and exports it as `db`. Every route imports `db`
  from there.
- Queries are reached through `db.orm.<namespace>.<Model>`, for example
  `db.orm.public.User` and `db.orm.public.Todo`.
- Writes take the fields directly (no `data` wrapper) and return the full row:

  ```js
  const todo = await db.orm.public.Todo.create({ task, userId });
  ```

- Multi-step writes go through a transaction that commits on return and rolls back on
  throw:

  ```js
  const user = await db.transaction(async (tx) => {
    const created = await tx.orm.public.User.create({ username, password });
    await tx.orm.public.Todo.create({ task: DEFAULT_TODO, userId: created.id });
    return created;
  });
  ```

- Constraint violations surface as `SqlQueryError` with a `sqlState` (for example
  `23505` for a duplicate key) rather than Prisma 7's `P2002`.

After editing the contract, regenerate the artifacts and commit both `contract.json` and
`contract.d.ts` alongside the schema change:

```bash
npm run contract:emit
```

Schema changes are then applied to the database with `npx prisma db update` (or
`npx prisma db migrate` when applying planned migrations). Both read `DATABASE_URL` from
`.env` through [`prisma.config.ts`](prisma.config.ts); pass `--db <url>` to target a
different database, and `--dry-run` to preview the operations first.

## API

All todo routes require an `Authorization: Bearer <token>` header, where `<token>` is the
JWT returned by register or login. The raw JWT without the `Bearer` prefix is still
accepted for backward compatibility, for now.

| Method   | Endpoint         | Auth | Body                          | Success | Notes                                |
| -------- | ---------------- | ---- | ----------------------------- | ------- | ------------------------------------ |
| `POST`   | `/auth/register` | No   | `{ username, password }`      | `201`   | Returns `{ token }`; also creates the user's first todo |
| `POST`   | `/auth/login`    | No   | `{ username, password }`      | `200`   | Returns `{ token }`                  |
| `GET`    | `/todos`         | Yes  | —                             | `200`   | Returns only the caller's todos      |
| `POST`   | `/todos`         | Yes  | `{ task, dueDate? }`          | `200`   | Creates a todo for the caller; `409` `Todo already exists` if the caller already has a todo with the same trimmed `task` |
| `PUT`    | `/todos/:id`     | Yes  | `{ task?, dueDate?, completed? }` | `200` | Updates only the fields sent; `404` if the todo is not the caller's; `409` `Todo already exists` if renaming to a `task` the caller already has |
| `DELETE` | `/todos/:id`     | Yes  | —                             | `200`   | `404` if the todo is not the caller's |

`PUT /todos/:id` needs at least one of `task`, `dueDate` and `completed`, and returns `400`
with a message when the body is invalid: `Nothing to update` (none of them sent),
`Invalid task` (not a string, or empty after trimming; the text is stored trimmed),
`Invalid dueDate` (same formats as `POST`; `null` clears the due date) or
`Invalid completed` (only `true`, `false`, `1` or `0`). If any field is invalid, nothing
is changed.

Both auth endpoints return `400` with a message when `username` or `password` is missing,
not a string or empty: `Username is required` or `Password is required` (the username is
trimmed on both endpoints; the password never is). Register also checks lengths:
`Username must be between 3 and 254 characters`, `Password must be at least 8 characters`
and `Password is too long (max 72 bytes)`. Login does not check lengths, so older accounts
can still sign in.

Login returns `404` for invalid credentials, and register returns `409` with
`Username already taken` if the username exists. Both return `503` if the database call
fails. Requests to `/todos` without a valid token get `401`.

## Docker

The image is built from [`Dockerfile`](Dockerfile) and runs with the production
dependencies only, as the unprivileged `node` user. Secrets are injected at run time and
are never baked into a layer.

```bash
docker compose up --build     # build and run on http://localhost:8080
```

[`docker-compose.yml`](docker-compose.yml) reads `.env` for `DATABASE_URL` and
`JWT_SECRET`, so the same credentials as local development are used. Set `PORT=8080` in
the container environment to match the published port.

> Docker is not required for local development — `npm run dev` is enough. The image is
> primarily there so the app can be deployed to any platform that builds from a
> Dockerfile (Render, Railway, Fly.io, Cloud Run, App Runner, and so on). Those platforms
> build the image for you, so no local Docker installation is needed.

## Project structure

```
├── CLAUDE.md               # instructions for Claude Code (local and in CI)
├── Dockerfile              # production image
├── docker-compose.yml      # local container run, reads .env
├── module.mjs              # Prisma Compute deploy declaration
├── prisma.config.ts        # points the Prisma CLI at the contract and the database
├── tsconfig.json           # type hints for editors; Node strips the types at runtime
├── migrations/             # Prisma 8 contract snapshots and refs
├── .github/workflows/      # tests and deploys, plus the five SpecPilot workflows
├── scripts/
│   └── build.mjs           # esbuild bundle for Prisma Compute
├── specs/                  # AI-written specs, one per issue (issue-<n>.md)
├── test/
│   └── api.test.js         # API tests
├── public/
│   ├── index.html          # static frontend served by the API
│   ├── styles.css
│   └── fanta.css
└── src/
    ├── app.js              # Express app, static assets, route mounting
    ├── server.js           # starts the app (listen)
    ├── service.mts         # Prisma Compute service and its database
    ├── middleware/
    │   └── authMiddleware.js   # verifies the JWT and loads the user
    ├── routes/
    │   ├── authRoutes.js       # register and login
    │   └── todoRoutes.js       # todo CRUD, scoped to the current user
    ├── utils/
    │   └── dueDate.js
    └── prisma/
        ├── contract.prisma     # data model (source of truth)
        ├── contract.json       # generated from the contract
        ├── contract.d.ts       # generated from the contract
        └── db.ts               # exports the shared `db` client
```

## License

ISC
