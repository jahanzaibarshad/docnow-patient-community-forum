# DocNow hosting handover

Status: dedicated DocNow Atlas connection verified locally; owner reports manual acceptance passed. Hosting and demo recording are deferred by owner. The steps below are retained for later deployment.

## Required private connection

1. Create a dedicated Atlas database user with read/write access to `docnow_forum` and allow the connecting machine/host in Network Access.
2. Copy Connect → Drivers URI. Put the URL-encoded password into the URI privately, then set `MONGODB_URI` in `server/.env`. Keep the example files blank of credentials.
3. Keep a strong private `JWT_SECRET`. Run `npm start`, then check `http://127.0.0.1:5002/api/health` returns 200 connected.
4. Start `npm run dev:client`. Use two generated accounts to verify signup/login, public/private posts, paging, like/unlike, replies, notifications and report moderation. MongoDB Atlas supports the transactions used here; a standalone local database does not.

## Backend host

Use a host supporting a persistent Node process with MongoDB outbound access. From the repository root, build with `npm ci --omit=dev` and start with `npm run start:host`. This start command reads host environment variables and does not require a deployed `.env` file.

Set `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET` and `CLIENT_URL` to the exact final HTTPS frontend origin, without a trailing slash. The host supplies `PORT`. Health-check path: `/api/health`.

Current Express rate limits use the directly connected IP. Before using a reverse proxy, verify its forwarding topology and configure a narrowly trusted proxy in Express; do not blindly trust arbitrary forwarded headers. The process-local limits are for one instance. Free-host cold starts, sleeping and capacity limits need hosted validation.

## Frontend on Vercel

Import the dedicated DocNow GitHub repository with root directory at the repository root. `vercel.json` supplies `npm run build` and `client/dist`. Set the public build variable `VITE_API_URL=https://your-backend-host/api`, then deploy. Never put MongoDB credentials or JWT signing secrets in frontend variables.

For local builds needing a different backend, Vite loads client-side environment files from `client/`; copy `client/.env.example` to `client/.env.local`. Local defaults use `/api` through the Vite development proxy. Production static hosting needs an actual backend URL, as a static host cannot run Express.

After both URLs are known, update backend `CLIENT_URL`, redeploy and verify cross-origin signup/login and all interaction flows. Confirm API readiness, correct client-IP rate limits, mobile layouts, private-post protection, no credential-bearing logs and no browser console/network failures. Add only tested links to README.

## Repository and demo

Create a dedicated public DocNow repository; do not reuse WanderWays or Hilltop. Exclude `.env`, dependencies, build output and temporary QA files. Run `npm ci`, `npm test`, `npm run build`, `npm run format:check` and `npm audit` before pushing.

Record approximately two minutes using generated data: sign in, create a public post, use a second account to like/reply, show the owner's notification bell, briefly demonstrate private visibility and mobile layout. Add the verified recording/demo link and live URL to README, then submit the repository URL with the task-specific note. Portal submission and mentor acceptance are manual steps.
