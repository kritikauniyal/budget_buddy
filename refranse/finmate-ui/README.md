# FinMate UI

React 19, TypeScript and Tailwind CSS 4. Every screen, form and state in the design, for phone, tablet and desktop, in light and dark.

## Run it

```
npm install
npm run dev
```

| Address | Shows |
| --- | --- |
| `/` | The app with sample data |
| `/#/design` | Live design system, every component and state |
| `/?signin` | Sign-in screens |
| `/?offline` | Error states (every request fails) |

| Command | Does |
| --- | --- |
| `npm run build` | Rebuilds tokens, checks types, builds |
| `npm test` | Money, date and colour-contrast tests |
| `npm run test:ui` | Browser tests. Run `npx playwright install chromium` and `npm run build` first |

## Connect your backend

1. Write one object that matches `FinmateApi` in `src/api/client.ts`. Each function maps to one of your endpoints.
2. In `src/main.tsx`, replace `createMockApi()` with it and set `signedIn` from your session.
3. Delete `src/api/mock.ts`.

Functions must reject on failure. The UI then shows the error message and keeps the form open.

## Where things are

| Folder | Holds |
| --- | --- |
| `tokens/tokens.json` | The only place to change colours, type, spacing, radius and motion. Run `npm run tokens` after |
| `src/ui` | Reusable components. No app logic |
| `src/forms` | Bottom sheets: add, download, pay back, budget, goal, bill, group, invite |
| `src/screens` | Pages |
| `src/pdf` | The PDF and web page reports. They load only when someone asks for one |
| `src/lib` | Money maths, dates, data store, theme and routing |

## Use it inside your current app

- Copy `src/ui`, `src/lib/cn.ts`, `src/styles` and `tokens` first. They work alone.
- `src/lib/hooks.ts` has a small hash router. To use your own router, replace `useRoute` and `go`.
- On Tailwind 3, `src/styles/tokens.css` still gives you the CSS variables, but the `@theme` block must move to `tailwind.config`.

Read `MIGRATION.md` to move the live app over page by page, and `SPEC.md` for measurements, states, wording and what changed from the live app.
