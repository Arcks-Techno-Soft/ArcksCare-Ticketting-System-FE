# SK POS Care: website

Next.js app for customers (ticket form, signing links) and staff (`/admin`). It uses the FastAPI
backend for all data.

## Local setup

Node.js 20.9 or later is required.

```
npm install
copy .env.example .env.local      # macOS or Linux: cp .env.example .env.local
npm run dev
```

The site is at http://localhost:3000. Start the backend first (see its README), and make sure its
`CORS_ORIGINS` includes the address of the site.

## Environment variables

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_URL` | Address of the backend, `http://localhost:8000` for local work. It is fixed when the site is built. |

## Checks

```
npx tsc --noEmit -p .
npm run lint
npm test
npm run build
```

- `npm run lint` passes with warnings. `react-hooks/set-state-in-effect` is only a warning, because
  older code breaks it in 38 places.
- `npm test` runs the small tests in `tests/` with Node's own test runner. It needs Node.js 22.18 or
  later. There are no browser tests.

## Backend endpoints used by CR-001

| Endpoint | Used by |
|---|---|
| `GET /api/v1/admin/reports/tickets/export` | Download report on the Tickets list |
| `GET /api/v1/admin/reports/installations/export` | Download report on the Installations list |
| `POST /api/v1/admin/tickets/{reference}/confirm-signoff` | Confirm sign-off on third-party tickets |

Both report buttons use `components/admin/report-download.tsx`. The date rules are in
`lib/report-dates.ts` and match the backend's.
