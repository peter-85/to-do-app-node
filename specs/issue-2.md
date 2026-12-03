# Spec: #2 Auth middleware reports database errors as "Invalid token"

Status: draft
Issue: https://github.com/peter-85/to-do-app-node/issues/2

## Goal

`authMiddleware` returns `401 Invalid token` only when the token itself is bad or its user no longer exists. A database or other unexpected error during authentication is logged server-side and returned as `503`, so clients do not log users out during an outage.

## Requirements

- `jwt.verify` runs in its own `try/catch`; only errors from it that are `JsonWebTokenError` (including its subclass `TokenExpiredError`) produce `401 { "message": "Invalid token" }`.
- The user lookup (`db.orm.public.User.select("id").first(...)`) runs outside the token `try/catch`, so a failure there is not mapped to `401`.
- A user lookup that returns no row still returns `401 { "message": "Invalid token" }`.
- A user lookup that throws (e.g. database unreachable, `SqlQueryError`) returns `503 { "message": "Internal server error" }`, matching the 503 body used in `src/routes/authRoutes.js`.
- Any error from `jwt.verify` that is not a `JsonWebTokenError` (for example a missing `JWT_SECRET`) returns `503` with the same body, not `401`.
- Every error that is returned as `503` is logged with `console.error` before the response is sent, following the pattern in `src/app.js`.
- The `401` responses for a missing token (`No token provided`) and for a malformed or invalid token (`Invalid token`) are unchanged.
- `req.userId` is set and `next()` is called only after both the token check and the user lookup succeed.

## Acceptance criteria

- `GET /todos` with an invalid token (e.g. `Bearer not-a-jwt`) returns `401` with `{ "message": "Invalid token" }` (existing test keeps passing).
- `GET /todos` with an expired token returns `401` with `{ "message": "Invalid token" }`.
- `GET /todos` with a valid token for a deleted user returns `401` with `{ "message": "Invalid token" }`.
- `GET /todos` with a valid token while the user lookup throws returns `503` with `{ "message": "Internal server error" }`, and does not return `401`.
- When the user lookup throws, the error is written to the server log (test can assert `console.error` was called).
- `GET /todos` with `JWT_SECRET` unset returns `503`, not `401`.
- `GET /todos` with no `Authorization` header returns `401` with `{ "message": "No token provided" }`.

## Files likely affected

- `src/middleware/authMiddleware.js`: split the single `try/catch` into a token-verification step (maps `JsonWebTokenError` to `401`, other errors to `503`) and a separate user-lookup step (throws become `503` with logging).
- `test/api.test.js`: add tests for the expired-token, deleted-user, and database-failure cases. The database-failure case needs a way to make the lookup throw (see Open questions Q4).

## Out of scope

- Passing errors to `next(error)` instead of responding in the middleware. The issue allows either; this spec picks the direct `503` response so the behaviour is visible without changing the app-level error handler.
- Changing the `401` body text or adding a `WWW-Authenticate` header.
- Changing `/auth/register` or `/auth/login` error handling.
- Retrying failed database queries or adding a health-check endpoint.
- Changing the token payload, expiry, or the raw-token / `Bearer` parsing in `extractToken`.

## Open questions

- **Q1:** Which JWT errors count as "invalid token" (`401`)? `jsonwebtoken` throws `JsonWebTokenError` (bad signature, malformed token, `invalid payload`), `TokenExpiredError`, and `NotBeforeError` (a `JsonWebTokenError` subclass), but also plain `Error` for configuration problems such as a missing secret.
  - Proposed: only `JsonWebTokenError` (which covers `TokenExpiredError` and `NotBeforeError`) returns `401`; any other error from `jwt.verify` is logged and returns `503`.
  - Blocking: yes

- **Q2:** What response body does a `503` use?
  - Proposed: `{ "message": "Internal server error" }`, the same body `src/routes/authRoutes.js` already uses for its `503` responses. The issue suggests `503` or `next(error)`; this spec chooses `503`, consistent with CLAUDE.md ("DB errors return 503").
  - Blocking: no

- **Q3:** What happens when a valid, signed token has a payload without a usable `id` (e.g. no `id` field, or a non-integer type)?
  - Proposed: treat it as an invalid token and return `401 { "message": "Invalid token" }` without querying the database. Today the lookup is run with whatever `decoded.id` is.
  - Blocking: yes

- **Q4:** How does the test suite simulate a database failure during the user lookup, given that tests run against `DATABASE_URL_TEST`?
  - Proposed: stub the `db` object's lookup in the test (e.g. with `t.mock` on the module, or by making the lookup reject through a small injectable helper). If that is not practical, cover this case manually and keep the automated tests to the `401` and `503` JWT-error paths.
  - Blocking: no

## Decisions

_None yet._
