// Named plans are independent snapshots. All comparison amounts use the saved base year's purchasing power.
const SCENARIO_STORAGE_KEY = 'fireSavedScenariosV1';
const SCENARIO_LIMIT = 12;
const SCENARIO_COMPARE_LIMIT = 4;
const SCENARIO_FIELDS = {
    currentAge1: [18, 104], retirementAge1: [18, 105], endAge1: [18, 110],
    currentAge2: [18, 104], retirementAge2: [18, 105], endAge2: [18, 110],
    pensionAge: [50, 110], pensionAge2: [50, 110], monthlyPension: [0, 5000], monthlyPension2: [0, 5000],
    currentAssets: [0, 3000000], portfolioReturns: [0, 15], annualSpending: [0, 200000],
    annualContribution: [0, 200000], annualContribution2: [-100000, 100000], inflation: [0, 10],
    simulationCount: [250, 1000], returnVolatility: [4, 25], inflationVolatility: [0, 4]
};
let savedScenarios = [];
let scenarioUndoState = null;
let scenarioComparisonChart = null;
let scenarioRenderTimer;
let scenarioStorageUnreadable = false;
const scenarioResultCache = new Map();
const scenarioColors = ['#1d5f52', '#5d61b0', '#b27025', '#b04f69'];

function scenarioClone(value) { return JSON.parse(JSON.stringify(value)); }
function scenarioText(key, params) { return i18next.t(key, params); }
function scenarioElement(id) { return document.getElementById(id); }

