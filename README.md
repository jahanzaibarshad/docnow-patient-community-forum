# DocNow Patient Community Forum

## Independent project configuration

Verification on **2 December 2026**: 90 (59 API + 31 React) tests pass, production build passes, and [cross-project isolation checks](docs/project-isolation-results.json) pass on a disposable replica set. The real DocNow Atlas connection currently fails during the TLS handshake; its network/cluster settings need verification. Earlier successful Atlas/manual acceptance documented below is historical.

DocNow pins its MongoDB database to `docnow_forum`, independently of the database path in the URI. Collections: users, posts, replies, likes, notifications and reports. A `users` collection in another database is separate data. Use a dedicated database user restricted to `readWrite` on `docnow_forum` and a unique private JWT secret.

Local API: http://127.0.0.1:5002; frontend: http://127.0.0.1:5176; session identifier: `docnow_session_token (localStorage)`. Run `npm ci` and `npm run dev` from this repository. No other project's code, server, environment file or installed dependencies are required. Sharing a cluster shares infrastructure availability; separate databases still isolate application collections. Separate clusters are needed if independent infrastructure availability is required.

MERN patient-community forum for **DocNow Telehealth**. This is a sample-data project, not a live clinical service. Tasks 1–3 implement JWT accounts, a newest-first React feed, public/private posts, automatic infinite scroll, likes, replies, polling notifications and basic moderator review. The dedicated DocNow Atlas connection is verified and the owner completed local account, feed, interaction and moderator acceptance. Live deployment and demo recording are deferred at the owner's request.

Repository: https://github.com/jahanzaibarshad/docnow-patient-community-forum

## Handover status

Source and run instructions are provided for local review. The API and frontend health checks returned 200 against the separate DocNow Atlas cluster. The owner reported all manual tests passed, including moderator review. Automated checks are documented separately below. Hosting and demo recording are intentionally deferred; this is not a claim of live clinical production readiness.

## Task 3 acceptance and usage

Verified on **26 November 2026**: **90 automated tests pass** (59 backend + 31 React), production build and formatting checks pass, and dependency audit reports **0 vulnerabilities**. Real Edge checks passed for two-account interactions, polling/read persistence, report/moderator hiding and 320/390/768/1440 layouts on an isolated replica set. See [Task 3 browser evidence](docs/task3-browser-results.json). These checks do not verify the real Atlas connection or hosting.

| Requirement             | Implementation                                                                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Like/unlike with counts | Idempotent PUT/DELETE reactions, unique member/post index and atomic counter updates.                                             |
| Replies below posts     | Expand Replies, page through saved history, submit a reply and show the saved result.                                             |
| New-interaction badge   | The post owner receives notifications for other members' likes/replies; the bell polls every 30 seconds while the tab is visible. |
| Permissions             | Every operation checks public-or-owned visibility. Hidden posts are excluded from member reads, interactions and notifications.   |
| Basic moderation        | Members report posts; privately provisioned moderators review, dismiss or explicitly confirm hiding a post.                       |

1. Sign in with two generated sample accounts in separate browser profiles/private windows. Account A creates a public post; account B refreshes its feed and presses **Like**, then presses it again to unlike.
2. Press **Replies**, read saved messages, and use **Load more replies** for conversations longer than 20 replies. Type a generated response and press **Send reply**. Failed submissions preserve the draft and reuse the reply request ID when retrying the same text, preventing duplicate saved replies.
3. Keep account A's tab visible. Within the next polling cycle, its notification bell displays B's new interaction. Opening the panel refreshes it; **Mark displayed read** marks only those displayed items, preserving newly arriving/unseen notices. Read state survives reload.
4. Self-interactions do not notify their author. Unliking withdraws that like's notice. Notifications are paginated, scoped to their recipient and filtered against current post access. Polling pauses in hidden tabs and resumes immediately when visible; unmount aborts requests and removes timers/listeners.
5. **Report post** accepts a reason and optional details. A moderator uses **Moderator review**, then **Dismiss** or **Hide post → Confirm hide**. Hidden content is retained for review, excluded from refreshed member feeds/history, and rejects subsequent member interactions. Already loaded text in another tab disappears on its next refresh; there is no push-removal service.

