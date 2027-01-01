# CabLedger

Offline, single-user billing software for a small cab operator (built around the Vidya Cabs bill book). It runs as a desktop app on Windows, macOS and Ubuntu Linux, keeps all data on the computer, and prints GST bills onto the pre-printed green bill sheet at the exact 192 × 256 mm size.

## What it does

- **Clients** — contact and billing details, GSTIN, credit days, opening balance, printed “To” lines, and per-client rate overrides.
- **Rate cards** — standard rates per cab type and trip type, with optional client-specific rates. Supports fixed fares, packages (hours / km with extra-km and extra-hour rates), per-km and per-hour pricing, plus driver bata, night charge and per-trip extras.
- **Trips / order forms** — record car number, order form number, cab and trip type; the fare is calculated live and a snapshot of the rate used is stored on the trip. Later rate changes never alter saved trips or issued bills.
- **GST bills** — pick a client and their unbilled trips. Bill totals are pre-GST subtotal + CGST + SGST (each rounded to paise) and a net total rounded to the nearest rupee, with the amount in words. Bill numbers continue from `0060/2026-2027` (so the next one is `0061/2026-2027`) and are never reused. Issued bills are locked; a bill can only be cancelled (with a reason) when no payment is applied to it.
- **Printing** — two modes for every bill:
  - **Pre-printed overlay** — prints only the black variable text (client lines, bill number, date, trip rows and totals) positioned for the pre-printed sheet.
  - **Blank-paper replica** — prints the complete bill with the green form artwork on plain paper.
  - Save either mode as a shareable PDF. Statements are A4 and can also be printed or saved as PDF.
- **Payments** — full or partial payments, auto-allocated to the oldest unpaid bills first (with manual allocation available), advances kept on account, and receipts voided with a reason instead of deleted.
- **Statements & reports** — client account statements for any period, outstanding receivables ageing, a period-wise GST summary, and CSV exports for your accountant.
- **Settings** — business identity and logo, tax rates, bill numbering, cab types and trip types, a bill template editor (every field positioned in millimetres, with a scan-underlay preview), printer alignment profiles with a printable test sheet, and manual / automatic backups.

## Requirements

- Node.js 22 or newer and npm
- The app is built with Electron, React, TypeScript, Vite (electron-vite), better-sqlite3 and electron-builder.

## Getting started

```bash
npm install          # installs dependencies and rebuilds better-sqlite3 for Electron
npm run dev          # run the app in development mode
npm run typecheck    # TypeScript checks
npm test             # unit and service tests (Vitest)
npm run build        # typecheck + production build into out/
npm start            # preview the production build
```

Installers are produced with electron-builder:

```bash
npm run dist:mac     # macOS .dmg and .zip
npm run dist:win     # Windows NSIS installer
npm run dist:linux   # Linux AppImage and .deb
```

The GitHub Actions workflow in `.github/workflows/build.yml` runs the tests, builds installers for all three platforms, and publishes them to a permanent **GitHub Release** whenever a version tag (`v*`) is pushed or the workflow is started manually from the Actions tab. Download the installers from the repository's **Releases** page — they do not expire:

- **Windows:** run `CabLedger-<version>-win-x64.exe` (NSIS installer), or unzip `CabLedger-<version>-win-x64.zip` and run `CabLedger.exe` for a portable copy.
- **macOS (Apple Silicon):** open `CabLedger-<version>-mac-arm64.dmg` and drag the app to Applications. The build is unsigned, so on first launch right-click → Open.
- **Linux (x64):** install `CabLedger-<version>-linux-amd64.deb` with `sudo apt install ./CabLedger-<version>-linux-amd64.deb` (Debian/Ubuntu), or run the `CabLedger-<version>-linux-x86_64.AppImage` on other distributions.

The app icon can be supplied in a `build/` folder (`icon.icns`, `icon.ico`, `icon.png`); without it, electron-builder uses the default Electron icon.

## First run

The database is created automatically in the app’s data folder:

- macOS: `~/Library/Application Support/CabLedger/data/cabledger.db`
- Windows: `%APPDATA%\CabLedger\data\cabledger.db`
- Linux: `~/.config/CabLedger/data/cabledger.db`

The business identity (Vidya Cabs, PAN, GSTIN, address, phone and e-mail from the bill book), CGST/SGST rates of 2.50% each, the default 192 × 256 mm print template, the Etios and Innova Crysta cab types, five trip types and the bill series starting at `0061/2026-2027` are created for you. **No rates are seeded** — add your standard rate card under **Rate cards** before billing, and adjust anything that differs under **Settings**.

## Printing bills