function captureScenario(name, id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`) {
    const controls = Object.fromEntries(Object.keys(SCENARIO_FIELDS).map(key => [key, Number(scenarioElement(key).value)]));
    return {
        id, name: name.trim().slice(0, 60), version: 1, savedAt: new Date().toISOString(),
        startYear: new Date().getFullYear(), controls, householdMode: getHouseholdMode(),
        currency: getCurrency(), historical: { ...historySettings }, analysisMode: getAnalysisMode(), showRealValues: showRealValuesCheckbox.checked,
        chartView: activeChartView, work: scenarioClone(workPlan), insurance: scenarioClone(insurancePlan), dynamic: { ...dynamicPlan }, costs: scenarioClone(extraCosts), selected: true
    };
}

function validateSavedScenario(plan) {
    if (!plan || plan.version !== 1 || typeof plan.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(plan.id)
        || typeof plan.name !== 'string' || !plan.name.trim() || plan.name.length > 60
        || !Number.isInteger(plan.startYear) || plan.startYear < 2000 || plan.startYear > 2200
        || !['solo', 'couple'].includes(plan.householdMode) || !supportedCurrencies.includes(plan.currency)
        || !['deterministic', 'monte-carlo', 'stress-bear', 'stress-bear-5', 'stress-bear-10', 'stress-inflation', 'stress-extra-cost', 'stress-pension', 'historical'].includes(plan.analysisMode)
        || (plan.historical !== undefined && !validHistory(plan.historical))
        || typeof plan.showRealValues !== 'boolean' || !['portfolio', 'cashflow'].includes(plan.chartView)
        || (plan.dynamic !== undefined && !validDynamic(plan.dynamic))
        || (plan.insurance !== undefined && !validInsurance(plan.insurance))
        || (plan.work !== undefined && !validWorkPlan(plan.work))
        || !plan.controls || !Array.isArray(plan.costs) || plan.costs.length > 200) return false;
    for (const [key, [min, max]] of Object.entries(SCENARIO_FIELDS)) {
        const value = plan.controls[key];
        if (!Number.isFinite(value) || value < min || value > max) return false;
    }
    for (const person of [1, 2]) {
        if (plan.controls[`retirementAge${person}`] < plan.controls[`currentAge${person}`]
            || plan.controls[`endAge${person}`] <= plan.controls[`retirementAge${person}`]) return false;
    }
    return plan.costs.every(cost => cost && typeof cost.label === 'string'
        && typeof cost.id === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(cost.id)
        && Number.isFinite(cost.amount) && cost.amount >= 0
        && Number.isInteger(cost.startYear) && Number.isInteger(cost.endYear)
        && cost.startYear >= 1 && cost.endYear >= cost.startYear && cost.endYear <= 2300
        && ['yearly', 'one-time'].includes(cost.type)
        && (cost.type !== 'one-time' || cost.startYear === cost.endYear));
}

function readSavedScenarios() {
    const raw = localStorage.getItem(SCENARIO_STORAGE_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    if (!Array.isArray(data) || data.length > SCENARIO_LIMIT || !data.every(validateSavedScenario)
        || new Set(data.map(plan => plan.id)).size !== data.length) throw new Error('Invalid saved scenarios');
    let count = 0;
    return data.map(plan => ({ ...plan, selected: Boolean(plan.selected) && ++count <= SCENARIO_COMPARE_LIMIT }));
}

function setScenarioStatus(key, params = {}) {
    scenarioElement('scenarioStatus').textContent = scenarioText(key, params);
    scenarioElement('scenarioUndo').hidden = !scenarioUndoState && !previousPlanner;
}

function commitSavedScenarios(next, message, params = {}, allowUndo = false) {
    // Write first. If storage is full or blocked, retain the old state and report failure.
    if (scenarioStorageUnreadable) { setScenarioStatus('scenarioStorageError'); return false; }
    try { localStorage.setItem(SCENARIO_STORAGE_KEY, JSON.stringify(next)); }
    catch { setScenarioStatus('scenarioStorageError'); return false; }
    previousPlanner = null;
    scenarioUndoState = allowUndo ? scenarioClone(savedScenarios) : null;
    savedScenarios = next;
    if (message === 'scenarioChanged' && params.renameId) {
        const card = scenarioElement('savedScenarioList').querySelector('[data-scenario-id="' + params.renameId + '"]');
        card?.querySelector('.scenario-delete').setAttribute('aria-label', scenarioText('scenarioDelete') + ': ' + params.name);
        renderScenarioComparison();
    } else renderSavedScenarios();
    setScenarioStatus(message, params);
    return true;
}

function saveNamedScenario(name) {
    if (!name.trim()) { setScenarioStatus('scenarioNameRequired'); return false; }
    if (savedScenarios.length >= SCENARIO_LIMIT) { setScenarioStatus('scenarioLimit'); return false; }
    const plan = captureScenario(name);
    if (!validateSavedScenario(plan)) { setScenarioStatus('scenarioInvalid'); return false; }
    plan.selected = savedScenarios.filter(item => item.selected).length < SCENARIO_COMPARE_LIMIT;
    return commitSavedScenarios([...savedScenarios, plan], 'scenarioSaved', { name: plan.name });
}

function restoreNamedScenario(plan) {
    if (!validateSavedScenario(plan)) return false;
    // Restore all fields as a single operation; slider events would otherwise clamp dependent ages midway.
    for (const [key, value] of Object.entries(plan.controls)) {
        scenarioElement(key).value = String(value);
    }
    syncCurrentAssetsSlider(plan.controls.currentAssets);
    extraCosts = scenarioClone(plan.costs);
    workPlan = scenarioClone(plan.work ?? emptyWorkPlan());
    workDraft = null;
    insurancePlan = scenarioClone(plan.insurance ?? emptyInsurance());
    insuranceViewKey = null;
    dynamicPlan = { ...(plan.dynamic ?? defaultDynamic()) };
    householdMode = plan.householdMode;
    displayCurrency = plan.currency;
    historySettings = { ...(plan.historical ?? defaultHistory()) };
    analysisModeSelect.value = plan.analysisMode;
    showRealValuesCheckbox.checked = Boolean(plan.showRealValues);
    activeChartView = plan.chartView === 'cashflow' ? 'cashflow' : 'portfolio';
    let persisted = true;
    try {
        for (const [key, value] of Object.entries(plan.controls)) localStorage.setItem(key, String(value));
        localStorage.setItem(DYNAMIC_KEY, JSON.stringify(dynamicPlan));
        localStorage.setItem(INSURANCE_KEY, JSON.stringify(insurancePlan));
        localStorage.setItem(WORK_KEY, JSON.stringify(workPlan));
        localStorage.setItem(EXTRA_COSTS_STORAGE_KEY, JSON.stringify(extraCosts));
        localStorage.setItem(HOUSEHOLD_MODE_STORAGE_KEY, householdMode);
        localStorage.setItem(CURRENCY_STORAGE_KEY, displayCurrency);
        localStorage.setItem(HISTORY_KEY, JSON.stringify(historySettings));
        localStorage.setItem(ANALYSIS_MODE_STORAGE_KEY, getAnalysisMode());
        localStorage.setItem(SHOW_REAL_VALUES_STORAGE_KEY, String(showRealValuesCheckbox.checked));
        localStorage.setItem(CHART_VIEW_STORAGE_KEY, activeChartView);
    } catch { persisted = false; }
    updateUI();
    setScenarioStatus(persisted ? 'scenarioLoaded' : 'scenarioLoadedNotSaved', { name: plan.name });
    return true;
}


function simulatePlan(plan) {
    const inputs = { ...plan.controls, work: plan.work, insurance: plan.insurance, dynamic: plan.dynamic, annualReturn: plan.controls.portfolioReturns,
        householdMode: plan.householdMode, startYear: plan.startYear };
    return runMonteCarloAnalysis(inputs, plan.controls.simulationCount,
        plan.controls.returnVolatility, plan.controls.inflationVolatility, true,
        { costs: plan.costs, random: seededScenarioRandom(), pathLength: 110 });
}

function calculateSavedScenario(plan, simulate = true) {
    const inputs = { ...plan.controls, work: plan.work, insurance: plan.insurance, dynamic: plan.dynamic, annualReturn: plan.controls.portfolioReturns,
        householdMode: plan.householdMode, startYear: plan.startYear };
    const base = calculateScenarioPortfolioGrowth(inputs, {}, plan.costs);
    const realValues = base.values.map((value, index) => value / base.inflationFactors[index]);
    // First year after the last working household member stops.
    const firstRetired = 1 + Math.max(inputs.retirementAge1 - inputs.currentAge1,
        plan.householdMode === 'couple' ? inputs.retirementAge2 - inputs.currentAge2 : 0);
    const minimum = Math.min(...realValues.slice(firstRetired));
    const pensionValue = person => {
        if (person === 2 && plan.householdMode === 'solo') return null;
        const currentAge = inputs[`currentAge${person}`];
        const stopAge = inputs[`retirementAge${person}`];
        const pensionAge = person === 1 ? inputs.pensionAge : inputs.pensionAge2;
        const monthlyPension = person === 1 ? inputs.monthlyPension : inputs.monthlyPension2;
        if (monthlyPension <= 0) return null;
        const offset = Math.max(1, stopAge - currentAge + 1, pensionAge - currentAge);
        if (offset >= base.years.length || currentAge + offset > inputs[`endAge${person}`]) return null;
        return { year: base.years[offset], value: realValues[offset] };
    };
    const mc = simulate ? simulatePlan(plan) : null;
    return { base, realValues, minimum, minimumYear: base.years[realValues.indexOf(minimum, firstRetired)],
        pension1: pensionValue(1), pension2: pensionValue(2), mc };
}

function scenarioMoney(value, currency) {
    return new Intl.NumberFormat(getNumberLocale(), { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
}

function renderSavedScenarios() {
    const list = scenarioElement('savedScenarioList');
    if (!list) return;
    scenarioElement('scenarioCount').textContent = `${savedScenarios.length} / ${SCENARIO_LIMIT}`;
    scenarioElement('scenarioSelectionCount').textContent = scenarioText('scenarioSelectedCount', { count: savedScenarios.filter(p => p.selected).length });
    list.innerHTML = savedScenarios.length ? savedScenarios.map(plan => `
        <article class="saved-scenario-card ${plan.selected ? 'is-selected' : ''}" data-scenario-id="${plan.id}">
            <label class="scenario-select"><input type="checkbox" data-scenario-action="select" ${plan.selected ? 'checked' : ''}>
                <span>${escapeHtml(scenarioText('scenarioSelect'))}</span></label>
            <label class="scenario-name-label" for="name-${plan.id}">${escapeHtml(scenarioText('scenarioName'))}</label>
            <input class="saved-scenario-name" id="name-${plan.id}" data-scenario-action="rename" value="${escapeHtml(plan.name)}" maxlength="60">
            <p class="scenario-card-meta">${escapeHtml(scenarioText(plan.householdMode === 'solo' ? 'householdModeSolo' : 'householdModeCouple'))} · ${plan.currency} · ${plan.startYear}</p>
            <p class="scenario-card-ages">${escapeHtml(scenarioText('scenarioStopAges'))}: <strong>${plan.controls.retirementAge1}${plan.householdMode === 'couple' ? ` / ${plan.controls.retirementAge2}` : ''}</strong></p>
            <div class="scenario-card-actions">
                <button type="button" data-scenario-action="load">${escapeHtml(scenarioText('scenarioLoad'))}</button>
                <button type="button" data-scenario-action="update" title="${escapeHtml(scenarioText('scenarioUpdateHelp'))}">${escapeHtml(scenarioText('scenarioUpdate'))}</button>
                <button type="button" class="scenario-delete" data-scenario-action="delete" aria-label="${escapeHtml(scenarioText('scenarioDelete'))}: ${escapeHtml(plan.name)}">${escapeHtml(scenarioText('scenarioDelete'))}</button>
            </div>
        </article>`).join('') : `<div class="scenario-empty"><strong>${escapeHtml(scenarioText('scenarioEmptyTitle'))}</strong><p>${escapeHtml(scenarioText('scenarioEmpty'))}</p></div>`;
    renderScenarioComparison();
}

let pinnedScenario = null;
let liveComparison = false;
let mobileAlternative = '';
let previousPlanner = null;

function pinScenario() {
    const plan = captureScenario(scenarioText('scenarioBase'), 'base');
    if (!validateSavedScenario(plan)) return setScenarioStatus('scenarioInvalid');
    pinnedScenario = plan;
    liveComparison = true;
    setScenarioStatus('scenarioPinned');
    renderScenarioComparison();
}

function refreshLiveComparison() {
    if (liveComparison) renderScenarioComparison();
}

function syncQuickAges(plan) {
    for (const slider of scenarioElement('scenarioQuick').querySelectorAll('input')) {
        const person = slider.dataset.person;
        slider.closest('label').hidden = person === '2' && plan.householdMode === 'solo';
        slider.min = plan.controls['currentAge' + person] + 1;
        slider.max = Math.min(105, plan.controls['endAge' + person] - 1);
        slider.value = plan.controls['retirementAge' + person];
        scenarioElement('quickAge' + person).textContent = slider.value;
    }
}

function comparisonPlans() {
    const pair = scenarioElement('scenarioPair');
    pair.hidden = true;
    scenarioElement('scenarioQuick').hidden = !liveComparison;
    scenarioElement('scenarioMode').hidden = !pinnedScenario || (liveComparison && !savedScenarios.some(p => p.selected));
    scenarioElement('scenarioMode').textContent = scenarioText(liveComparison ? 'scenarioSavedMode' : 'scenarioLive');
    scenarioElement('scenarioPin').textContent = scenarioText(pinnedScenario ? 'scenarioRepin' : 'scenarioPin');
    if (liveComparison) {
        const current = captureScenario(scenarioText('scenarioCurrent'), 'current');
        syncQuickAges(current);
        return [{ ...pinnedScenario, name: scenarioText('scenarioBase') }, current];
    }
    const selected = savedScenarios.filter(p => p.selected);
    if (window.innerWidth > 767 || selected.length <= 2) return selected;
    const alternatives = selected.slice(1);
    const other = alternatives.find(p => p.id === mobileAlternative) || alternatives[0];
    pair.hidden = false;
    pair.innerHTML = '<label>' + escapeHtml(scenarioText('scenarioSelect')) + ' · ' + escapeHtml(selected[0].name)
        + '<select>' + alternatives.map(p => `<option value="${p.id}" ${other === p ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')
        + '</select></label>';
    return [selected[0], other];
}

// Cache by financial inputs only. A rename or a change of view does not change the projection.
function comparisonResult(plan) {
    const key = JSON.stringify([plan.controls, plan.dynamic, plan.insurance, plan.work, plan.costs, plan.householdMode, plan.startYear]);
    if (!scenarioResultCache.has(key)) {
        if (scenarioResultCache.size >= SCENARIO_LIMIT + 2) scenarioResultCache.delete(scenarioResultCache.keys().next().value);
        scenarioResultCache.set(key, calculateSavedScenario(plan, false));
    }
    return scenarioResultCache.get(key);
}

function renderScenarioComparison() {
    clearTimeout(scenarioRenderTimer);
    const selected = comparisonPlans();
    const target = scenarioElement('scenarioComparison');
    const chart = scenarioElement('scenarioChartWrap');
    const details = scenarioElement('scenarioDetails');
    scenarioElement('scenarioIntro').hidden = Boolean(selected.length);
    if (!selected.length || selected.some(p => p.currency !== selected[0].currency || p.startYear !== selected[0].startYear)) {
        chart.hidden = details.hidden = true;
        target.textContent = selected.length ? scenarioText('scenarioMismatch') : '';
        scenarioComparisonChart?.destroy();
        scenarioComparisonChart = null;
        return;
    }
    const results = selected.map(comparisonResult);
    const money = (value, plan) => scenarioMoney(value, plan.currency);
    const pension = (result, plan) => result ? `${money(result.value, plan)} · ${result.year}` : scenarioText('scenarioNotInHorizon');
    const reference = Math.min(...results.map(r => r.base.years.length - 1),
        Math.max(0, 65 - selected[0].controls.currentAge1));
    const year = selected[0].startYear + reference;
    const summary = [
        ['scenarioStopAges', (r, p) => p.householdMode === 'couple' ? p.controls.retirementAge1 + ' / ' + p.controls.retirementAge2 : p.controls.retirementAge1],
        ['scenarioSuccess', r => r.mc ? (r.mc.successRate * 100).toFixed(1) + '%' : '…'],
        ['scenarioAtYear', (r, p) => money(r.realValues[reference], p)],
        ['scenarioMinimum', (r, p) => money(r.minimum, p) + ' · ' + r.minimumYear],
        ['scenarioShortfall', r => r.base.firstShortfallYear ?? scenarioText('scenarioNoShortfall')]
    ];
    const extra = [
        ['dynTitle', (r, p) => p.dynamic?.enabled ? scenarioText('dynRule', p.dynamic) + ' · ' + money(flexibleBudget(p.controls.annualSpending, p.dynamic) / 12, p) : scenarioText('dynFixed')],
        ['dynYears', r => r.mc ? r.mc.meanCutYears.toLocaleString(getNumberLocale(), { maximumFractionDigits: 1 }) : '…'],
        ['insuranceTotal', (r, p) => money(realInsuranceTotal(r.base), p)],
        ['workTitle', (r, p) => describeWorkPlan(p)],
        ['scenarioHorizon', r => r.base.years[0] + '–' + r.base.years.at(-1)],
        ['scenarioPension1', (r, p) => pension(r.pension1, p)],
        ['scenarioPension2', (r, p) => pension(r.pension2, p)],
        ['scenarioFinal', (r, p) => money(r.realValues.at(-1), p)],
        ['scenarioMedian', (r, p) => r.mc ? money(r.mc.finalP50, p) : '…'],
        ['scenarioDownside', (r, p) => r.mc ? money(r.mc.finalP10, p) : '…'],
        ['scenarioAssumptions', (r, p) => p.controls.portfolioReturns + '% / ' + p.controls.inflation + '%'],
        ['scenarioVolatility', (r, p) => p.controls.returnVolatility + '% / ' + p.controls.inflationVolatility + '%'],
        ['simulationCount', (r, p) => p.controls.simulationCount]
    ].filter(([key]) => key !== 'scenarioPension2' || selected.some(p => p.householdMode === 'couple'));
    const table = rows => `<table class="scenario-table" style="--plans:${selected.length}">
        <thead><tr><th scope="col">${escapeHtml(scenarioText('scenarioMetric'))}</th>${selected.map((p,i) =>
            `<th scope="col"><span class="scenario-dot" style="background:${scenarioColors[i]}"></span>${escapeHtml(p.name)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(([key, value]) => `<tr><th scope="row">${escapeHtml(scenarioText(key, { year }))}</th>${selected.map((p,i) => {
            const r = results[i];
            const delta = r.realValues[reference] - results[0].realValues[reference];
            const change = key === 'scenarioAtYear' && i ? `<small>${delta > 0 ? '+' : ''}${escapeHtml(money(delta,p))}</small>` : '';
            const color = key === 'scenarioShortfall' ? (r.base.hasShortfall ? 'scenario-negative' : 'scenario-positive') : '';
            return `<td class="${color}">${escapeHtml(String(value(r,p)))}${change}</td>`;
        }).join('')}</tr>`).join('')}</tbody></table>`;
    function drawTables() {
        target.innerHTML = table(summary);
        scenarioElement('scenarioMore').innerHTML = table(extra) + '<p class="scenario-note">'
            + escapeHtml(scenarioText('scenarioPurchasingPower', { year: selected[0].startYear })) + '</p>';
    }
    scenarioElement('scenarioReal').textContent = scenarioText('scenarioReal', { year: selected[0].startYear });
    chart.hidden = details.hidden = false;
    drawTables();
    drawScenarioChart(selected, results);
    // Keep the sliders responsive. Cancel pending simulations as soon as the inputs change.
    const pending = results.findIndex(r => !r.mc);
    if (pending >= 0) {
        function simulateNext(index) {
            results[index].mc = simulatePlan(selected[index]);
            drawTables();
            const next = results.findIndex(r => !r.mc);
            if (next >= 0) scenarioRenderTimer = setTimeout(() => simulateNext(next), 0);
        }
        scenarioRenderTimer = setTimeout(() => simulateNext(pending), 210);
    }
}

function drawScenarioChart(selected, results) {
    const years = Array.from({ length: Math.max(...results.map(r => r.base.years.length)) }, (_, i) => selected[0].startYear + i);
    scenarioElement('scenarioComparisonChart').setAttribute('aria-label', scenarioText('scenarioChartTitle'));
    const data = { labels: years, datasets: selected.map((plan, i) => ({
        label: plan.name, data: years.map((_, j) => results[i].realValues[j] ?? null),
        borderColor: scenarioColors[i], backgroundColor: scenarioColors[i], borderWidth: 2.5,
        borderDash: i === 0 && selected.length > 1 ? [6, 4] : [],
        pointRadius: 0, pointHoverRadius: 4, tension: 0, spanGaps: false
    })) };
    if (scenarioComparisonChart?.update && scenarioComparisonChart.currency === selected[0].currency) {
        scenarioComparisonChart.data = data;
        scenarioComparisonChart.update('none');
        return;
    }
    scenarioComparisonChart?.destroy();
    scenarioComparisonChart = new Chart(scenarioElement('scenarioComparisonChart').getContext('2d'), {
        type: 'line', data, options: { animation: false, responsive: true, maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: { legend: { display: false },
                tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${scenarioMoney(ctx.parsed.y, selected[0].currency)}` } } },
            scales: { x: { ticks: { maxTicksLimit: 7 } }, y: { ticks: { callback: value => new Intl.NumberFormat(getNumberLocale(), { style: 'currency', currency: selected[0].currency, notation: 'compact', maximumFractionDigits: 1 }).format(value) } } }
        }
    });
    scenarioComparisonChart.currency = selected[0].currency;
}