Like/reply changes, counts and their notification are committed together in a MongoDB transaction. Concurrent operations use a per-post database write conflict boundary, and retried reply submissions use a unique client request ID. A failed notification write rolls the interaction back rather than reporting an error for a partly saved interaction. This requires a replica set, including MongoDB Atlas, rather than standalone MongoDB.

### Provisioning a moderator

First register the intended sample moderator using the normal app. From an authorized local terminal, set its email privately and run:

```powershell
$env:MODERATOR_EMAIL = 'moderator@example.test'
npm run grant-moderator
Remove-Item Env:MODERATOR_EMAIL
```

Sign in again to refresh the UI role. There is no default moderator/password and public signup cannot select a role. Moderators can inspect reported private content; the UI's **Only you** describes member access, with this explicit moderation exception.

### Task 3 API additions

All routes require a Bearer token. Numbered lists accept `page` and `limit` (maximum 20).

| Method | Endpoint                    | Request / response                                                                                                                             |
| ------ | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| PUT    | /api/posts/:id/like         | Empty body; `{ liked: true, likeCount }`; repeated PUT does not add another like.                                                              |
| DELETE | /api/posts/:id/like         | Empty body; `{ liked: false, likeCount }`; repeated DELETE is safe.                                                                            |
| POST   | /api/posts/:id/replies      | `{ body, clientReplyId? }`; UUID recommended. New: 201 `{ reply, replyCount }`; same saved request: 200; reused UUID with different text: 409. |
| GET    | /api/notifications          | `{ notifications, unreadCount, pagination }`; only the current recipient's accessible items.                                                   |
| PATCH  | /api/notifications/read     | `{ ids: [notificationId] }`, 1–20 IDs; `{ updated }`; foreign IDs cannot change another account.                                               |
| POST   | /api/posts/:id/reports      | `{ reason, detail? }`; reason privacy/harmful/spam/other; 200 saved report; one report per member/post.                                        |
| GET    | /api/moderation/reports     | Moderator only; open report list with post content and pagination.                                                                             |
| PATCH  | /api/moderation/reports/:id | Moderator only; `{ action: "hide" }` or `{ action: "dismiss" }`; already reviewed: 409.                                                        |

Post reads include `likeCount`, `replyCount` and the current member's `liked` flag. API errors use `{ message }`: validation 400, missing/expired authentication 401, moderator permission 403, inaccessible/missing post 404, request conflict 409 and rate limiting 429.

## Task 2 acceptance

| Mentor criterion                           | Implementation                                                                                                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Login page signs in and stores token       | React forms use the real auth API; only the JWT is saved in localStorage, matching the brief. Saved sessions are verified through /api/auth/me.                                |
| Feed displays posts newest first           | API sorts by createdAt descending then ID; React merges/deduplicates rows in the same order.                                                                                   |
| Bottom scrolling automatically loads posts | IntersectionObserver watches a sentinel with a 240px lead; next cursor pages load without a Load More button. A scroll/resize fallback supports browsers without the observer. |
| Loading and error states work              | Initial/next-page loading, empty/end states, retained existing rows on paging failure, explicit retry and expired-session handling are implemented.                            |

Task 2 verification on **26 November 2026**: **66 tests pass** (47 backend + 19 React), frontend production build passes, and real Edge browser acceptance passed using an isolated disposable MongoDB instance. See [browser report](docs/task2-browser-results.json). Subsequently, the dedicated DocNow Atlas connection was verified and local manual acceptance passed. No deployment or demo URL is claimed.

## Using the React app

1. Complete the private environment setup below and start the API. Open http://127.0.0.1:5176 after starting the React client.
2. Use **Create an account** for a generated sample user, or **Sign in** with an existing sample account. A successful login stores the JWT; reload checks it with the API before showing private content.
3. The community feed shows public posts plus the signed-in user's private notes, newest first. Scroll toward the bottom: batches of at most 20 load automatically, with a loading message. At the end, the page says you are caught up.
4. **Start a conversation** opens the composer. Enter a title/message and choose **Community members** or **Only me**. Publish refreshes the feed from its newest page. Private posts are enforced by backend ownership checks, not hidden only by CSS.
5. On a paging failure, existing posts stay readable. **Retry feed** retries the failed cursor. **Refresh feed** starts from the latest posts. Failed composer submissions preserve the in-memory draft and advise checking the feed before retrying uncertain delivery; draft text does not survive a full reload or logout.
6. **Sign out** removes this app's token. Storage events synchronize account changes/logout across tabs. Invalid/expired tokens return to sign-in. Network failures preserve the token and offer retry instead of claiming the session expired.

