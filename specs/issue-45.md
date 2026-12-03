# Spec: #45 Auth middleware reports database errors as "Invalid token"

Status: draft
Issue: https://github.com/peter-85/to-do-app-node/issues/45

## Goal

Make the auth middleware tell a bad token (401) apart from a failed database lookup (server error, logged), so a database outage no longer looks like a logout.

## Requirements

- An invalid, malformed, or expired JWT on a `/todos` request returns `401` with `{ message: "Invalid token" }`, as today.
- A request with no token still returns `401` with `{ message: "No token provided" }`, as today.
- A token that verifies but whose user lookup finds no row (for example, the user was deleted) returns `401` with `{ message: "Invalid token" }`, as today.
- A database error during the user lookup does not return `401`. It is logged on the server with `console.error`, including the error, and the response is `503` with `{ message: "Internal server error" }` (see Q1).
- The database error path does not expose the error message or stack trace in the response.
- The `jwt.verify` failure path and the user lookup failure path are handled separately, so a JWT error is never reported as a database error and vice versa.
- On success, the middleware still sets `req.userId` and calls `next()`.

## Acceptance criteria

- `GET /todos` with a malformed token (for example `Bearer not-a-jwt`) returns `401` with `{ message: "Invalid token" }`.
- `GET /todos` with an expired JWT signed with the correct secret returns `401` with `{ message: "Invalid token" }`.
- `GET /todos` with a valid JWT for a user id that does not exist returns `401` with `{ message: "Invalid token" }`.
- `GET /todos` with a valid token while the user lookup throws returns `503` with `{ message: "Internal server error" }`, and the error is logged by `console.error`. Testable by stubbing the lookup to throw (see Q2).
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
- Any change to the frontend's logout behavior on `401`. The issue says clients log the user out on any 401. Fixing the client is a separate issue.

## Open questions

- **Q1:** For a database error during the user lookup, should the response be `503 { message: "Internal server error" }` (as the auth routes do) or should the error go to `next(error)`, which the app's error handler turns into `500 { message: "Internal server error" }`?
  - Proposed: `503 { message: "Internal server error" }` written directly in the middleware. It matches `src/routes/authRoutes.js` and the 503 wording in the issue.
  - Blocking: yes (it changes the status code clients see).
- **Q2:** How should the test make the user lookup fail? The test suite runs against a real database (`DATABASE_URL_TEST`), so there is no simple way to take it down.
  - Proposed: the implementer picks a small, clean way to force the lookup to throw (for example, a test-only stub on the lookup call). If no clean way exists, mark the database-error criterion as checked by hand and say so in the PR. Do not add a test-only export just for this.
  - Blocking: no (it affects how the test is written, not the behavior).
- **Q3:** If `JWT_SECRET` is not set on the server, `jwt.verify` throws. Should that stay a `401 Invalid token`, or become a server error?
  - Proposed: keep it as `401 Invalid token`, to avoid changing behavior in this issue. A missing secret is a deployment problem, and a separate issue can make it fail at startup.
  - Blocking: no (not covered by the issue and not likely in production, which requires `JWT_SECRET`).

## Decisions

_None yet._
