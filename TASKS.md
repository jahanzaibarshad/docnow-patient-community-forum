# DocNow two-phase delivery checklist

Source: supplied five-page DocNow Patient Community Forum brief. Tasks remain sequential; this is a sample-data forum, not a live clinical service. Workspace: E:\Intership-project-3.

## Phase 1 - Foundation and feed

### Task 1 - Auth and Post/Reply API

- [x] Independent Node/Express workspace, environment example and port 5002.
- [x] User, Post and Reply Mongoose schemas with validation/indexes.
- [x] JWT register/login, bcrypt hashes and safe public account responses.
- [x] Authenticated POST /api/posts and POST /api/posts/:id/replies.
- [x] Public-or-owned post/reply permissions and bounded read endpoints.
- [x] Clear validation/auth/privacy errors and security middleware.
- [x] README setup, API contract and reproducible Postman walkthrough.
- [x] Dependencies installed; 45 isolated integration tests pass and npm audit reports zero vulnerabilities (24 November 2026).
- [x] Source/documentation formatting and syntax checks completed; task-specific submission note in README.
- [x] Dedicated DocNow Atlas connection verified; owner reports local authenticated acceptance passed.
- [x] Local manual acceptance reported by owner; public DocNow source handover and task notes prepared.

### Task 2 - React feed and infinite scroll

- [x] React/Vite app with signup/login, Axios, JWT localStorage persistence, verified session restore, cross-tab logout and invalid-session handling.
- [x] Newest-first feed and public/private post composer connected to the Task 1 REST API.
- [x] Automatic IntersectionObserver infinite scroll (scroll fallback), cursor-based paging, request/ID deduplication, retry and loading/error/empty/end states.
- [x] Responsive blue/teal UI; actual Edge browser signup/posting/reload/privacy and 20/40/45 auto-scroll verified on isolated MongoDB; 320/390/768/1440 layouts checked.
- [x] 47 backend + 19 React tests pass; frontend production build passes. Task-specific README, usage and submission note ready.
- [x] Owner reports real Atlas local browser acceptance passed; dedicated DocNow repository linked in README.

## Phase 2 - Interactions and handover

### Task 3 - Likes, replies UI and notifications

- [x] Permission-checked, idempotent like/unlike and transactional counts/notification persistence.
- [x] Paginated reply display/composer, retry-safe reply IDs and recipient-scoped notification badge/read state.
- [x] Thirty-second polling with visibility pause/resume, request deduplication and cleanup.
- [x] Member reports and moderator dismiss/confirmed hide; private moderator provisioning.
- [x] API/client permission, concurrency, rollback and cleanup tests; task-specific README usage/submission note.
- [x] Final verification: 59 backend + 31 React tests, production build, formatting and zero-vulnerability audit; isolated browser acceptance passed.
- [x] Real Edge acceptance on isolated replica set: two members, full reply paging, polling/read persistence, unlike, reports/moderation and 320/390/768/1440 layouts. See docs/task3-browser-results.json.
- [x] Real Atlas health/readiness verified; owner reports all interaction and moderator manual tests passed.

### Task 4 - Deployment and handover

- [x] Dedicated public GitHub source handover prepared.
- [ ] Frontend/backend hosting — deferred by owner.
- [ ] Private environment setup and real hosted verification.
- [x] Local setup/API/interaction README, frontend host configuration and deployment handover guide prepared.
- [ ] Verified live/demo links after actual hosting.
- [ ] Approximately two-minute demo recording — deferred by owner.

Submit each task only after its acceptance checks pass. Portal acceptance, live URLs and unperformed checks must not be claimed as completed.
