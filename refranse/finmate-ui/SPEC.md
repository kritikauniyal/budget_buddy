# FinMate design spec

## 1. Colour

Blue is the main colour because it is widely read as calm and dependable, and it stays clear of green and red, which carry meaning in a money app. Colour associations vary between people and cultures, so test it with your own users.

- Blue: actions, links, selected items
- Green: money in, all paid. Never a button
- Orange-red: money owed, errors, deleting
- Amber: close to a limit

All text pairs in use meet 4.5:1 and input borders meet 3:1 in both modes. `tests/logic.test.ts` checks this.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `bg` | `#F1F4F8` | `#0A0F1E` | Page background |
| `surface` | `#FFFFFF` | `#151C31` | Cards, tab bar, inputs |
| `surface-hover` | `#E9EEF5` | `#1E2743` | Hovered or pressed card and row |
| `sunk` | `#E3E8F0` | `#27314D` | Quiet buttons, progress track |
| `sunk-hover` | `#D5DCE7` | `#313D5E` | Hovered quiet button |
| `seg` | `#E3E8F0` | `#151C31` | Tab switcher track |
| `seg-on` | `#FFFFFF` | `#35436B` | Selected tab |
| `ink` | `#0F1B3D` | `#F1F4FB` | Main text |
| `muted` | `#55607A` | `#A6B1CA` | Secondary text |
| `line` | `#DAE0EA` | `#28324E` | Dividers |
| `field` | `#7F8BA3` | `#6F7D9D` | Input borders, switch off |
| `hero` | `#172554` | `#1A2859` | Balance card |
| `on-hero` | `#FFFFFF` | `#FFFFFF` | Text on balance card |
| `on-hero-muted` | `#CBD5EE` | `#CBD5EE` | Labels on balance card |
| `primary` | `#2352D8` | `#8DB0FF` | Main button. Calm blue |
| `primary-hover` | `#1C45BA` | `#A6C1FF` | Main button, hover |
| `primary-active` | `#163998` | `#769DF5` | Main button, pressed |
| `on-primary` | `#FFFFFF` | `#071A47` | Text on main button |
| `accent` | `#2352D8` | `#9DBBFF` | Links, selected tab, progress |
| `accent-soft` | `#DFE8FF` | `#1C2C5C` | Icon tiles, highlights |
| `danger` | `#B0410E` | `#FF9F75` | Errors, money you owe |
| `danger-hover` | `#97370B` | `#FFB391` | Danger button, hover |
| `on-danger` | `#FFFFFF` | `#2B0F03` | Text on danger button |
| `danger-soft` | `#FBE5DA` | `#3D2219` | Error background |
| `warn` | `#8A5A00` | `#F4C45E` | Close to a limit |
| `warn-soft` | `#FBECC8` | `#3B2F14` | Warning background |
| `focus` | `#0F1B3D` | `#FFFFFF` | Keyboard focus ring |
| `good` | `#0A6F4C` | `#5FDDB0` | Money in, all paid. Never for buttons |
| `good-soft` | `#D5F0E4` | `#11392E` | Good news background |
| `chart-spent` | `#2352D8` | `#5B8CFF` | Charts: money spent |
| `chart-received` | `#1BA672` | `#16A277` | Charts: money received |
| `heat-1` | `#DFE8FF` | `#1F2E5E` | Calendar: a little spent |
| `heat-2` | `#AFC6FF` | `#2F4A96` | Calendar: some spent |
| `heat-3` | `#3A66DF` | `#8DB0FF` | Calendar: more spent |
| `heat-4` | `#163998` | `#C9D9FF` | Calendar: most spent |
| `on-heat-low` | `#0F1B3D` | `#F1F4FB` | Text on calendar steps 1 and 2 |
| `on-heat-high` | `#FFFFFF` | `#071A47` | Text on calendar steps 3 and 4 |

In Tailwind: `bg-surface`, `text-muted`, `border-field` and so on. Dark mode is `data-theme="dark"` on `<html>`. Never write a hex value in a component. Exceptions: category icon colours and the balance card's white overlays.

## 2. Type

Plus Jakarta Sans, hosted with the app. Amounts use `tabular-nums`.