function handleScenarioAction(action, id, value) {
    const plan = savedScenarios.find(item => item.id === id);
    if (!plan) return;
    if (action === 'load') {
        previousPlanner = captureScenario(scenarioText('scenarioCurrent'), 'previous');
        scenarioUndoState = null;
        restoreNamedScenario(plan);
        return;
    }
    if (action === 'select' && value && savedScenarios.filter(item => item.selected).length >= SCENARIO_COMPARE_LIMIT) {
        renderSavedScenarios(); setScenarioStatus('scenarioCompareLimit'); return;
    }
    if (action === 'rename' && !String(value).trim()) { renderSavedScenarios(); setScenarioStatus('scenarioNameRequired'); return; }
    const next = scenarioClone(savedScenarios);
    const index = next.findIndex(item => item.id === id);
    if (action === 'delete') next.splice(index, 1);
    else if (action === 'rename') next[index].name = String(value).trim().slice(0, 60);
    else if (action === 'select') next[index].selected = Boolean(value);
    else if (action === 'update') {
        next[index] = { ...captureScenario(plan.name, plan.id), selected: plan.selected };
        if (!validateSavedScenario(next[index])) { setScenarioStatus('scenarioInvalid'); return; }
    } else return;
    if (action === 'select') liveComparison = false;
    const committed = commitSavedScenarios(next, action === 'delete' ? 'scenarioDeleted' : action === 'update' ? 'scenarioUpdated' : 'scenarioChanged', action === 'rename' ? { name: next[index].name, renameId: id } : { name: plan.name }, ['delete', 'update'].includes(action));
    if (!committed) renderSavedScenarios();
}