Likes, replies and the notification bell are available as documented above. The auth-screen conversation illustration is decorative sample copy; actual feed posts always come from the API. There is no runtime fake-data fallback.

### Infinite-scroll contract and limits

The client first requests `GET /api/posts?limit=20`, then `GET /api/posts?limit=20&before=<nextCursor>`. The next cursor is the last returned post ID. The API authorizes that anchor and fetches strictly older `(createdAt, _id)` rows. A new post arriving between requests does not shift existing cursor boundaries; refresh or publishing a post starts a fresh feed. Missing/private/invalid cursors return 400 and can be recovered with Refresh feed. Administrative deletion/backdated insertion can affect historical results; this is not a database transaction snapshot.

A synchronous request lock prevents concurrent observer requests; every page is deduplicated by post ID. Effect cleanup aborts requests and disconnects observers, and generation guards ignore stale responses (including React Strict Mode remounts). Nonadvancing cursors stop with an error instead of looping. When using a cursor, pagination total/pages describe the remaining older subset; `hasMore` and `nextCursor` drive the UI. Numbered page requests remain supported; do not combine `before` with `page > 1`.

### Session storage

Only `docnow_session_token` is stored in localStorage; passwords, user profiles and post bodies are not persisted there. React renders user text normally, never as raw HTML. This implements the brief's explicit token-storage requirement and inherits localStorage's XSS exposure; use generated sample data only. Logout is client-side removal, not server-side JWT revocation; an independently copied token remains valid until its one-hour expiry. Disallowed browser storage shows a clear login error. No refresh token or password-reset flow is implemented in Tasks 1-2.

Task 2 files: [App.jsx](client/src/App.jsx), [Feed.jsx](client/src/Feed.jsx), [Axios API](client/src/api.js), [session storage](client/src/session.js), [responsive styles](client/src/styles.css), [Vite proxy/test configuration](client/vite.config.js).

## Task 1 acceptance

| Mentor criterion                       | Implementation                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Register/login return valid JWTs       | POST /api/auth/register and /api/auth/login return signed one-hour Bearer tokens and a safe user profile.    |
| Creating posts requires authentication | POST /api/posts validates the JWT and derives the author from the authenticated account.                     |
| Replies link to a valid post           | POST /api/posts/:id/replies checks the post exists and is visible before saving the reply with that post ID. |
| Invalid inputs return clear 400s       | Strict schemas reject unknown fields, malformed IDs, missing/oversized text and invalid credentials syntax.  |

## Setup

Requirements: Node 20.19+ in the 20.x line, or Node 22.12+, npm and MongoDB Atlas or a local MongoDB replica set with transaction support. Runtime selects the dedicated `docnow_forum` database. The current owner's folder is `E:\Intership-project-3`; reviewers may use any folder.

```sh
npm ci
```

PowerShell first-time environment setup:

```powershell
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
```

On macOS/Linux: `test -f server/.env || cp server/.env.example server/.env`.

Privately configure:

```dotenv
NODE_ENV=development
PORT=5002
CLIENT_URL=http://127.0.0.1:5176
MONGODB_URI=mongodb+srv://<docnow_user>:<url_encoded_password>@<cluster>/docnow_forum?retryWrites=true&w=majority
JWT_SECRET=<random_secret_at_least_32_characters>
```

Generate the secret locally with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. Use a dedicated Atlas user with read/write access to `docnow_forum` and allow your current IP. Do not put actual credentials in `.env.example`, Git, screenshots or submission notes. Runtime does not create temporary/demo databases as a fallback.

For stable manual testing, use two terminals from the project root:

```sh
# Terminal 1: API
npm start
```

```sh
# Terminal 2: React
npm run dev:client
```

Website: http://127.0.0.1:5176/. API readiness: http://127.0.0.1:5002/api/health. Vite proxies /api to port 5002. Use 127.0.0.1 consistently instead of mixing it with localhost.

