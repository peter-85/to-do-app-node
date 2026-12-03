# Spec: #45 Auth middleware reports database errors as "Invalid token"

Status: approved
Issue: https://github.com/peter-85/to-do-app-node/issues/45

## Goal

Make the auth middleware tell a bad token (401) apart from a failed database lookup (server error, logged), so a database outage no longer looks like a logout.

## Requirements

- An invalid, malformed, or expired JWT on a `/todos` request returns `401` with `{ message: "Invalid token" }`, as today.
- A request with no token still returns `401` with `{ message: "No token provided" }`, as today.
- A token that verifies but whose user lookup finds no row (for example, the user was deleted) returns `401` with `{ message: "Invalid token" }`, as today.
- A database error during the user lookup does not return `401`. It is logged on the server with `console.error`, including the error, and the response is `503` with `{ message: "Internal server error" }`.
- The database error path does not expose the error message or stack trace in the response.
- The `jwt.verify` failure path and the user lookup failure path are handled separately, so a JWT error is never reported as a database error and vice versa.
- If `JWT_SECRET` is not set on the server, `jwt.verify` throws and the request returns `401` with `{ message: "Invalid token" }`, as today.
- On success, the middleware still sets `req.userId` and calls `next()`.

## Acceptance criteria

- `GET /todos` with a malformed token (for example `Bearer not-a-jwt`) returns `401` with `{ message: "Invalid token" }`.
- `GET /todos` with an expired JWT signed with the correct secret returns `401` with `{ message: "Invalid token" }`.
- `GET /todos` with a valid JWT for a user id that does not exist returns `401` with `{ message: "Invalid token" }`.
- `GET /todos` with a valid token while the user lookup throws returns `503` with `{ message: "Internal server error" }`, and the error is logged by `console.error`. Test it by stubbing the lookup to throw if a clean way exists; otherwise check it by hand and say so in the PR (see Decisions).
- The response body for the database error case contains neither the thrown error's message nor a stack trace.
- Existing tests in `test/api.test.js` (including "malformed Authorization headers return 401") still pass unchanged.

## Files likely affected

- `src/middleware/authMiddleware.js`: move the `jwt.verify` call and the user lookup into separate error handling. JWT errors return `401 Invalid token`. Lookup errors are logged and return `503 Internal server error`.
- `test/api.test.js`: add tests for the expired-token, unknown-user, and database-error cases in the acceptance criteria.

## Out of scope

- Changing the response for a missing token (`No token provided`) or the `Bearer` header parsing in `extractToken`.
- Changing the app-wide error handler in `src/app.js`.
- Changing the `/auth` routes or their 503 handling.
- Adding structured logging or a logging library. Use `console.error`, as the auth routes do.
- Changing the 401 response for a deleted user.
- Making a missing `JWT_SECRET` fail at startup or return a server error. A separate issue can cover that.
- Any change to the frontend's logout behavior on `401`. The issue says clients log the user out on any 401. Fixing the client is a separate issue.

## Open questions

_None._

## Decisions

- **Database error during the user lookup: which response?**
  `503 { message: "Internal server error" }`, written directly in the middleware, not `next(error)`. Decided by user, 2026-12-03.

- **How does the test make the user lookup fail?**
  The implementer picks a small, clean way to force the lookup to throw, such as a test-only stub on the lookup call. If no clean way exists, check the database-error criterion by hand and say so in the PR. Do not add a test-only export just for this. Decided by user, 2026-12-03.

- **Missing `JWT_SECRET`: 401 or server error?**
  Keep `401 Invalid token`, to avoid changing behavior in this issue. A missing secret is a deployment problem; a separate issue can make it fail at startup. Decided by user, 2026-12-03.