| Class | Size/line | Weight | Tracking | Use |
| --- | --- | --- | --- | --- |
| `text-display` | 40/48 | 800 | -0.03em | Balance |
| `text-title-lg` | 26/32 | 800 | -0.02em | Screen title |
| `text-title` | 20/28 | 700 | -0.01em | Sheet title, card total |
| `text-heading` | 16/22 | 700 | 0em | Card heading, button |
| `text-body` | 15/22 | 500 | 0em | Rows and paragraphs |
| `text-input` | 16/24 | 500 | 0em | Inputs. Never below 16, or iPhones zoom in |
| `text-label` | 13/18 | 600 | 0em | Field labels, secondary text |
| `text-caption` | 12/16 | 600 | 0em | Tab bar, chart labels. Smallest size |

## 3. Spacing, radius, motion

Spacing steps in px: 4, 8, 12, 16, 20, 24, 32, 40, 48. Card padding 18. Page sides 20 on phones, 32 from 768px. Gap between cards 20.

| Class | Size | Use |
| --- | --- | --- |
| `rounded-sm` | 8px | Checkbox, chart bars |
| `rounded-md` | 12px | Inputs, small buttons |
| `rounded-lg` | 16px | Large buttons, tab switcher, toasts |
| `rounded-xl` | 20px | Cards, add button |
| `rounded-2xl` | 24px | Balance card, desktop dialogs |
| `rounded-sheet` | 28px | Top corners of phone sheets |

| Motion | Time | Use |
| --- | --- | --- |
| fast | 120 ms | Hover, press, checkbox |
| base | 200 ms | Tabs, toasts, error text |
| sheet | 280 ms | Sheets and dialogs opening |

Easing: `cubic-bezier(0.2, 0.8, 0.2, 1)`. With Reduce Motion on, all movement is off.

## 4. Screen sizes

| | Phone, under 768 | Tablet, 768 to 1023 | Desktop, 1024 and up |
| --- | --- | --- | --- |
| Navigation | Bottom bar, add button in the middle | 96px icon rail | 240px sidebar with Add expense button |
| Forms | Slide up from the bottom, 94% tall at most | Centred, 480px wide | Centred, 480px wide |
| Toasts | Above the bottom bar | Bottom right, 384px | Bottom right, 384px |
| Layout | One column | One or two columns | Two columns, 1024px at most |

Tested at 320, 390, 820 and 1440px wide. Touch targets are at least 44px, except the chart bars, which narrow with the screen.

## 5. Component states

| Component | Default | Hover | Pressed | Focus | Loading | Disabled or error |
| --- | --- | --- | --- | --- | --- | --- |
| Main button | `primary` | `primary-hover` | `primary-active`, 98% size | 3px `focus` ring | Spinner and "Saving". Further taps do nothing | `sunk` with `muted` text |
| Secondary button | `surface` | `surface-hover` | `sunk` | Same | Same | Same |
| Quiet button | `sunk` | `sunk-hover` | `sunk-hover` | Same | Same | Same |
| Danger button | `danger` | `danger-hover` | `danger-hover` | Same | Same | Same |
| Input | `field` border | `ink` border | | Same ring | | Error: `danger` border, icon and message. Disabled: `sunk` |
| Row | Clear | `surface-hover` | `sunk` | Same ring | Skeleton | |
| Switch | `field` | | | Same ring | | 60% opacity |

**Loading:** skeletons shaped like the page. **Empty:** icon, one line, one button. **Error:** what happened, what to do, Try again.

## 6. Behaviour

**Sheets and dialogs**
- Built on the browser's `<dialog>`, so focus stays inside and returns to the button that opened it.
- Close with the X, Escape, a tap outside, or by dragging down on a phone.
- In sheets that own their save button, closing is blocked while saving.

**Forms**
- Check when the person taps Save, never while they type.
- Put the message under the field and clear it as soon as they edit.
- Say what to do: "Enter how much it cost." Never "Invalid input".
- Never disable Save. Let people tap it and learn what is missing.

**Light and dark**
- The moon or sun button beside the bell on Home is the only control. It switches at once and is remembered.
- Light is the default.

**Toasts**
- 4 seconds, or 7 with Undo. Hover or focus pauses them. Errors stay until closed.

**Deleting**
- One expense or bill: delete at once and offer Undo.
- A whole group: ask first and name what is lost.

**Dropdowns**
- `SelectField` opens a rounded list under the field: 48px rows, a tick on the current choice, a short note where it helps. It opens upwards when there is no room below.
- Arrow keys, Home, End, typing a name, Enter and Escape all work.
- Who paid shows people as one-tap buttons for groups of up to 6, then becomes a dropdown.