Alternatively, `npm run dev` starts React and the watching backend together; editing backend files restarts the API and can interrupt requests. `npm run build` creates the frontend bundle in client/dist for later hosting. The API does not yet serve this bundle; hosting integration is Task 4. The dedicated DocNow Atlas connection has been verified locally; each reviewer must supply their own private configuration. Without a configured database, the login UI can open but authentication/feed cannot work; errors are shown rather than generated posts.

## API reference

JSON bodies; use `Authorization: Bearer <token>` for every protected route. Tokens are returned explicitly to match the brief's frontend authentication flow. Password hashes are never returned. Post/reply author fields expose display name and ID, not other users' email.

| Method | Endpoint                               | Body / result                                                               |
| ------ | -------------------------------------- | --------------------------------------------------------------------------- |
| GET    | /api/health                            | 200 connected, 503 disconnected; no token required.                         |
| POST   | /api/auth/register                     | `{ name, email, password }` -> 201 `{ token, tokenType, expiresIn, user }`. |
| POST   | /api/auth/login                        | `{ email, password }` -> 200 same auth shape.                               |
| GET    | /api/auth/me                           | 200 `{ user }` for the authenticated account.                               |
| POST   | /api/posts                             | `{ title, body, visibility? }` -> 201 `{ post }`.                           |
| GET    | /api/posts?page=1&limit=20             | Visible posts, newest first; `{ posts, pagination }`.                       |
| GET    | /api/posts/:id                         | 200 `{ post }` if public or owned.                                          |
| POST   | /api/posts/:id/replies                 | `{ body, clientReplyId? }` -> 201 `{ reply, replyCount }`; retry 200.       |
| GET    | /api/posts/:id/replies?page=1&limit=20 | Oldest-first visible post replies; `{ replies, pagination }`.               |

Validation: name 2-80 characters, title 3-160, post body 1-5000, reply body 1-2000, password minimum 10 characters/maximum 72 UTF-8 bytes. Emails are unique and case-insensitive. Text is trimmed. `visibility` defaults to `public` and can be `private`. Unknown fields, supplied author identities and Mongo operator objects are rejected. Pagination defaults to 20 rows; limit 1-20, page 1-10000. Exact counts, `hasMore` and `nextCursor` support the feed. The post-list endpoint also accepts an optional authorized `before` cursor as documented above; reply pagination remains page-based.

All content routes require login. A signed-in user sees public posts plus their own private posts. Replies inherit the parent post's visibility; another user cannot read/reply to a private post by guessing its ID. Missing and inaccessible posts both return 404. There is no role elevation, deletion or visibility-changing endpoint in Task 1.

Errors use `{ "message": "Readable explanation" }`: 400 invalid input, 401 invalid/expired/missing token, 403 wrong browser origin, 404 missing/inaccessible resource, 409 duplicate email, 413 body too large, 415 compressed JSON, 429 throttled, sanitized 500 unexpected errors. Login errors do not disclose whether the email exists.

## Postman walkthrough

1. POST `/api/auth/register` with `{ "name": "Demo User", "email": "demo@example.com", "password": "Generated-demo-password42" }`. Use generated sample credentials only.
2. Copy `token` from the response into Postman's Authorization -> Bearer Token for protected requests.
3. POST `/api/posts` with `{ "title": "Sample wellness question", "body": "Generated sample discussion.", "visibility": "public" }`. Save `post._id`.
4. POST `/api/posts/<post_id>/replies` with `{ "body": "Generated supportive reply." }`. Confirm the saved `reply.post` equals the parent ID.
5. GET `/api/posts` and `/api/posts/<post_id>/replies` to inspect persisted results. Login with the same account through `/api/auth/login` and test `/api/auth/me`.
6. Repeat without a token (401), with blank text (400), invalid post ID (400), nonexistent ID (404) and duplicate email (409).
7. Create a private post, register a second sample user and confirm they cannot list/read/reply to that private post. The owner can access it.

These are reproducible manual instructions; automated checks below use actual requests/database writes. No claim of a completed manual Postman session is made.

## Tests and security

Task 1 implementation verification on 24 November 2026: **45 integration tests passed**, including auth, persistence, ownership/privacy, validation and security controls. Dependency audit reported **0 vulnerabilities** at verification. Real Atlas connection and owner-reported local manual acceptance subsequently passed. The Postman walkthrough below remains available for independent review.