function undoSavedScenarioChange() {
    if (previousPlanner) {
        const prior = previousPlanner;
        previousPlanner = null;
        return restoreNamedScenario(prior);
    }
    if (scenarioUndoState && commitSavedScenarios(scenarioUndoState, 'scenarioUndone')) {
        scenarioUndoState = null; scenarioElement('scenarioUndo').hidden = true;
        return true;
    }
    return false;
}

document.addEventListener('DOMContentLoaded', () => {
    try { savedScenarios = readSavedScenarios(); }
    catch { scenarioStorageUnreadable = true; setScenarioStatus('scenarioStorageError'); }
    renderSavedScenarios();
    scenarioElement('scenarioPin').addEventListener('click', pinScenario);
    scenarioElement('scenarioMode').addEventListener('click', () => {
        liveComparison = !liveComparison;
        renderScenarioComparison();
    });
    scenarioElement('scenarioPair').addEventListener('change', event => {
        mobileAlternative = event.target.value;
        renderScenarioComparison();
    });
    scenarioElement('scenarioQuick').addEventListener('input', event => {
        const slider = scenarioElement('retirementAge' + event.target.dataset.person);
        slider.value = event.target.value;
        slider.dispatchEvent(new Event('input'));
    });
    window.matchMedia('(max-width: 767px)').addEventListener('change', renderScenarioComparison);
    function togglePanel(button, panel) {
        panel.hidden = !panel.hidden;
        button.setAttribute('aria-expanded', String(!panel.hidden));
    }
    const saveButton = scenarioElement('scenarioSaveToggle');
    const saveForm = scenarioElement('scenarioSaveForm');
    saveButton.addEventListener('click', () => {
        togglePanel(saveButton, saveForm);
        if (!saveForm.hidden) scenarioElement('scenarioName').focus();
    });
    scenarioElement('scenarioManageToggle').addEventListener('click', event => {
        togglePanel(event.currentTarget, scenarioElement('scenarioManage'));
    });
    scenarioElement('scenarioSaveForm').addEventListener('submit', event => {
        event.preventDefault();
        if (saveNamedScenario(scenarioElement('scenarioName').value)) {
            scenarioElement('scenarioName').value = '';
            togglePanel(saveButton, saveForm);
            saveButton.focus();
        }
    });
    scenarioElement('savedScenarioList').addEventListener('click', event => {
        const button = event.target.closest('button[data-scenario-action]');
        if (button) handleScenarioAction(button.dataset.scenarioAction, button.closest('[data-scenario-id]').dataset.scenarioId);
    });
    scenarioElement('savedScenarioList').addEventListener('change', event => {
        const input = event.target.closest('input[data-scenario-action]');
        if (input) handleScenarioAction(input.dataset.scenarioAction, input.closest('[data-scenario-id]').dataset.scenarioId,
            input.type === 'checkbox' ? input.checked : input.value);
    });
    scenarioElement('scenarioUndo').addEventListener('click', undoSavedScenarioChange);
});