1. Load the pre-printed Vidya Cabs bill sheet in the printer.
2. Open a bill and choose **Pre-printed overlay** (for the green pre-printed sheet) or **Blank-paper replica** (for plain paper).
3. Click **Print bill**. In the system print dialog select the printer, the **192 × 256 mm** paper size, and **100% / Actual size** — do not use “Fit to page”.
4. If text sits slightly off the dashed lines or boxes, open **Settings → Printers & alignment**, print the alignment test sheet with your printer profile, and enter the offset (mm) and scale (%) corrections. PDFs and on-screen previews always use the exact template without printer offsets.
5. To adjust the layout itself (for example if a different bill pad has lines in slightly different places), use **Settings → Print template & alignment**. You can optionally upload a scan of the blank sheet as an underlay to line fields up against it.

Trips beyond the rows that fit on a sheet continue on another sheet; the totals block is printed only on the last sheet.

## GST and rounding

- Trip fares are pre-GST amounts.
- CGST and SGST are each calculated on the subtotal and rounded to the nearest paise.
- The gross total is rounded to the nearest rupee for the net amount; the rounding is shown on the bill.
- The sample bill in the bill book (`1800.00 + 1915.00 = 3715.00`, CGST `92.88`, SGST `92.88`, net `3901.00`) is reproduced exactly; see `tests/core.test.ts`.

All money is handled as integer paise, kilometres as hundredths of a km, and time as minutes, so there are no floating-point rounding surprises.

## Data and backups

- Everything is stored locally in one SQLite database (`cabledger.db`); the app works with no internet connection. The database format is identical on Windows, macOS and Linux, so the same records work on every OS.
- A daily automatic backup (when enabled) is kept in the `backups` folder in the data folder, keeping the latest 14 days.
- **Settings → Backup & data** lets you save a manual backup anywhere, open the data folder, restore from a backup file, and change the records folder. Restore validates the file first, saves a safety copy of the current database, and restarts the app.

### Moving records to another computer

You can move your records to another Windows, macOS or Linux computer in two ways:

1. **Portable / shared records folder (easiest when switching often).** Put a folder on a pen drive, external disk or shared network folder. On this computer open **Settings → Backup & data → Change records folder…** and pick or create that folder — if it is empty, CabLedger copies all current records into it. Install CabLedger on the other computer, open the same page and pick the same folder; it detects `cabledger.db` there and shows all clients, trips, bills, payments, expenses, settings and print templates immediately. The app data folder stays separate; switching never deletes records and you can go back to the default folder at any time.
   - Use the folder on **one computer at a time**, and close CabLedger before unplugging the drive. Do not keep the live folder in a cloud-synced folder while two computers use it at once (sync conflicts can corrupt the file); use it for backup copies instead.
   - **Portable mode:** if a folder named `CabLedger-data` sits next to the app (Windows zip copy, the `.AppImage` on Linux, or beside `CabLedger.app` from the macOS zip), CabLedger uses it automatically without any setting. Put the app and `CabLedger-data` in the same folder on a pen drive and run it on any of the three operating systems as needed.
   - If the chosen folder is unavailable at startup (e.g. the pen drive is unplugged), the app asks you to reconnect it, use the default folder or quit.
2. **Backup file (best for a one-time move).** On the old computer use **Back up now…** (or copy `cabledger.db` from the data folder); on the new computer install CabLedger and use **Restore from backup…**. Restoring replaces the new computer's data, so restore before entering anything there.

Older data is upgraded automatically when opened by a newer version of the app (schema migrations are additive); keep both computers on the same CabLedger version when possible.

## Project structure

```
src/
  shared/        Pure domain logic shared by main and renderer:
                 money, GST, fare engine, rate selection, allocation planning,
                 amount in words, dates, print template, bill view model, types
  main/          Electron main process:
    db.ts        SQLite schema, migrations and default seed data
    services/    clients, rates, trips, bills, payments, reports, settings, audit
    ipc.ts       IPC handlers (results wrapped as { ok, data | error })
    print.ts     hidden print window, printToPDF and system printing
  preload/       Typed window.cabledger bridge
  renderer/      React app (HashRouter, plain CSS):
    pages/       Dashboard, Clients, Trips, Rates, New bill, Bills, Bill detail,
                 Payments, Statements, Reports, Settings
    components/  Bill sheet & replica artwork, statement view, modals, settings editors
    print/       Hidden-window print routes for bills, statements and calibration
    styles.css   App theme + exact-size print styles + replica artwork
resources/fonts/ Courier Prime (bundled so printed text is identical on every OS)
tests/           Vitest tests for shared logic and main services
```

## Notes

- Bill numbers are issued per financial year (April–March) and only move forward; the next number for a year can be set under **Settings → Numbering & lists** but never to a number that has already been used.
- A cancelled bill stays on record, its number is retired, its trips return to the unbilled list and any payments on it must be voided first.
- Voided receipts stay on record with their original number and release the amounts they were applied to.
- Editing a client, rate, cab type or trip type never changes bills that were already issued, because bills store snapshots of the client, business details, trip lines and tax rates.