```sh
npm test
npm run test:server
npm run test:client
npm run build
npm run format:check
npm audit
```

Backend tests use Node's built-in runner, Supertest and a disposable MongoDB instance. React tests use Vitest, Testing Library and a controlled observer/API; separate actual browser checks use the real Express/MongoDB API. They do not load `.env` or use the real Atlas URI. The first run may download a Mongo test binary. Optional `MONGOMS_DOWNLOAD_DIR` sets its binary cache; `TEST_DB_ROOT` sets temporary database directory location. Only uniquely created test scratch data is removed after tests.

Controls: bcrypt cost 12, explicit JWT issuer/audience/HS256/expiry and database account checks, strict inputs, scoped queries, bounded bodies/pages, Helmet, no-store responses, exact browser origin and rate limits (300 requests/15 minutes/IP, signup/login share 15 attempts/15 minutes/IP). Limits are process-local. Tokens expire after one hour; Task 1 has no refresh token, server logout revocation or password reset endpoint. Never log tokens or render user text as raw HTML. The implemented localStorage frontend requirement needs careful XSS handling; no real patient data should be entered.

## Structure and next tasks

```text
server/src/models.js       User, Post, Reply schemas/indexes
server/src/auth.js         JWT issuance/authentication
server/src/validation.js   Strict input schemas and HTTP errors
server/src/app.js          REST API, permissions and middleware
server/src/database.js     Dedicated DocNow connection
server/src/interactions.js Likes, reply transactions, notifications and moderation
server/scripts/grant-moderator.js Private role provisioning
server/src/server.js       Startup and graceful shutdown
server/test/api.test.js    Isolated endpoint/privacy/security checks
server/.env.example       Blank configuration template
client/src/App.jsx        Login/signup and verified session restore
client/src/Feed.jsx       Cursor feed, infinite scroll and composer
client/src/PostCard.jsx   Likes, replies and reporting
client/src/Notifications.jsx Polling bell and persisted read state
client/src/Moderation.jsx Moderator report review
client/src/api.js         Axios API integration
client/src/session.js     JWT-only localStorage handling
client/src/styles.css     Responsive community layout
client/src/test/          Account/feed interaction tests
client/vite.config.js     Dev API proxy, build and test configuration
docs/                    Dated isolated browser acceptance evidence
TASKS.md                  Two-phase roadmap and task checklist
```

Local implementation and Atlas acceptance are complete. Source handover is through the public repository linked above. Deployment and demo recording are deferred at the owner's request. See [deployment handover](docs/DEPLOYMENT.md). No other project's source or private configuration is reused.

## Task 1 submission note

I implemented JWT registration/login and validated User, Post and Reply models for the DocNow forum. Authenticated users can create posts and replies, while private posts and their replies remain accessible only to their owner. Author identity comes from the token rather than the request. The main challenge was consistently enforcing permissions across lists, individual posts and reply endpoints. All 45 isolated integration tests pass. The dedicated Atlas connection and owner-reported local acceptance have since passed; source is provided in the linked public DocNow repository.

## Task 2 submission note

I built the DocNow React account screens and community feed with JWT persistence, newest-first posts, public/private post creation and automatic infinite scroll. The main challenges were preventing repeated observer requests, ignoring stale responses during unmounts, and keeping pagination stable while newer posts arrive. Cursor paging and post-ID deduplication address these cases. Task 2 verification passed 47 backend and 19 React tests; real browser checks verified signup, 20/40/45 automatic loading, reload, private visibility and mobile layouts on an isolated database. The dedicated Atlas connection and owner-reported local acceptance have since passed; source is in the linked DocNow repository. Task 3 subsequently added likes, reply UI and notifications.

## Task 3 submission note

I implemented permission-checked like/unlike counts, paginated replies with retry-safe submission, and a notification bell that polls for new likes/replies. The main challenge was making interactions, counters and notifications commit together under concurrent requests while preventing stale client responses and duplicate polling. I also added report/dismiss/hide moderation with private role provisioning. Automated tests use an isolated replica set; the dedicated Atlas connection and owner-reported manual acceptance have since passed. Source is provided in the linked public repository; hosting and demo recording are deferred.
