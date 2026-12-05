# APATNATAO GymLog

Check-in logging for a gym. Static frontend in `public/`, Vercel Functions in `api/`, Postgres on Neon.

## Deploy

1. Put this folder in a GitHub repository.
2. In Vercel, choose Add New Project and import the repository. Framework preset: Other. No build command.
3. Add a database: in the Vercel project, open Storage or the Marketplace, add Neon, and connect it to the project. This creates the `DATABASE_URL` variable (`POSTGRES_URL` also works). If you use neon.tech directly, add `DATABASE_URL` yourself under Settings, Environment Variables, using the connection string from the Neon dashboard.
4. Before the first visit, add two more variables: `STAFF_EMAIL` and `STAFF_PASSWORD` (at least 8 characters). The staff account is created from them on the first request. There is no default password, and until they are set the login page shows a setup message.
5. Deploy (or redeploy). The tables are created automatically on the first request.

## Use

- Staff log in with the staff email and password. They register walk-ins (a one-time setup code lets them choose a password), add membership time, suspend accounts, and scan member IDs at the desk.
- Members create an account with name, email, mobile number, and a password. Staff then add membership time at the desk, and check-in is allowed.
- The gym floor capacity is the `cap` number at the top of the script in `public/index.html`.

## Local test

```
npm i -g vercel
npm install
vercel env pull .env.local
vercel dev
```

## Demo mode

If the page cannot find the API (for example the file is opened directly, or no server is deployed), it switches to demo mode and keeps accounts in the browser. Staff login in demo mode: `staff@apatnatao.com`, password `staff123`. Demo mode only runs when the files are opened directly or from localhost. On a real web address the app never switches to it: if the server cannot be reached, it shows an error instead.

## Pages

All pages are in `public/` and share `style.css` and `app.js`.

| Page | Who | What |
| --- | --- | --- |
| index.html | everyone | log in |
| signup.html | everyone | create account (needs the privacy policy tick box) |
| forgot.html | everyone | set a new password with a code from the front desk |
| scan.html | members | opened by the gym QR code, checks the member in or out |
| qr.html | staff | the gym QR code to print, and a button to make a new one |
| privacy.html | everyone | privacy policy |
| member.html | members | today: pass with QR, scan to check in or out, floor, stats |
| visits.html | members | visit history |
| staff.html | staff | front desk: stats, scan, inside now |
| members.html | staff | register, search, add membership time, suspend |
| reports.html | staff | peak hours, recent activity |

Each page checks who is logged in. Logged out visitors go to `index.html`, and a member or staff account opening the other role's page is sent to its own home page.

Demo mode needs the pages served from one origin. Opening the files directly works in Chrome. In Firefox, use a local server (for example `npx serve public`) or deploy to Vercel.

## Members page

Staff can change a member's time by any number of days (positive to add, negative to remove), suspend, or remove a member. Remove is soft: the member disappears from the main list, their login stops working, and they can be restored from the Removed tab. Every change is stored in the `member_log` table with a before and after snapshot, shown as History per member and as Recent changes. Undo reverses the latest change to a member, and an undo can itself be undone. The new `deleted_at` column and `member_log` table are created automatically on the first request after you redeploy.

## QR check-in

- Staff open Gym QR, print the poster, and put it at the entrance. The QR code holds a link to `scan.html` with the gym code. A member scans it with their phone camera app, logs in if needed, and is checked in. Scanning again checks them out.
- Members can also press "Scan the gym QR" on their page. This uses the browser's built-in scanner, which exists in Chrome and Edge on Android and recent Chrome on Mac. In other browsers the app says so, and the member uses the phone camera app or types the code printed under the QR.
- Each member's page shows their own QR code (their ID). Staff scan it with a USB or handheld scanner on the Front desk page (the box is selected automatically, and scanners type the ID and press Enter), or with the Use camera button.
- Members cannot check themselves in without the gym code. Make a new code if a photo of the poster spreads.

## Forgot password

Staff press Reset password on the Members page and give the member the one-time code (valid 60 minutes, five tries). The member opens Forgot password on the log in page, enters their email, the code, and a new password. New walk-ins get a setup code the same way (valid 24 hours). There is no email sending, so no email account is needed.

## Data kept

Name, email, mobile number, hashed password, visit times, membership dates, and staff change history. Visits and history older than 12 months are deleted. Removed members lose their name, email and mobile number after 30 days. Login sessions last 30 days, and only a hash of the session token is stored. See privacy.html.

## Security notes

`vercel.json` sets a strict Content Security Policy and other headers. The API checks that requests come from the same site, limits login, reset, sign-up and scan attempts, and uses cookies with HttpOnly, Secure and SameSite=Strict. Have the privacy policy reviewed against the data protection law that applies to the gym before real use.

## Security checklist

| Check | Where it stands |
| --- | --- |
| Keys and secrets | None in the code. `DATABASE_URL`, `STAFF_EMAIL` and `STAFF_PASSWORD` are Vercel environment variables only. `.gitignore` blocks `.env` files. |
| Admin routes | Every staff action checks the role on the server. Staff pages only hold the page shell, and data comes from the API. |
| Authentication | Cookie sessions (HttpOnly, Secure, SameSite=Strict). Only a hash of the session token is stored. |
| Own data only | Members only receive their own visits. Counts are anonymous. |
| Forms | Server checks length and format. All database calls are parameterized. |
| XSS | Everything shown is escaped. The content policy blocks inline scripts and inline event handlers. |
| Rate limiting | Log in, reset, sign-up and gym code tries are limited. |
| CORS | No cross-origin access is allowed, and POST requests must come from the same site. |
| Headers | Content policy, frame, referrer, permissions, HSTS, isolation headers (`vercel.json`). |
| Debug | No debug output. Errors to the browser are generic. |
| Dependencies | One package, `@neondatabase/serverless`. Commit a `package-lock.json` and run `npm audit` now and then. |
| Exposed files | Only `public/` is served. Server code, `package.json` and `vercel.json` are not. |
| Database | Passwords, session tokens and reset codes are stored hashed. Old data is deleted automatically. |
| Git | Nothing secret is committed. Never commit `.env` files. |

## Loading and page switching

Every page ships with a loading skeleton in its HTML, so the first paint is a page-shaped placeholder instead of a blank screen. Google Fonts load without blocking that first paint. Inside the app, links switch pages without a full reload: the data is already in memory, so the new page appears at once and fresh data loads in the background. The Back and Forward buttons work, and opening any page address directly still works. On the server, the start-up check is one query (the table setup only runs when the schema version changes) and the dashboard queries run at the same time.