**Reports and calendar**
- Where: Reports and Calendar cards on Home, tabs inside Money, and Reports in the side menu on wide screens.
- Report for: Everything (the master report), Personal only, or one group.
- Dates are one-tap buttons: This month, Last month, Last 3 months, This year, Last year, Pick dates, All time.
- The top card shows what was spent, the change from before, and how much of the money received is used.
- Three tabs keep it short. Overview: four facts, money in and out, personal and groups, budget. Spending: categories (6, then Show more), day by day, biggest expenses, how it was paid, busiest days. Who owes: balances with Pay back and Got paid, your own bills, every member of every group.
- Tapping a fact opens the tab that explains it.
- Download, on both Reports and Calendar, opens the same sheet: who the report is for, which dates, and what kind of file. Calendar starts on the month that is open. The sheet shows the exact dates and how many expenses are in them.
- File kinds: PDF, Web page, Excel and CSV. Each can be downloaded or shared. PDF and Web page have everything in one file, plus the calendar and every entry.
- Who owes what always shows today's balances, whatever dates are picked, and says so.
- Change compares with the same number of days before. This month so far is compared with the same days last month.
- Every chart has its numbers beside it or in a table, and colour is never the only clue.
- Calendar: tap a day to see its entries, tap a month to open it. Darker means more spent, judged within that month.
- PDF: A4. Page 1 has the totals, who owes what and your bills. Headings stay with their charts. Up to 40 entries follow the calendar, longer lists get 26 a page. The PDF code loads only when asked for.
- Web page: one HTML file with nothing to load from the internet. Follows the phone's light or dark setting, charts answer to a tap, entries can be searched, and it prints cleanly. Names and notes are escaped.
- History, Recent and Last 7 days include your part of group bills, so totals match Calendar and Reports. Tapping one opens its group.

## 7. What got simpler

| Task | Live app | Now |
| --- | --- | --- |
| Add an expense | 7 fields on screen, title required | Amount and category. Date is today, payment is the last one used, the rest is under Change |
| Choose what to add | Separate buttons for expense, income and groups | Personal or Group. Money received is a button on the Money page |
| Split a bill | 4 split types always open | Equal split by default. Others under Change |
| Pay someone back | 7 fields | One tap to confirm. Amount already filled in |
| Set a budget | Total, 2 dates and 23 limits | One number. Limits are optional |
| Add a regular bill | 10 or more fields | Name, amount, date and how often |
| Invite a friend | 3 tabs and 3 fields | Send link |
| Group page | 7 tabs | Bills, Who owes, People |
| Alerts | 7 switches | 3 switches |
| Reports | Scope, period, month, year, category and payment filters | Two choices: who it is for, and which dates |

## 8. Wording

| Was | Now |
| --- | --- |
| Settle Up, Record Settlement | Pay back, Mark as paid |
| Who Owes Whom (Smart Settlements) | Who owes |
| Net Savings | Left over |
| Recurring Expenses, Add First Schedule | Regular bills, New bill |
| Financial Reports and Analytics | Reports |
| Unsettled, Pending Amount | You owe, Needs an amount |
| Valid JWT sessions | Devices |
| Guest Recovery Code | Code from your invite |

Rules: say "you", use short sentences, name buttons after what they do, no technical words.

## 9. Check with your backend first

1. **Category names (agreed).** Groceries, Transport, Fun and Health replace Grocery, Transportation, Entertainment and Medical. `src/lib/legacy.ts` converts old names when reading.
2. **Duplicate categories.** `mergeCategories` hides them. Merge them in the database during clean-up.
3. **Alert switches.** Three switches cover seven settings. My spending: budget limits, unusual spending, goals. Regular bills: recurring runs. Groups: activity, settlements, pending amounts.
4. **Left to spend** counts personal expenses only, like the live app's budget. The master report also counts your part of every group bill. Personal only leaves groups out.
5. **Password length (agreed).** 8 characters or more. Add the same rule on the server, and keep letting people sign in with older, shorter passwords.
6. **Uploads.** The forms pick the file and check its size. Sending it needs your endpoint. `receiptName` holds only the name.
7. **Reports.** PDF, web page, sharing, and CSV are made on the phone or computer, with no server work. Excel needs your existing export connected in `exportExcel`.
8. **Left out on purpose.** Inviting a registered user by search, custom budget dates, group description, category colours for income, the "accept terms" tick box, and the security activity log. The API types leave room for budget dates. Tell design if any of these must stay.
9. **New calls.** `deleteGoal(id)` and `deleteRegularBill(id)` need endpoints. Undo after a delete saves the item again with its old id. Editing a group bill calls `saveGroupBill` with the bill's id.
10. **Language and currency** can be chosen and saved, but text is English and amounts show as rupees.
