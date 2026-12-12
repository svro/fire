# FIRE Planner

Static FIRE planner for solo users and couples in Europe.

deployed at: https://myfireplanner.netlify.app/

The app models long-term portfolio growth and drawdown for one or two people, with support for pensions, inflation, extra costs, multiple analysis modes, and four interface languages.

## What It Does

- Supports both `solo` and `couple` household modes.
- Models one or two people with separate current age, retirement age, pension age, and end age.
- Projects a shared portfolio through the relevant work and retirement phases for the selected household mode.
- Includes current assets, yearly contributions, yearly spending, investment return, and inflation.
- Adds pension income once pension age is reached for the active household setup.
- Supports recurring or one-time extra costs such as studies, mortgage, renovation, healthcare, travel, or custom entries.
- Shows both a portfolio chart and a yearly cashflow chart.
- Supports deterministic, Monte Carlo, and stress-test style analyses.
- Supports Dutch, English, French, and German.
- Persists inputs and preferences in `localStorage`.

## Quick Start

This project has no build step and no backend. It is a static browser app.

1. Serve the repository over HTTP.
2. Open `index.html` in your browser through that local server.

Example options:

```powershell
py -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000).

## Running Tests

Regression tests cover the core portfolio and scenario calculations with Node's built-in test runner.

```powershell
npm test
```

If you prefer, you can also run them directly with:

```powershell
node --test --test-isolation=none
```

## Why A Local Server Is Needed

The app loads:

- translation files from `locales/*.json`
- local vendored frontend libraries in `vendor/`

Because locale files are fetched over HTTP, opening `index.html` directly via `file://` is not a reliable way to run the app.

## Usage Notes

- `Shared settings` contains the portfolio assumptions used by the active household setup.
- `Household` lets you switch between a solo projection and a couple projection.
- `Extras` lets you add cost events that affect the projection in specific years.
- `Show in today's purchasing power` adjusts values for inflation when displaying the charts.
- `Monte Carlo` and the stress modes are useful for comparing downside scenarios, not for predicting exact outcomes.

### Calculation conventions

- Contributions are the household's net salary surplus after ordinary living expenses. They exclude pensions and the separately configured extra costs; a negative contribution represents a deficit while one person works. Do not include pension income in this input: the app adds each person's pension separately after that person stops working and reaches pension age, even if their partner still works.
- Enter pensions as net monthly amounts in today's purchasing power. Pensions, retirement spending and extra costs are indexed using the simulated cumulative inflation. The contribution input is the amount for the first projected year and is indexed from the following year onward.
- The starting point represents current assets after any extra costs scheduled for the current calendar year. Subsequent rows apply a full year's investment return to the previous balance, followed by the annual cashflow. The app does not model monthly cashflow timing.
- Ages are annual labels: the row at the stop age includes the last working-year contribution; retirement spending starts in the next row. Pension eligibility uses the row's age and requires the person to have stopped working. Birthdays and partial pension years are not modelled.
- A plan succeeds only if every modelled cashflow can be funded. A zero balance is allowed when there is no unmet spending. An unfunded shortfall of more than half a currency cent permanently marks a simulation as unsuccessful, even if later income rebuilds the portfolio. Balances are floored at zero for display; unpaid expenses are recorded as shortfalls, not carried as debt. Base and stress summaries flag the first shortfall year.
- Real-value stress charts use the stress scenario's own cumulative inflation, while the base comparison uses base inflation. Monte Carlo converts each individual simulation to purchasing power before calculating percentiles. Summary amounts use the same units as the charts.
- Saved historical extra costs retain their dates. Expired costs are excluded; ongoing recurring costs apply only to remaining years, including the current year if applicable.
- Household spending stays unchanged after one person's end age. Pensions stop after that person's end age. The model assumes full pension indexation and does not model survivor pensions.

## Dynamic withdrawals

Optional and disabled by default. After the last working year, compare the prior year-end real investment index against its running peak from the start of the projection. The index excludes deposits and withdrawals. A drawdown at or above the threshold (default 15%) reduces the regular spending budget for that year (default 10%). The monthly floor defaults to zero. A floor above planned spending prevents cuts without raising the budget. The reduction never compounds and ends when the prior drawdown is below the threshold. Insurance, extra costs and pension payments are unaffected.

Monte Carlo evaluates both budgets on identical paths. Cut years and cumulative real budget reductions are averaged over all paths, including failures and paths without cuts. These describe planned budgets, not realised purchases. The heatmap uses the active strategy.

## Historical simulation

Under Analysis, select Historical simulation. Choose the first year and the percentage in US stocks. The remainder is held in 10-year US Treasuries, rebalanced annually. The simulation applies the historical sequence to the first projected year or the first year after both people finish working. Calendar-linked costs, income, pensions and insurance stay on the planner timeline. Outside the historical segment the planner uses its own return and inflation assumptions. No wrapping or extrapolation of missing data.

The rolling count uses only complete overlapping samples for the selected segment. A shortfall at any point in the plan, even before the historical segment, fails that sample. This descriptive count is not a forecast. The comparison and heatmap continue to use their normal models. No FX translation, investment fees or tax on returns is applied.

Annual US data 1928–2025 is bundled locally in historical-data.js. Sources are [Aswath Damodaran, NYU Stern](https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/histretSP.html) for stock total returns including dividends and 10-year Treasury returns, and [BLS CPI-U via FRED](https://fred.stlouisfed.org/series/CPIAUCNS) for unadjusted December-to-December price changes. Annual inflation percentages are rounded to five decimal places.

## Health insurance

Optional per-person premiums use the selected currency. Enter only extra costs outside the existing budget. For family coverage enter the premium once. The default period starts after the last working year and excludes pension age, independent of pension income. Custom ages are inclusive and can cover a career break or continue after pension age. Each period is limited to the person's own projection horizon. Monthly and quarterly premiums are annualised for full projected years. Indexed premiums follow each simulation's inflation path. Fixed premiums stay nominal. Totals are expressed in base-year purchasing power. No jurisdiction-specific rates or entitlements are assumed.

## Gradual retirement

Enter full-time monthly take-home pay for each person, then add phases in ascending age order. The first projection year is next year. A phase applies from the specified age through the last working year unless another phase starts. A blank phase salary uses full-time net pay multiplied by the work percentage, rounded to whole currency units. A manual amount overrides that estimate. A temporary 0% phase does not trigger a pension. Update the estimated pension manually.

Apply salaries to replace the standard savings inputs with twelve monthly salaries minus annual household expenses. Both salaries and spending are inflation-adjusted in every projected year. Pensions and extra costs are handled separately. Saved scenarios capture applied settings, excluding uncommitted previews. Switching back restores the original savings inputs.

## FIRE age and heatmap

Open **When can I retire?** via the Scenarios section. The search runs locally in a web worker, using the same projected cash flows and seeded paths as the comparison. Serve the project over HTTP(S) so the worker can load. The target starts at 95%. Each person's earliest age holds the other person's age fixed. The two answers are independent and may not work together. Use the heatmap to check joint plans before applying them.

The search tests each permitted last working age from current age + 1 through min(105, end age − 1). The heatmap computes five ages per axis at a time. It compares exact success counts before rounding. No shortfall may occur, including in the starting year. Changing the target reuses results. Editing inputs cancels pending work. A selected cell only updates the planner after **Apply**.

## Saved scenarios

Use **Scenarios → Pin baseline** to freeze the current inputs until the page reloads. Adjust the two retirement sliders (one for solo plans) or any planner input. The table and graph update immediately, with Monte Carlo results following after a short pause. The difference in balances uses the same calendar year for all plans, targeting age 65 of the first person in the first plan, bounded by the common projection horizon. The minimum starts in the first year when everyone has stopped working.

**Save plan** keeps up to 12 independent snapshots in this browser. **My plans** lets you rename, load, replace, delete or select plans. Load, replace and delete have one-step undo until the next saved-plan change. Selecting plans switches to saved comparisons. Desktop shows up to four selections. On phones the first selected plan stays on the left and a selector switches the right column when more than two are selected. **Live comparison** returns to the pinned baseline. Details include pension balances, simulation settings, median and P10 outcomes. Comparisons always use the base case and Monte Carlo regardless of the planner's stress view.

Comparison amounts are expressed in the snapshot's starting-year purchasing power. Snapshots with different currencies or starting years cannot be selected together. Saved projections retain their original calendar; loading into the active planner starts from the current year. Save again to create a new current-year snapshot. End balances may have different horizons, which are shown explicitly.

Monte Carlo comparisons use a fixed seed and shared random shocks, including across different horizons. Each plan retains its own simulation count and volatility assumptions, shown in the comparison. This makes comparisons reproducible rather than changing with each render. No financial data is uploaded; clearing browser storage deletes the saved plans. Invalid saved data or failed writes are reported without replacing existing stored plans.

## Deployment

The app can be hosted on any static host that serves plain HTML, CSS, JS, and JSON files, for example:

- GitHub Pages
- Netlify
- Vercel static hosting
- any regular web server

Important deployment notes:

- Keep the `locales/` directory next to `index.html`.
- The app now uses relative locale loading, so it can be hosted from a subpath as well as from the site root.
- Keep the `vendor/` directory next to `index.html`, because it contains the locally hosted frontend libraries.

## Project Structure

```text
index.html        Main UI shell
style.css         Layout and styling
script.js         Calculation logic, charts, i18n, persistence
locales/          Translations
tests/            Regression tests for calculation logic
package.json      Minimal Node test script
```

## Developer Notes

### Architecture

- `index.html` defines the panels, sliders, chart canvases, language switcher, and analysis controls.
- `script.js` handles:
  - i18n initialization with `i18next`
  - restoring persisted state from `localStorage`
  - extra-cost management
  - portfolio and cashflow calculations
  - Monte Carlo and stress scenario analysis
  - rendering the Chart.js charts
- `style.css` contains the full responsive layout and visual design.

### Persistence

The app stores user state in the browser via `localStorage`, including:

- slider values
- selected language
- selected chart tab
- selected analysis mode
- extra costs
- the real-values toggle

There is no server-side storage.

### Dependencies

Loaded locally from `vendor/` and referenced by `index.html`:

- [Chart.js](https://www.chartjs.org/)
- [i18next](https://www.i18next.com/)
- [i18next-http-backend](https://github.com/i18next/i18next-http-backend)
- [i18next-browser-languagedetector](https://github.com/i18next/i18next-browser-languageDetector)

## Customization

Common changes are straightforward:

- Update translations in `locales/*.json`.
- Adjust slider ranges and defaults in `index.html`.
- Tune the financial logic and scenario behavior in `script.js`.
- Change the visual design in `style.css`.

## Limitations

- This is a simplified planning tool, not financial advice.
- The model uses high-level annual assumptions and does not model taxes, fees, asset allocation changes, or country-specific pension/tax rules.
- Frontend libraries are vendored locally rather than managed through a frontend build pipeline.

## Suggested Next Improvements

- Expand the README with screenshots or a worked example scenario.
- Pin or vendor frontend dependencies for more predictable long-term hosting.
- Consider separating calculation logic from DOM/chart code to make testing easier.
