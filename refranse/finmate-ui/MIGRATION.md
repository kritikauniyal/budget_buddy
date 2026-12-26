# Moving the live app to the new UI

The live app is already React built with Vite, so the new screens can go in one at a time. The old file names below come from its build output, so check them against the source.

| Live file | New file |
| --- | --- |
| `AuthPage` | `src/screens/Auth.tsx` |
| `OnboardingModal` | Not needed. Empty states on Home guide new people |
| `Dashboard` | `src/screens/Home.tsx` |
| `ExpensesPage`, `IncomePage`, `TransactionsPage` | `Money` in `src/screens/Money.tsx` |
| `ReportsPage` | `Reports` and `Calendar` in `src/screens/Reports.tsx`, download sheet in `src/forms/DownloadSheet.tsx`, PDF and web page in `src/pdf` |
| `GroupsPage`, `GroupInboxPage` | `src/screens/Groups.tsx` |
| `AddGroupExpenseModal` | `src/forms/AddSheet.tsx` |
| `InvitePreviewSheet` | Keep the live one and restyle it with `Sheet` and `Button` |
| `ReceiptPreviewModal` | Keep the live one and open it from `TransactionSheet` |
| `BudgetsPage`, `SavingsPage`, `RecurringPage` | `src/screens/Plan.tsx` |
| `CategoriesPage`, `NotificationsPage`, `ProfilePage`, `MorePage` | `src/screens/Account.tsx` |

## Order

1. **Styles and components.** Copy `tokens`, `scripts/build-tokens.mjs`, `src/styles`, `src/ui` and `src/lib`. Nothing changes for users yet.
2. **Connection.** Write the `FinmateApi` object with your existing request code. Pass old names through `src/lib/legacy.ts` when reading: `newCategoryName`, `mergeCategories`, `mergeLimits`.
3. **Shell and Home.** This brings the new navigation. Point tabs that aren't ready at the old pages.
4. **Add expense, Money, Calendar and Reports.** The PDF is made in the browser, so your server's PDF export can go after this.
5. **Groups and paying back.** Compare balances with the live app before release.
6. **Plan, Account, sign-in.**
7. **Clean-up.** Rename categories and merge duplicates in the database, then remove `legacy.ts` and the old pages.

## Agreed

- **Category names:** Transport, Fun, Health and Groceries. Until step 7, anything that reads the database directly, such as the Excel export, still shows the old names.
- **Passwords:** 8 characters or more for new and changed passwords. Add the same rule on the server. Existing shorter passwords must still sign in.

## Check before each release

- Same balance as the live app for the same account
- Works at 320, 390, 820 and 1440px, light and dark
- `npm test` and `npm run test:ui` pass
