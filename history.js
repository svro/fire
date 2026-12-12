const HISTORY_KEY = 'fireHistoryV1';
const HISTORY_FIRST = US_HISTORY[0][0];
const HISTORY_LAST = US_HISTORY.at(-1)[0];

function validHistory(settings) {
    return settings && Number.isInteger(settings.year) && settings.year >= HISTORY_FIRST
        && settings.year <= HISTORY_LAST && Number.isInteger(settings.stocks)
        && settings.stocks >= 0 && settings.stocks <= 100 && typeof settings.retired === 'boolean';
}

function defaultHistory() { return { year: 1929, stocks: 100, retired: false }; }

function readHistory() {
    try {
        const saved = JSON.parse(localStorage.getItem(HISTORY_KEY));
        if (validHistory(saved)) return saved;
    } catch { /* Use defaults if settings are unavailable. */ }
    return defaultHistory();
}

let historySettings = readHistory();

function historyPath(inputs, settings) {
    const duration = getProjectionDuration(inputs);
    const skip = settings.retired ? Math.max(0, inputs.retirementAge1 - inputs.currentAge1,
        inputs.householdMode === 'couple' ? inputs.retirementAge2 - inputs.currentAge2 : 0) : 0;
    const length = duration - skip;
    const rows = US_HISTORY.slice(settings.year - HISTORY_FIRST, settings.year - HISTORY_FIRST + length);
    const weight = settings.stocks / 100;
    // The projection uses the planner's assumptions for all offsets outside the sample.
    const annualReturnRates = Array(skip).fill(inputs.annualReturn / 100);
    const annualInflationRates = Array(skip).fill(inputs.inflation / 100);
    for (const [, stocks, bonds, inflation] of rows) {
        annualReturnRates.push((stocks * weight + bonds * (1 - weight)) / 100);
        annualInflationRates.push(inflation / 100);
    }
    return { skip, length, used: rows.length, scenario: { annualReturnRates, annualInflationRates } };
}

function historicalWindows(inputs, settings, costs) {
    const { length } = historyPath(inputs, settings);
    const windows = [];
    if (length <= 0) return windows;
    for (let year = HISTORY_FIRST; year + length - 1 <= HISTORY_LAST; year++) {
        const { scenario } = historyPath(inputs, { ...settings, year });
        const result = calculateScenarioPortfolioGrowth(inputs, scenario, costs);
        windows.push({ year, success: !result.hasShortfall,
            realEnd: result.values.at(-1) / result.inflationFactors.at(-1) });
    }
    return windows;
}

function historicalDefinition(inputs) {
    const path = historyPath(inputs, historySettings);
    const year = historySettings.year;
    const end = year + path.used - 1;
    const start = (inputs.startYear ?? new Date().getFullYear()) + path.skip + 1;
    const last = start + path.used - 1;
    return { ...path, year, color: '#146458', lineLabelKey: 'histTitle', summaryKey: 'histSummary',
        summaryParams: { year, end, start, last, stocks: historySettings.stocks,
            tail: path.used < path.length ? i18next.t('histTail', { next: last + 1 }) : '' } };
}

function historyTooltip(definition, index, year) {
    if (!definition?.used || !index) return String(year);
    const offset = index - definition.skip - 1;
    if (offset < 0 || offset >= definition.used) return year + ' · ' + i18next.t('portfolioBaseCase');
    const rate = value => value.toLocaleString(getNumberLocale(), { style: 'percent', maximumFractionDigits: 2 });
    return [year + ' · ' + i18next.t('histTitle') + ' ' + (definition.year + offset),
        i18next.t('portfolioReturns') + ' ' + rate(definition.scenario.annualReturnRates[index - 1]),
        i18next.t('inflation') + ' ' + rate(definition.scenario.annualInflationRates[index - 1])];
}

const histEl = id => document.getElementById('hist' + id);
function renderHistory(inputs, definition) {
    const panel = histEl('Panel');
    panel.hidden = !definition;
    if (!definition) return;
    histEl('Year').value = historySettings.year;
    histEl('Stocks').value = historySettings.stocks;
    histEl('Retired').checked = historySettings.retired;
    histEl('Bonds').textContent = i18next.t('histBonds', { count: 100 - historySettings.stocks });
    const windows = historicalWindows(inputs, historySettings, extraCosts);
    const wins = windows.filter(w => w.success).length;
    histEl('Stats').textContent = i18next.t('histStats', { wins, total: windows.length, years: definition.length });
    histEl('Coverage').textContent = i18next.t('histCoverage', definition.summaryParams);
    histEl('Windows').replaceChildren(...windows.map(w => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.year = w.year;
        button.textContent = w.year + (w.success ? ' ✓' : ' ×');
        button.className = w.success ? 'hist-pass' : 'hist-fail';
        button.setAttribute('aria-pressed', String(w.year === historySettings.year));
        button.title = (w.success ? i18next.t('scenarioNoShortfall') : i18next.t('histGap')) + ' · ' + formatCurrencyAmount(w.realEnd);
        button.setAttribute('aria-label', w.year + ' · ' + button.title);
        return button;
    }));
}

document.addEventListener('DOMContentLoaded', () => {
    const select = histEl('Year');
    for (const [year] of US_HISTORY) select.add(new Option(year, year));
    function change(next) {
        if (!validHistory(next)) return;
        historySettings = next;
        try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); }
        catch { histEl('Error').textContent = i18next.t('scenarioStorageError'); }
        updateChart();
    }
    select.onchange = () => change({ ...historySettings, year: Number(select.value) });
    histEl('Stocks').onchange = event => {
        const input = event.target;
        if (input.validity.valid) change({ ...historySettings, stocks: Number(input.value) });
        else input.value = historySettings.stocks;
    };
    histEl('Retired').onchange = event => change({ ...historySettings, retired: event.target.checked });
    histEl('Panel').onclick = event => {
        const year = Number(event.target.dataset.year);
        if (!year) return;
        change({ ...historySettings, year });
        histEl('Year').focus({ preventScroll: true });
        document.getElementById('portfolioChartSummary').scrollIntoView({ block: 'center' });
    };
});
