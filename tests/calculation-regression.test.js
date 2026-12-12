const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createMockElement(overrides = {}) {
    return {
        value: '0',
        checked: false,
        textContent: '',
        innerText: '',
        innerHTML: '',
        append(...nodes) { this.children = (this.children || []).concat(nodes); },
        replaceChildren(...children) { this.children = children; },
        dataset: {},
        style: {},
        classList: {
            toggle() {},
            add() {},
            remove() {}
        },
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {},
        setAttribute() {},
        querySelector() {
            return null;
        },
        querySelectorAll() {
            return [];
        },
        closest() {
            return null;
        },
        focus() {},
        getContext() {
            return {};
        },
        ...overrides
    };
}

function loadSimulationApi(storedValues = {}) {
    const scriptPath = path.join(__dirname, '..', 'script.js');
    const source = fs.readFileSync(path.join(__dirname, '..', 'projection.js'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, '..', 'work.js'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, '..', 'insurance.js'), 'utf8') + '\n' + ['dynamic.js', 'historical-data.js', 'history.js'].map(file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')).join('\n') + '\n' + fs.readFileSync(scriptPath, 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, '..', 'scenarios.js'), 'utf8') + `
globalThis.__testExports = {
    calculateScenarioPortfolioGrowth,
    getProjectionDuration,
    getStressScenarioDefinition, historyPath, historicalWindows,
    runMonteCarloAnalysis,
    buildInflationFactors,
    getPercentile,
    getCurrentAssetsStep,
    normalizeCurrentAssetsValue,
    normalizeExtraCost,
    applyExtraCostFieldUpdate,
    loadExtraCostsFromStorage,
    renderExtraCosts,
    updateChart,
    formatCurrencyAmount,
    setHouseholdMode,
    captureScenario, validateSavedScenario, readSavedScenarios, saveNamedScenario,
    restoreNamedScenario, calculateSavedScenario, renderSavedScenarios, renderScenarioComparison,
    handleScenarioAction, undoSavedScenarioChange, seededScenarioRandom,
    pinScenario, comparisonPlans, comparisonResult,
    setWidth(width) { window.innerWidth = width; },
    getSavedScenarios() { return savedScenarios; },
    setSavedScenarios(value) { savedScenarios = value; },
    setStorageFailure(value) { globalThis.__storageFailure = value; },
    getExtraCosts() { return extraCosts; },
    getInputs: getSimulationInputs,
    setScenarioFactory(factory) { buildRandomScenario = factory; },
    setExtraCosts(value) { extraCosts = value; },
    resetExtraCosts() { extraCosts = []; }
};
`;

    const elements = new Map();
    const getElement = (id) => {
        if (!elements.has(id)) {
            const defaults = {};

            if (id === 'showRealValues') {
                defaults.checked = false;
            }

            if (id === 'analysisMode') {
                defaults.value = 'deterministic';
            }

            elements.set(id, createMockElement(defaults));
        }

        return elements.get(id);
    };

    const document = {
        createElement() { return createMockElement(); },
        documentElement: { lang: 'en' },
        getElementById(id) {
            return getElement(id);
        },
        querySelector() {
            return createMockElement();
        },
        querySelectorAll() {
            return [];
        },
        addEventListener() {}
    };

    const translations = [];
    const charts = [];
    const i18next = {
        resolvedLanguage: 'en',
        language: 'en',
        use() {
            return this;
        },
        init() {
            return {
                then() {
                    return this;
                }
            };
        },
        changeLanguage(language) {
            this.language = language;
            this.resolvedLanguage = language;
            return Promise.resolve();
        },
        t(key, params) {
            translations.push({ key, params });
            return key;
        }
    };

    const sandbox = {
        console,
        Math,
        Date,
        JSON,
        Intl,
        Promise,
        setTimeout() { return 1; },
        clearTimeout() {},
        Set,
        Map,
        Array,
        Number,
        String,
        Object,
        navigator: { language: 'en-US' },
        localStorage: {
            getItem(key) {
                return storedValues[key] ?? null;
            },
            setItem(key, value) {
                if (sandbox.__storageFailure) throw new Error('Storage unavailable');
                storedValues[key] = value;
            },
            removeItem(key) { delete storedValues[key]; }
        },
        window: {
            innerWidth: 1280,
            addEventListener() {},
            removeEventListener() {},
            handleExtraCostActionByParams() {}
        },
        document,
        Event: class Event {
            constructor(type) {
                this.type = type;
            }
        },
        Chart: function Chart(context, config) {
            charts.push(config);
            return {
                destroy() {}
            };
        },
        i18next,
        i18nextHttpBackend: {},
        i18nextBrowserLanguageDetector: {}
    };

    sandbox.globalThis = sandbox;

    vm.runInNewContext(source, sandbox, { filename: scriptPath });
    sandbox.__testExports.getElement = getElement;
    sandbox.__testExports.charts = charts;
    sandbox.__testExports.translations = translations;
    return sandbox.__testExports;
}

function plain(value) {
    return JSON.parse(JSON.stringify(value));
}

function assertAlmostEqual(actual, expected, epsilon = 1e-9) {
    assert.ok(Math.abs(actual - expected) <= epsilon, `Expected ${actual} to be within ${epsilon} of ${expected}`);
}

function assertArrayAlmostEqual(actual, expected, epsilon = 1e-9) {
    assert.equal(actual.length, expected.length, 'Array lengths differ');

    actual.forEach((value, index) => {
        assertAlmostEqual(value, expected[index], epsilon);
    });
}

function createBaseInputs() {
    return {
        householdMode: 'couple',
        currentAge1: 30,
        retirementAge1: 32,
        endAge1: 34,
        currentAge2: 30,
        retirementAge2: 31,
        endAge2: 34,
        pensionAge: 80,
        monthlyPension: 0,
        pensionAge2: 80,
        monthlyPension2: 0,
        currentAssets: 1000,
        annualReturn: 0,
        annualSpending: 80,
        annualContribution: 100,
        annualContribution2: 50,
        inflation: 0
    };
}

test('deterministic scenario preserves expected phase transitions and yearly values', () => {
    const api = loadSimulationApi();
    api.resetExtraCosts();

    const inputs = createBaseInputs();
    const result = api.calculateScenarioPortfolioGrowth(inputs);
    const startYear = new Date().getFullYear();

    assert.deepEqual(plain(result.years), [startYear, startYear + 1, startYear + 2, startYear + 3, startYear + 4]);
    assert.deepEqual(plain(result.values), [1000, 1100, 1150, 1070, 990]);
    assert.deepEqual(plain(result.growthYears), [startYear, startYear + 1]);
    assert.deepEqual(plain(result.growthValues), [1000, 1100]);
    assert.deepEqual(plain(result.oneWorksYears), [startYear + 1, startYear + 2]);
    assert.deepEqual(plain(result.oneWorksValues), [1100, 1150]);
    assert.deepEqual(plain(result.withdrawalYears), [startYear + 2, startYear + 3, startYear + 4]);
    assert.deepEqual(plain(result.withdrawalValues), [1150, 1070, 990]);
    assert.deepEqual(plain(result.cashflowNet), [0, 100, 50, -80, -80]);
});

test('extra costs are applied only within their configured year range', () => {
    const api = loadSimulationApi();
    const startYear = new Date().getFullYear();

    api.setExtraCosts([
        {
            id: 'cost-1',
            preset: 'other',
            label: 'Test cost',
            type: 'yearly',
            amount: 10,
            startYear: startYear + 1,
            endYear: startYear + 2
        }
    ]);

    const result = api.calculateScenarioPortfolioGrowth(createBaseInputs());

    assert.deepEqual(plain(result.cashflowExtras), [0, 10, 10, 0, 0]);
    assert.deepEqual(plain(result.values), [1000, 1090, 1130, 1050, 970]);
    assert.deepEqual(plain(result.cashflowNet), [0, 90, 40, -80, -80]);
});

test('stress extra cost scenario inflates the shock amount to the target year', () => {
    const api = loadSimulationApi();
    api.resetExtraCosts();

    const inputs = {
        ...createBaseInputs(),
        endAge1: 42,
        endAge2: 42,
        annualSpending: 40000,
        inflation: 2
    };

    const definition = api.getStressScenarioDefinition('stress-extra-cost', inputs);
    const startYear = new Date().getFullYear();
    const expectedShockAmount = 30000 * Math.pow(1.02, 5);

    assert.equal(definition.summaryParams.year, startYear + 5);
    assertAlmostEqual(definition.summaryParams.amount, expectedShockAmount);
    assertAlmostEqual(definition.scenario.extraCostShocks[5], expectedShockAmount);
});

test('stress bear after 5 years delays the bad return sequence until years 6-8', () => {
    const api = loadSimulationApi();
    api.resetExtraCosts();

    const inputs = {
        ...createBaseInputs(),
        endAge1: 45,
        endAge2: 45,
        annualReturn: 4
    };

    const definition = api.getStressScenarioDefinition('stress-bear-5', inputs);

    assertArrayAlmostEqual(
        definition.scenario.annualReturnRates.slice(0, 8),
        [0.04, 0.04, 0.04, 0.04, 0.04, -0.18, -0.1, 0]
    );
});

test('stress bear after 10 years delays the bad return sequence until years 11-13', () => {
    const api = loadSimulationApi();
    api.resetExtraCosts();

    const inputs = {
        ...createBaseInputs(),
        endAge1: 50,
        endAge2: 50,
        annualReturn: 4
    };

    const definition = api.getStressScenarioDefinition('stress-bear-10', inputs);

    assertArrayAlmostEqual(
        definition.scenario.annualReturnRates.slice(0, 13),
        [0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, -0.18, -0.1, 0]
    );
});

test('Monte Carlo with zero volatility matches the deterministic projection exactly', () => {
    const api = loadSimulationApi();
    api.resetExtraCosts();

    const inputs = createBaseInputs();
    const deterministic = api.calculateScenarioPortfolioGrowth(inputs);
    const monteCarlo = api.runMonteCarloAnalysis(inputs, 8, 0, 0);

    assert.deepEqual(plain(monteCarlo.p10), plain(deterministic.values));
    assert.deepEqual(plain(monteCarlo.p50), plain(deterministic.values));
    assert.deepEqual(plain(monteCarlo.p90), plain(deterministic.values));
    assert.equal(monteCarlo.successRate, 1);
    assert.equal(monteCarlo.finalP50, deterministic.values[deterministic.values.length - 1]);
});

test('pension income starts exactly in the first eligible retirement year', () => {
    const api = loadSimulationApi();
    api.resetExtraCosts();

    const result = api.calculateScenarioPortfolioGrowth({
        currentAge1: 64,
        retirementAge1: 64,
        endAge1: 66,
        currentAge2: 64,
        retirementAge2: 64,
        endAge2: 66,
        pensionAge: 65,
        monthlyPension: 100,
        pensionAge2: 65,
        monthlyPension2: 100,
        currentAssets: 100,
        annualReturn: 0,
        annualSpending: 2400,
        annualContribution: 0,
        annualContribution2: 0,
        inflation: 0
    });

    assert.deepEqual(plain(result.cashflowPensions), [0, 2400, 2400]);
    assert.deepEqual(plain(result.cashflowSpending), [0, 2400, 2400]);
    assert.deepEqual(plain(result.values), [100, 100, 100]);
});

test('portfolio value is floored at zero under severe negative cashflow', () => {
    const api = loadSimulationApi();
    api.resetExtraCosts();

    const result = api.calculateScenarioPortfolioGrowth({
        currentAge1: 64,
        retirementAge1: 64,
        endAge1: 66,
        currentAge2: 64,
        retirementAge2: 64,
        endAge2: 66,
        pensionAge: 80,
        monthlyPension: 0,
        pensionAge2: 80,
        monthlyPension2: 0,
        currentAssets: 50,
        annualReturn: 0,
        annualSpending: 200,
        annualContribution: 0,
        annualContribution2: 0,
        inflation: 0
    });

    assert.deepEqual(plain(result.values), [50, 0, 0]);
    assert.ok(plain(result.values).every(value => value >= 0));
});

test('stress pension scenario reduces pension cashflow and resulting portfolio values', () => {
    const api = loadSimulationApi();
    api.resetExtraCosts();

    const inputs = {
        currentAge1: 64,
        retirementAge1: 64,
        endAge1: 66,
        currentAge2: 64,
        retirementAge2: 64,
        endAge2: 66,
        pensionAge: 65,
        monthlyPension: 100,
        pensionAge2: 65,
        monthlyPension2: 100,
        currentAssets: 0,
        annualReturn: 0,
        annualSpending: 0,
        annualContribution: 0,
        annualContribution2: 0,
        inflation: 0
    };

    const base = api.calculateScenarioPortfolioGrowth(inputs);
    const stressDefinition = api.getStressScenarioDefinition('stress-pension', inputs);
    const stress = api.calculateScenarioPortfolioGrowth(inputs, stressDefinition.scenario);

    assert.deepEqual(plain(base.cashflowPensions), [0, 2400, 2400]);
    assert.deepEqual(plain(stress.cashflowPensions), [0, 1920, 1920]);
    assert.deepEqual(plain(base.values), [0, 2400, 4800]);
    assert.deepEqual(plain(stress.values), [0, 1920, 3840]);
});

test('stress inflation scenario applies the custom inflation path to retirement spending', () => {
    const api = loadSimulationApi();
    api.resetExtraCosts();

    const inputs = {
        currentAge1: 64,
        retirementAge1: 64,
        endAge1: 69,
        currentAge2: 64,
        retirementAge2: 64,
        endAge2: 69,
        pensionAge: 80,
        monthlyPension: 0,
        pensionAge2: 80,
        monthlyPension2: 0,
        currentAssets: 1000,
        annualReturn: 0,
        annualSpending: 100,
        annualContribution: 0,
        annualContribution2: 0,
        inflation: 2
    };

    const stressDefinition = api.getStressScenarioDefinition('stress-inflation', inputs);
    const stress = api.calculateScenarioPortfolioGrowth(inputs, stressDefinition.scenario);
    const expectedSpending = [0, 105, 111.3, 119.091, 126.23646, 132.548283];

    assertArrayAlmostEqual(plain(stress.cashflowSpending), expectedSpending);
    assertAlmostEqual(stress.values[stress.values.length - 1], 405.824257);
});

test('one-time and yearly extra costs remain distinct in yearly cashflow output', () => {
    const api = loadSimulationApi();
    const startYear = new Date().getFullYear();

    api.setExtraCosts([
        {
            id: 'cost-once',
            preset: 'other',
            label: 'One-time',
            type: 'one-time',
            amount: 10,
            startYear: startYear + 1,
            endYear: startYear + 1
        },
        {
            id: 'cost-yearly',
            preset: 'other',
            label: 'Yearly',
            type: 'yearly',
            amount: 20,
            startYear: startYear + 2,
            endYear: startYear + 3
        }
    ]);

    const result = api.calculateScenarioPortfolioGrowth(createBaseInputs());

    assert.deepEqual(plain(result.cashflowExtras), [0, 10, 20, 20, 0]);
    assert.deepEqual(plain(result.values), [1000, 1090, 1120, 1020, 940]);
});

test('solo mode uses only person 1 duration and keeps working contributions until retirement', () => {
    const api = loadSimulationApi();
    api.resetExtraCosts();

    const result = api.calculateScenarioPortfolioGrowth({
        ...createBaseInputs(),
        householdMode: 'solo',
        retirementAge1: 32,
        endAge1: 34,
        currentAge2: 30,
        retirementAge2: 60,
        endAge2: 90,
        annualContribution: 100,
        annualContribution2: 999,
        annualSpending: 80
    });

    assert.deepEqual(plain(result.years).length, 5);
    assert.deepEqual(plain(result.cashflowContributions), [0, 100, 100, 0, 0]);
    assert.deepEqual(plain(result.cashflowNet), [0, 100, 100, -80, -80]);
    assert.deepEqual(plain(result.ages2), [null, null, null, null, null]);
});

test('solo mode does not add hidden partner pension income', () => {
    const api = loadSimulationApi();
    api.resetExtraCosts();

    const result = api.calculateScenarioPortfolioGrowth({
        ...createBaseInputs(),
        householdMode: 'solo',
        currentAge1: 64,
        retirementAge1: 64,
        endAge1: 66,
        currentAge2: 64,
        retirementAge2: 64,
        endAge2: 90,
        pensionAge: 65,
        monthlyPension: 100,
        pensionAge2: 65,
        monthlyPension2: 1000,
        currentAssets: 0,
        annualContribution: 0,
        annualContribution2: 0,
        annualSpending: 1200,
        annualReturn: 0,
        inflation: 0
    });

    assert.deepEqual(plain(result.cashflowPensions), [0, 1200, 1200]);
    assert.deepEqual(plain(result.cashflowNet), [0, 0, 0]);
    assert.deepEqual(plain(result.values), [0, 0, 0]);
});

test('current assets slider step increases by configured asset range', () => {
    const api = loadSimulationApi();

    assert.equal(api.getCurrentAssetsStep(0), 5000);
    assert.equal(api.getCurrentAssetsStep(100000), 5000);
    assert.equal(api.getCurrentAssetsStep(100001), 5000);
    assert.equal(api.getCurrentAssetsStep(500000), 5000);
    assert.equal(api.getCurrentAssetsStep(500001), 10000);
    assert.equal(api.getCurrentAssetsStep(1000000), 10000);
    assert.equal(api.getCurrentAssetsStep(1000001), 50000);
    assert.equal(api.getCurrentAssetsStep(3000000), 50000);
});

test('current assets values snap in the direction of travel when crossing a step boundary', () => {
    const api = loadSimulationApi();

    assert.equal(api.normalizeCurrentAssetsValue(101000, { direction: 1 }), 105000);
    assert.equal(api.normalizeCurrentAssetsValue(499000, { direction: 1 }), 500000);
    assert.equal(api.normalizeCurrentAssetsValue(505000, { direction: 1 }), 510000);
    assert.equal(api.normalizeCurrentAssetsValue(495000, { direction: -1 }), 495000);
    assert.equal(api.normalizeCurrentAssetsValue(1010000, { direction: 1 }), 1050000);
    assert.equal(api.normalizeCurrentAssetsValue(3010000, { direction: 1 }), 3000000);
    assert.equal(api.normalizeCurrentAssetsValue(3010000, { direction: -1 }), 3000000);
    assert.equal(api.normalizeCurrentAssetsValue(4000000, { direction: 1 }), 3000000);
});

function retiredInputs(overrides = {}) {
    return {
        ...createBaseInputs(),
        householdMode: 'solo',
        currentAge1: 60,
        retirementAge1: 60,
        endAge1: 65,
        pensionAge: 63,
        monthlyPension: 2000,
        currentAssets: 10000,
        annualSpending: 20000,
        annualContribution: 0,
        ...overrides
    };
}

function configureChart(api, inputs, mode, showRealValues) {
    api.setHouseholdMode(inputs.householdMode, { refresh: false });
    for (const [key, value] of Object.entries(inputs)) {
        if (key !== 'householdMode') {
            api.getElement(key === 'annualReturn' ? 'portfolioReturns' : key).value = String(value);
        }
    }
    api.getElement('analysisMode').value = mode;
    api.getElement('showRealValues').checked = showRealValues;
    api.getElement('simulationCount').value = '2';
    api.getElement('returnVolatility').value = '0';
    api.getElement('inflationVolatility').value = '0';
    api.updateChart();
}

test('later pension surpluses cannot turn an earlier funding failure into Monte Carlo success', () => {
    const api = loadSimulationApi();
    const inputs = retiredInputs();
    const result = api.calculateScenarioPortfolioGrowth(inputs);
    assert.deepEqual(plain(result.values), [10000, 0, 0, 4000, 8000, 12000]);
    assert.deepEqual(plain(result.cashflowShortfall), [0, 10000, 20000, 0, 0, 0]);
    assert.equal(result.hasShortfall, true);
    assert.equal(result.firstShortfallYear, new Date().getFullYear() + 1);
    assert.equal(api.runMonteCarloAnalysis(inputs, 5, 0, 0).successRate, 0);
});

test('pension-funded spending succeeds with zero assets throughout', () => {
    const api = loadSimulationApi();
    const inputs = retiredInputs({ currentAssets: 0, pensionAge: 60, annualSpending: 24000 });
    const result = api.calculateScenarioPortfolioGrowth(inputs);
    assert.deepEqual(plain(result.values), [0, 0, 0, 0, 0, 0]);
    assert.equal(result.hasShortfall, false);
    assert.equal(result.firstShortfallYear, null);
    assert.equal(api.runMonteCarloAnalysis(inputs, 5, 0, 0).successRate, 1);
});

test('spending the last euro at the horizon succeeds but an unfunded cent fails', () => {
    const api = loadSimulationApi();
    const inputs = retiredInputs({ endAge1: 61, currentAssets: 100, annualSpending: 100 });
    assert.equal(api.runMonteCarloAnalysis(inputs, 2, 0, 0).successRate, 1);
    assert.equal(api.runMonteCarloAnalysis({ ...inputs, currentAssets: 99.99 }, 2, 0, 0).successRate, 0);
});

test('an unaffordable current-year extra cost fails even when later income rebuilds assets', () => {
    const api = loadSimulationApi();
    const year = new Date().getFullYear();
    api.setExtraCosts([{ amount: 10001, startYear: year, endYear: year, type: 'one-time' }]);
    const inputs = retiredInputs({ pensionAge: 60, annualSpending: 0 });
    const result = api.calculateScenarioPortfolioGrowth(inputs);
    assert.equal(result.cashflowShortfall[0], 1);
    assert.equal(result.firstShortfallYear, year);
    assert.ok(result.values.at(-1) > 0);
    assert.equal(api.runMonteCarloAnalysis(inputs, 2, 0, 0).successRate, 0);
});

test('either retired partner receives their pension while the other still works', () => {
    const api = loadSimulationApi();
    const inputs = {
        ...createBaseInputs(), currentAge1: 65, retirementAge1: 65, endAge1: 70,
        currentAge2: 60, retirementAge2: 63, endAge2: 65,
        pensionAge: 65, monthlyPension: 1000, annualContribution2: -5000
    };
    const result = api.calculateScenarioPortfolioGrowth(inputs);
    assert.deepEqual(plain(result.cashflowPensions), [0, 12000, 12000, 12000, 12000, 12000]);
    assert.equal(result.cashflowNet[1], 7000);
    const swapped = api.calculateScenarioPortfolioGrowth({
        ...inputs, currentAge1: 60, retirementAge1: 63, endAge1: 65,
        currentAge2: 65, retirementAge2: 65, endAge2: 70,
        pensionAge: 80, monthlyPension: 0, pensionAge2: 65, monthlyPension2: 1000
    });
    assert.deepEqual(plain(swapped.cashflowPensions), plain(result.cashflowPensions));
    const stress = api.calculateScenarioPortfolioGrowth(inputs, api.getStressScenarioDefinition('stress-pension', inputs).scenario);
    assert.equal(stress.cashflowPensions[1], 9600);
});

test('pension requires the person to stop work and ends after their own end age', () => {
    const api = loadSimulationApi();
    const result = api.calculateScenarioPortfolioGrowth({
        ...createBaseInputs(), currentAge1: 65, retirementAge1: 66, endAge1: 68,
        currentAge2: 60, retirementAge2: 60, endAge2: 65,
        pensionAge: 65, monthlyPension: 1000
    });
    assert.deepEqual(plain(result.cashflowPensions), [0, 0, 12000, 12000, 0, 0]);
});

test('stored expired costs stay in the past after loading, rendering and amount edits', () => {
    const year = new Date().getFullYear();
    const api = loadSimulationApi({ fireExtraCosts: JSON.stringify([
        { id: 'car', type: 'one-time', amount: 25000, startYear: year - 1, endYear: year - 1 },
        { id: 'studies', type: 'yearly', amount: 10000, startYear: year - 3, endYear: year - 1 }
    ]) });
    const costs = api.loadExtraCostsFromStorage();
    assert.equal(costs[0].startYear, year - 1);
    assert.equal(costs[1].endYear, year - 1);
    api.applyExtraCostFieldUpdate(costs[0], 'amount', '30000');
    assert.equal(costs[0].startYear, year - 1);
    api.setExtraCosts(costs);
    api.renderExtraCosts();
    assert.ok(api.getElement('extraCostsList').innerHTML.includes(`value="${year - 1}" selected`));
    assert.deepEqual(plain(api.calculateScenarioPortfolioGrowth(createBaseInputs()).cashflowExtras), [0, 0, 0, 0, 0]);
});

test('an ongoing historical recurring cost is charged only for its remaining years', () => {
    const api = loadSimulationApi();
    const year = new Date().getFullYear();
    api.setExtraCosts([api.normalizeExtraCost({ type: 'yearly', amount: 10, startYear: year - 2, endYear: year + 1 })]);
    assert.deepEqual(plain(api.calculateScenarioPortfolioGrowth(createBaseInputs()).cashflowExtras), [10, 10, 0, 0, 0]);
});

test('Monte Carlo ranks purchasing power per path before computing percentiles', () => {
    const api = loadSimulationApi();
    let sample = 0;
    api.setScenarioFactory(() => sample++ % 2 === 0
        ? { annualReturnRates: [0], annualInflationRates: [0] }
        : { annualReturnRates: [0.1], annualInflationRates: [0.2] });
    const inputs = retiredInputs({ endAge1: 61, currentAssets: 100, annualSpending: 0, monthlyPension: 0 });
    const nominal = api.runMonteCarloAnalysis(inputs, 2, 0, 0);
    const real = api.runMonteCarloAnalysis(inputs, 2, 0, 0, true);
    assertAlmostEqual(nominal.finalP50, 105);
    assertAlmostEqual(real.finalP50, (100 + 110 / 1.2) / 2);
    assertAlmostEqual(real.finalP10, (110 / 1.2) * 0.9 + 100 * 0.1);
    assertAlmostEqual(real.finalP90, (110 / 1.2) * 0.1 + 100 * 0.9);
    assert.equal(real.successRate, nominal.successRate);
});

test('stress charts and summary use each scenarios own inflation path', () => {
    const api = loadSimulationApi();
    const inputs = retiredInputs({ currentAssets: 100000, monthlyPension: 0, annualSpending: 10000, inflation: 2 });
    configureChart(api, inputs, 'stress-inflation', true);
    const portfolio = api.charts.at(-2).data.datasets;
    const cashflow = api.charts.at(-1).data.datasets;
    const stressFactors = [1, 1.05, 1.113, 1.19091, 1.2623646, 1.32548283];
    const stressNominal = [100000, 89500, 78370, 66460.9, 53837.254, 40582.4257];
    assertArrayAlmostEqual(portfolio[0].data, stressNominal.map((v, i) => v / stressFactors[i]));
    const base = api.calculateScenarioPortfolioGrowth(inputs);
    assertArrayAlmostEqual(portfolio[1].data, base.values.map((v, i) => v / 1.02 ** i));
    assertArrayAlmostEqual(cashflow.find(d => d.label === 'cashflowSpending').data, [0, -10000, -10000, -10000, -10000, -10000]);
    const summary = api.translations.findLast(t => t.key === 'stressSummaryInflation').params;
    assert.equal(summary.ending, api.formatCurrencyAmount(40582.4257 / 1.32548283));
    assert.equal(summary.delta, api.formatCurrencyAmount(40582.4257 / 1.32548283 - base.values.at(-1) / 1.02 ** 5));
    configureChart(api, inputs, 'stress-inflation', false);
    assertArrayAlmostEqual(api.charts.at(-2).data.datasets[0].data, stressNominal);
});

test('Monte Carlo charts and summaries do not deflate real percentiles a second time', () => {
    const api = loadSimulationApi();
    const inputs = retiredInputs({ currentAssets: 100000, annualSpending: 0, monthlyPension: 0, inflation: 2 });
    configureChart(api, inputs, 'monte-carlo', true);
    const median = api.charts.at(-2).data.datasets.find(d => d.label === 'portfolioMonteCarloMedian');
    assertArrayAlmostEqual(median.data, [0, 1, 2, 3, 4, 5].map(i => 100000 / 1.02 ** i));
    const summary = api.translations.findLast(t => t.key === 'analysisSummaryMedian').params;
    assert.equal(summary.amount, api.formatCurrencyAmount(100000 / 1.02 ** 5));
});

test('deterministic and stress summaries disclose earlier shortfalls after recovery', () => {
    const api = loadSimulationApi();
    for (const mode of ['deterministic', 'stress-pension']) {
        configureChart(api, retiredInputs(), mode, false);
        assert.ok(api.getElement('portfolioChartSummary').textContent.includes('analysisSummaryShortfall'));
        assert.equal(api.translations.findLast(t => t.key === 'analysisSummaryShortfall').params.year, new Date().getFullYear() + 1);
    }
});

function savedPlan(overrides = {}) {
    const inputs = createBaseInputs();
    const { householdMode, annualReturn, ...controls } = inputs;
    return {
        version: 1, id: 'plan-1', name: 'Plan A', startYear: 2026,
        savedAt: '2026-11-06T12:00:00.000Z', householdMode, currency: 'EUR',
        analysisMode: 'deterministic', showRealValues: true, chartView: 'portfolio',
        selected: true, costs: [],
        controls: { ...controls, portfolioReturns: annualReturn, simulationCount: 250, returnVolatility: 12, inflationVolatility: 1 },
        ...overrides
    };
}

function fillScenarioControls(api, plan) {
    api.setHouseholdMode(plan.householdMode, { refresh: false });
    for (const [key, value] of Object.entries(plan.controls)) api.getElement(key).value = String(value);
    api.getElement('analysisMode').value = plan.analysisMode;
    api.getElement('showRealValues').checked = plan.showRealValues;
    api.setExtraCosts(plan.costs);
}

test('named scenario survives storage round trip and remains isolated from live edits', () => {
    const storage = {};
    const api = loadSimulationApi(storage);
    const plan = savedPlan({ costs: [{ id: 'car-1', label: 'Car', type: 'one-time', amount: 200, startYear: 2027, endYear: 2027 }] });
    fillScenarioControls(api, plan);
    assert.equal(api.saveNamedScenario('  Earlier retirement  '), true);
    api.getElement('currentAssets').value = '99999';
    plan.costs[0].amount = 900;
    const restored = loadSimulationApi(storage).readSavedScenarios();
    assert.equal(restored.length, 1);
    assert.equal(restored[0].name, 'Earlier retirement');
    assert.equal(restored[0].controls.currentAssets, 1000);
    assert.equal(restored[0].costs[0].amount, 200);
});

test('load restores both people, extras, analysis settings and preferences together', () => {
    const storage = {};
    const api = loadSimulationApi(storage);
    const plan = savedPlan({ currency: 'USD', analysisMode: 'stress-pension', chartView: 'cashflow',
        costs: [{ id: 'cost-1', label: 'Studies', type: 'yearly', amount: 100, startYear: 2027, endYear: 2028 }] });
    plan.controls.currentAssets = 100000;
    assert.equal(api.restoreNamedScenario(plan), true);
    for (const [key, value] of Object.entries(plan.controls)) assert.equal(Number(api.getElement(key).value), value);
    assert.deepEqual(plain(api.getExtraCosts()), plan.costs);
    assert.equal(storage.displayCurrency, 'USD');
    assert.equal(storage.analysisMode, 'stress-pension');
    assert.equal(storage.activeChartView, 'cashflow');
    assert.equal(storage.showRealValues, 'true');
    assert.equal(api.getInputs().householdMode, 'couple');
});

test('comparison uses each snapshots extra costs and frozen calendar, without changing active inputs', () => {
    const api = loadSimulationApi();
    api.setExtraCosts([{ id: 'live-cost', label: 'Live', amount: 999, startYear: 2027, endYear: 2027, type: 'one-time' }]);
    const plan = savedPlan({ costs: [{ id: 'saved-cost', label: 'Saved', amount: 10, startYear: 2027, endYear: 2027, type: 'one-time' }] });
    const result = api.calculateSavedScenario(plan);
    assert.deepEqual(plain(result.base.years), [2026, 2027, 2028, 2029, 2030]);
    assert.deepEqual(plain(result.realValues), [1000, 1090, 1140, 1060, 980]);
    assert.equal(result.minimum, 980);
    assert.equal(result.minimumYear, 2030);
    assert.equal(api.getExtraCosts()[0].amount, 999);
});

test('comparison pension balances match actual first eligible cashflow and omit hidden partner', () => {
    const api = loadSimulationApi();
    const plan = savedPlan({ householdMode: 'solo' });
    Object.assign(plan.controls, { currentAge1: 60, retirementAge1: 60, endAge1: 65,
        pensionAge: 63, monthlyPension: 100, currentAssets: 10000, annualSpending: 1000, inflation: 0 });
    const result = api.calculateSavedScenario(plan);
    assert.deepEqual(plain(result.pension1), { year: 2029, value: 8200 });
    assert.equal(result.pension2, null);
    plan.controls.monthlyPension = 0;
    assert.equal(api.calculateSavedScenario(plan).pension1, null);
});

test('comparison Monte Carlo is reproducible and shorter horizons share the same yearly shocks', () => {
    const api = loadSimulationApi();
    const plan = savedPlan();
    const first = api.calculateSavedScenario(plan);
    const second = api.calculateSavedScenario(plan);
    assert.deepEqual(plain(first.mc), plain(second.mc));
    const longer = savedPlan();
    longer.controls.endAge1 += 2;
    longer.controls.endAge2 += 2;
    const extended = api.calculateSavedScenario(longer);
    assert.deepEqual(plain(first.mc.p50), plain(extended.mc.p50.slice(0, first.mc.p50.length)));
});

test('replace, rename, delete and undo preserve independent named plans', () => {
    const api = loadSimulationApi();
    const a = savedPlan();
    const b = savedPlan({ id: 'plan-2', name: 'Plan B' });
    api.setSavedScenarios([a, b]);
    fillScenarioControls(api, b);
    api.getElement('currentAssets').value = '20000';
    api.handleScenarioAction('update', a.id);
    assert.equal(api.getSavedScenarios()[0].controls.currentAssets, 20000);
    assert.equal(api.getSavedScenarios()[1].controls.currentAssets, 1000);
    assert.equal(api.undoSavedScenarioChange(), true);
    assert.equal(api.getSavedScenarios()[0].controls.currentAssets, 1000);
    api.handleScenarioAction('rename', a.id, 'New name');
    api.handleScenarioAction('delete', b.id);
    assert.equal(api.getSavedScenarios().length, 1);
    assert.equal(api.undoSavedScenarioChange(), true);
    assert.equal(api.getSavedScenarios().length, 2);
    assert.equal(api.getSavedScenarios()[0].name, 'New name');
});

test('storage failure preserves the saved snapshot and reports failure', () => {
    const api = loadSimulationApi();
    const plan = savedPlan();
    api.setSavedScenarios([plan]);
    api.setStorageFailure(true);
    api.handleScenarioAction('delete', plan.id);
    assert.equal(api.getSavedScenarios().length, 1);
    assert.equal(api.getElement('scenarioStatus').textContent, 'scenarioStorageError');
});

test('comparison selection is limited to four and saving is limited to twelve', () => {
    const api = loadSimulationApi();
    const plans = Array.from({ length: 12 }, (_, i) => savedPlan({ id: `plan-${i}`, selected: i < 4 }));
    api.setSavedScenarios(plans);
    api.handleScenarioAction('select', 'plan-4', true);
    assert.equal(api.getSavedScenarios().filter(p => p.selected).length, 4);
    fillScenarioControls(api, plans[0]);
    assert.equal(api.saveNamedScenario('Thirteenth'), false);
    assert.equal(api.getSavedScenarios().length, 12);
});

test('comparison rejects mixed currencies or starting years and escapes scenario names', () => {
    const api = loadSimulationApi();
    const plan = savedPlan({ name: '<img src=x onerror=alert(1)>' });
    api.setSavedScenarios([plan]);
    api.renderSavedScenarios();
    assert.ok(!api.getElement('savedScenarioList').innerHTML.includes('<img'));
    api.renderScenarioComparison();
    assert.ok(!api.getElement('scenarioComparison').innerHTML.includes('<img'));
    assert.equal(api.charts.at(-1).data.datasets[0].label, plan.name);
    api.setSavedScenarios([plan, savedPlan({ id: 'plan-2', currency: 'USD' })]);
    api.renderScenarioComparison();
    assert.equal(api.getElement('scenarioComparison').textContent, 'scenarioMismatch');
    api.setSavedScenarios([plan, savedPlan({ id: 'plan-2', startYear: 2027 })]);
    api.renderScenarioComparison();
    assert.equal(api.getElement('scenarioComparison').textContent, 'scenarioMismatch');
});

test('malformed stored scenarios are rejected instead of being silently rewritten', () => {
    const invalid = savedPlan();
    invalid.controls.inflation = 'invalid';
    assert.equal(loadSimulationApi().validateSavedScenario(invalid), false);
    const storage = { fireSavedScenariosV1: JSON.stringify([invalid]) };
    assert.throws(() => loadSimulationApi(storage).readSavedScenarios());
    assert.equal(storage.fireSavedScenariosV1, JSON.stringify([invalid]));
    assert.throws(() => loadSimulationApi({ fireSavedScenariosV1: '{' }).readSavedScenarios());
});

test('undo cannot discard a new plan saved after an earlier deletion', () => {
    const api = loadSimulationApi();
    api.setSavedScenarios([savedPlan()]);
    api.handleScenarioAction('delete', 'plan-1');
    fillScenarioControls(api, savedPlan());
    assert.equal(api.saveNamedScenario('New plan'), true);
    assert.equal(api.undoSavedScenarioChange(), false);
    assert.equal(api.getSavedScenarios().length, 1);
    assert.equal(api.getSavedScenarios()[0].name, 'New plan');
});

test('a saved plan can still be loaded when browser persistence is blocked', () => {
    const api = loadSimulationApi();
    const plan = savedPlan();
    plan.controls.currentAssets = 100000;
    api.setStorageFailure(true);
    assert.equal(api.restoreNamedScenario(plan), true);
    assert.equal(api.getInputs().currentAssets, 100000);
    assert.equal(api.getElement('scenarioStatus').textContent, 'scenarioLoadedNotSaved');
});

test('live comparison freezes the reference and follows changes without saving', () => {
    const api = loadSimulationApi();
    fillScenarioControls(api, savedPlan());
    api.pinScenario();
    api.getElement('retirementAge1').value = '31';
    api.updateChart();
    const [base, live] = api.comparisonPlans();
    assert.equal(base.controls.retirementAge1, 32);
    assert.equal(live.controls.retirementAge1, 31);
    assert.equal(api.getSavedScenarios().length, 0);
    assert.ok(api.getElement('scenarioComparison').innerHTML.includes('31 / 31'));
    assert.notDeepEqual(api.comparisonResult(base).realValues, api.comparisonResult(live).realValues);
});

test('one step undo after loading recovers unsaved planner inputs and extra costs', () => {
    const api = loadSimulationApi();
    const live = savedPlan({ costs: [{ id: 'car', label: 'Car', amount: 50, type: 'one-time', startYear: 2030, endYear: 2030 }] });
    live.controls.currentAssets = 20000;
    fillScenarioControls(api, live);
    const saved = savedPlan();
    saved.controls.currentAssets = 100000;
    api.setSavedScenarios([saved]);
    api.handleScenarioAction('load', 'plan-1');
    assert.equal(api.getInputs().currentAssets, 100000);
    assert.equal(api.undoSavedScenarioChange(), true);
    assert.equal(api.getInputs().currentAssets, 20000);
    assert.deepEqual(plain(api.getExtraCosts()), live.costs);
    assert.equal(api.undoSavedScenarioChange(), false);
});

test('mobile view limits the visible pair without losing desktop selections', () => {
    const api = loadSimulationApi();
    api.setSavedScenarios([1, 2, 3, 4].map(i => savedPlan({ id: 'plan-' + i })));
    api.setWidth(390);
    assert.equal(api.comparisonPlans().length, 2);
    assert.equal(api.getElement('scenarioPair').hidden, false);
    api.setWidth(1280);
    assert.equal(api.comparisonPlans().length, 4);
    assert.equal(api.getElement('scenarioPair').hidden, true);
});

test('retirement minimum excludes accumulation and begins after the last working year', () => {
    const api = loadSimulationApi();
    const plan = savedPlan();
    plan.controls.annualSpending = 0;
    const result = api.calculateSavedScenario(plan, false);
    assert.equal(result.minimumYear, 2029);
    assert.equal(result.minimum, 1150);
    assert.equal(result.mc, null);
});

test('renaming reuses the result while a financial change invalidates it', () => {
    const api = loadSimulationApi();
    const plan = savedPlan();
    const original = api.comparisonResult(plan);
    assert.equal(api.comparisonResult({ ...plan, name: 'Changed', selected: false }), original);
    plan.controls.annualSpending += 500;
    assert.notEqual(api.comparisonResult(plan), original);
});

function searchForTest(plan) {
    const sandbox = { self: {}, importScripts() {} };
    for (const file of ['projection.js', 'fire-worker.js']) {
        vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), sandbox);
    }
    return sandbox.createFireSearch(plan);
}

test('heatmap cells match full Monte Carlo with common shocks, different ages and extra costs', () => {
    const api = loadSimulationApi();
    const inputs = { ...createBaseInputs(), startYear: 2026, endAge1: 40, endAge2: 43,
        currentAge2: 31, retirementAge2: 34, annualSpending: 200, inflation: 2, annualReturn: 5,
        pensionAge: 37, monthlyPension: 8, annualContribution2: -45 };
    const costs = [{ amount: 40, startYear: 2026, endYear: 2029 }];
    const search = searchForTest({ inputs, costs, count: 40, volatility: 14, inflationVolatility: 2 });
    const rows = [31, 32, 38], columns = [32, 34, 39];
    const { grid, first, second } = search({ rows, columns });
    rows.forEach((a, i) => columns.forEach((b, j) => {
        const mc = api.runMonteCarloAnalysis({ ...inputs, retirementAge1: a, retirementAge2: b },
            40, 14, 2, true, { random: api.seededScenarioRandom(), pathLength: 110, costs });
        assert.equal(grid[i][j] / 40, mc.successRate);
        if (b === inputs.retirementAge2) assert.equal(first[a], grid[i][j]);
        if (a === inputs.retirementAge1) assert.equal(second[b], grid[i][j]);
    }));
});

test('solo search respects bounds and rejects an initial deficit even if later income covers it', () => {
    const inputs = { ...createBaseInputs(), startYear: 2026, householdMode: 'solo', currentAge1: 102,
        endAge1: 110, currentAssets: 100, annualContribution: 10000, monthlyPension: 1000 };
    const options = { inputs, count: 4, volatility: 0, inflationVolatility: 0 };
    const page = { rows: [103], columns: [0] };
    const result = searchForTest({ ...options, costs: [{ amount: 101, startYear: 2026, endYear: 2026 }] })(page);
    assert.deepEqual(plain(result.first), { 103: 0, 104: 0, 105: 0 });
    assert.equal(result.second, null);
    assert.equal(searchForTest({ ...options, costs: [] })(page).first[103], 4);
});

test('search keeps earlier successes when delaying retirement loses pension income', () => {
    const inputs = { ...createBaseInputs(), startYear: 2026, householdMode: 'solo', currentAge1: 60,
        endAge1: 64, currentAssets: 0, annualContribution: 0, pensionAge: 62, monthlyPension: 200, annualSpending: 0 };
    const costs = [{ amount: 100, startYear: 2028, endYear: 2028 }];
    const search = searchForTest({ inputs, costs, count: 3, volatility: 0, inflationVolatility: 0 });
    assert.deepEqual(plain(search({ rows: [61], columns: [0] }).first), { 61: 3, 62: 0, 63: 0 });
});

function gradualWork() {
    return { enabled: true, people: [
        { salary: 3000, phases: [{ age: 31, percent: 80, net: null }, { age: 32, percent: 50, net: 1900 }] },
        { salary: 2000, phases: [] }
    ] };
}

test('phased salaries replace contributions, deduct spending once and stop independently', () => {
    const api = loadSimulationApi();
    const inputs = { ...createBaseInputs(), work: gradualWork(), annualSpending: 30000,
        pensionAge2: 32, monthlyPension2: 500 };
    const result = api.calculateScenarioPortfolioGrowth(inputs);
    assert.deepEqual(plain(result.cashflowContributions), [0, 52800, 22800, 0, 0]);
    assert.deepEqual(plain(result.cashflowNet), [0, 22800, -1200, -24000, -24000]);
    assert.equal(result.hasShortfall, true);
});

test('solo phases support unpaid leave, return to work and inflation without early pension', () => {
    const api = loadSimulationApi();
    const work = gradualWork();
    work.people[0].phases = [{ age: 31, percent: 0, net: null }, { age: 32, percent: 100, net: null }];
    const inputs = { ...createBaseInputs(), work, householdMode: 'solo', inflation: 2,
        pensionAge: 30, monthlyPension: 500, annualSpending: 1000 };
    const result = api.calculateScenarioPortfolioGrowth(inputs);
    assertAlmostEqual(result.cashflowNet[1], -1020);
    assertAlmostEqual(result.cashflowNet[2], 35000 * 1.02 ** 2);
    assertAlmostEqual(result.cashflowNet[3], 5000 * 1.02 ** 3);
});

test('work phases survive saved plans and legacy plans restore the savings model', () => {
    const api = loadSimulationApi();
    const plan = savedPlan({ work: gradualWork() });
    assert.equal(api.restoreNamedScenario(plan), true);
    assert.deepEqual(plain(api.captureScenario('Copy').work), plan.work);
    const before = api.comparisonResult(plan);
    plan.work.people[0].salary += 100;
    assert.notEqual(api.comparisonResult(plan), before);
    plan.work.people[0].phases[1].age = 31;
    assert.equal(api.validateSavedScenario(plan), false);
    api.restoreNamedScenario(savedPlan());
    assert.equal(api.getInputs().work.enabled, false);
});

test('heatmap re-evaluates work phases when changing the last working age', () => {
    const inputs = { ...createBaseInputs(), startYear: 2026, work: gradualWork(), annualSpending: 20000 };
    const search = searchForTest({ inputs, costs: [], count: 4, volatility: 0, inflationVolatility: 0 });
    const result = search({ rows: [31, 32, 33], columns: [31, 32] });
    assert.deepEqual(plain(result.grid), [[0, 0], [0, 4], [4, 4]]);
});

function insurancePolicy(overrides = {}) {
    return { enabled: true, amount: 10, frequency: 12, indexed: true,
        start: 'stop', end: 'pension', from: 55, to: 64, ...overrides };
}

test('premiums start after each last working year and end before pension age even without pension income', () => {
    const api = loadSimulationApi();
    const inputs = { ...createBaseInputs(), pensionAge: 34, pensionAge2: 33,
        insurance: [insurancePolicy(), insurancePolicy({ amount: 21.25, frequency: 4 })] };
    const result = api.calculateScenarioPortfolioGrowth(inputs);
    assert.deepEqual(plain(result.cashflowInsurance), [0, 0, 85, 120, 0]);
    assert.deepEqual(plain(result.cashflowNet), [0, 100, -35, -200, -80]);
    assert.deepEqual(plain(result.cashflowExtras), [0, 0, 0, 0, 0]);
    const solo = api.calculateScenarioPortfolioGrowth({ ...inputs, householdMode: 'solo' });
    assert.deepEqual(plain(solo.cashflowInsurance), [0, 0, 0, 120, 0]);
});

test('custom inclusive ages, inflation shocks, and a fixed premium through the individual horizon', () => {
    const api = loadSimulationApi();
    const inputs = { ...createBaseInputs(), endAge2: 33, work: gradualWork(),
        insurance: [insurancePolicy({ start: 'age', from: 31, end: 'age', to: 32, frequency: 1 }),
            insurancePolicy({ indexed: false, end: 'end' })] };
    const result = api.calculateScenarioPortfolioGrowth(inputs, { annualInflationRates: [0.1, 0.1] });
    assertArrayAlmostEqual(result.cashflowInsurance, [0, 11, 132.1, 120, 0]);
    inputs.insurance[0].to = 30;
    inputs.insurance[1].enabled = false;
    assert.deepEqual(plain(api.calculateScenarioPortfolioGrowth(inputs).cashflowInsurance), [0,0,0,0,0]);
});

test('premium follows the tested stop age in heatmap, including an otherwise fully funded plan', () => {
    const inputs = { ...createBaseInputs(), householdMode: 'solo', currentAssets: 120, annualSpending: 0,
        annualContribution: 0, startYear: 2026, insurance: [insurancePolicy(), insurancePolicy()] };
    const search = searchForTest({ inputs, costs: [], count: 4, volatility: 0, inflationVolatility: 0 });
    assert.deepEqual(plain(search({ rows: [31, 32, 33], columns: [0] }).grid), [[0], [0], [4]]);
    const api = loadSimulationApi();
    assert.equal(api.runMonteCarloAnalysis(inputs, 4, 0, 0).successRate, 0);
});

test('policies survive saved snapshots, invalidate comparison cache and reset for legacy plans', () => {
    const api = loadSimulationApi();
    const plan = savedPlan({ insurance: [insurancePolicy(), insurancePolicy()] });
    assert.ok(api.restoreNamedScenario(plan));
    assert.deepEqual(plain(api.captureScenario('Copy').insurance), plan.insurance);
    const before = api.comparisonResult(plan);
    plan.insurance[0].amount = 999;
    assert.notEqual(api.comparisonResult(plan), before);
    plan.insurance[0].amount = -1;
    assert.equal(api.validateSavedScenario(plan), false);
    assert.ok(api.restoreNamedScenario(savedPlan()));
    assert.equal(api.getInputs().insurance.some(policy => policy.enabled), false);
});

test('historical returns include dividends, weighted bonds and December CPI, with no cycling', () => {
    const api = loadSimulationApi();
    const inputs = { ...createBaseInputs(), annualReturn: 5, inflation: 2, endAge1: 40 };
    const settings = { year: 2008, stocks: 60, retired: false };
    const path = api.historyPath(inputs, settings);
    assertAlmostEqual(path.scenario.annualReturnRates[0], (-36.55 * .6 + 20.10 * .4) / 100);
    assertAlmostEqual(path.scenario.annualInflationRates[0], .0009141);
    const recent = api.historyPath(inputs, { ...settings, year: 2022, stocks: 100 });
    assert.equal(recent.used, 4);
    assert.equal(recent.scenario.annualReturnRates.length, 4);
    const data = api.calculateScenarioPortfolioGrowth(inputs, recent.scenario);
    assertAlmostEqual(data.inflationFactors[5] / data.inflationFactors[4], 1.02);
    assertAlmostEqual(data.values[5], data.values[4] * 1.05 + data.cashflowNet[5]);
});

test('historical retirement starts after last worker and keeps calendar-linked costs', () => {
    const api = loadSimulationApi();
    const inputs = { ...createBaseInputs(), startYear: 2030, annualReturn: 3, inflation: 0 };
    const settings = { year: 1929, stocks: 100, retired: true };
    const path = api.historyPath(inputs, settings);
    assert.equal(path.skip, 2);
    assertArrayAlmostEqual(path.scenario.annualReturnRates, [.03,.03,-.083,-.2512]);
    const data = api.calculateScenarioPortfolioGrowth(inputs, path.scenario, [{ amount: 10, startYear: 2033, endYear: 2033 }]);
    assertAlmostEqual(data.cashflowExtras[3], 10 * data.inflationFactors[3]);
    const solo = api.historyPath({ ...inputs, householdMode: 'solo', retirementAge1: 31 }, settings);
    assert.equal(solo.skip, 1);
});

test('only full overlapping windows count and any shortfall fails even after recovery', () => {
    const api = loadSimulationApi();
    const inputs = { ...createBaseInputs(), startYear: 2030 };
    const settings = { year: 2025, stocks: 0, retired: false };
    const windows = api.historicalWindows(inputs, settings, [{ amount: 1001, startYear: 2030, endYear: 2030 }]);
    assert.equal(windows.length, 95);
    assert.equal(windows[0].year, 1928);
    assert.equal(windows.at(-1).year, 2022);
    assert.ok(windows.every(w => !w.success && Number.isFinite(w.realEnd)));
    assert.equal(api.historicalWindows(inputs, { ...settings, retired: true }, []).length, 97);
});

test('saved plans restore historical settings and reject invalid allocations', () => {
    const api = loadSimulationApi();
    const historical = { year: 1973, stocks: 70, retired: true };
    const plan = savedPlan({ analysisMode: 'historical', historical });
    assert.ok(api.restoreNamedScenario(plan));
    assert.deepEqual(plain(api.captureScenario('Replay').historical), historical);
    historical.stocks = 105;
    assert.equal(api.validateSavedScenario(plan), false);
});

function dynamicInputs() {
    return { ...createBaseInputs(), currentAssets: 10000, startYear: 2030, annualSpending: 1200,
        householdMode: 'solo', retirementAge1: 30, endAge1: 35,
        dynamic: { enabled: true, trigger: 15, cut: 20, floor: 90 } };
}

test('spending reacts next year, respects the real floor, never compounds and recovers', () => {
    const api = loadSimulationApi();
    const input = dynamicInputs();
    const path = { annualReturnRates: [-.15, -.2, 0, .3, -.5] };
    const result = api.calculateScenarioPortfolioGrowth(input, path);
    assert.deepEqual(plain(result.cashflowSpending), [0,1200,1080,1080,1080,1200]);
    assert.deepEqual(plain(result.reducedYears), [2032,2033,2034]);
    assert.equal(result.realCuts, 360);
    input.dynamic.floor = 150;
    assert.equal(api.calculateScenarioPortfolioGrowth(input, path).realCuts, 0);
});

test('high water mark ignores withdrawals, uses real returns and never cuts insurance or extras', () => {
    const api = loadSimulationApi();
    const input = dynamicInputs();
    assert.equal(api.calculateScenarioPortfolioGrowth(input).realCuts, 0);
    input.insurance = [insurancePolicy(), insurancePolicy()];
    const result = api.calculateScenarioPortfolioGrowth(input, { annualInflationRates: [.25] },
        [{ amount: 100, startYear: 2032, endYear: 2032 }]);
    assert.equal(result.cashflowSpending[2], 1350);
    assert.equal(result.cashflowInsurance[2], 150);
    assert.equal(result.cashflowExtras[2], 125);
    assert.equal(result.cashflowNet[2], -1625);
});

test('cuts begin only after both stop even with salary phases', () => {
    const api = loadSimulationApi();
    const input = { ...dynamicInputs(), householdMode: 'couple', retirementAge2: 33, work: gradualWork() };
    const result = api.calculateScenarioPortfolioGrowth(input, { annualReturnRates: [-.3] });
    assert.deepEqual(plain(result.reducedYears), [2034,2035]);
    assert.equal(result.cashflowSpending[3], 1200);
});

test('fixed and dynamic use identical draws and averages include uncut paths', () => {
    const api = loadSimulationApi();
    const input = { ...dynamicInputs(), endAge1: 32, currentAssets: 2900 };
    let calls = 0;
    api.setScenarioFactory(() => ({ annualReturnRates: [calls++ ? 0 : -.2] }));
    const result = api.runMonteCarloAnalysis(input, 2, 0, 0);
    assert.equal(calls, 2);
    assert.equal(result.fixedRate, .5);
    assert.equal(result.successRate, 1);
    assert.equal(result.meanCutYears, .5);
    assert.equal(result.meanCuts, 60);
});

test('saved rules are isolated and old plans use fixed spending', () => {
    const api = loadSimulationApi();
    const plan = savedPlan({ dynamic: dynamicInputs().dynamic });
    assert.ok(api.restoreNamedScenario(plan));
    assert.deepEqual(plain(api.captureScenario('copy').dynamic), plan.dynamic);
    const cached = api.comparisonResult(plan);
    plan.dynamic.floor = 0;
    assert.notEqual(api.comparisonResult(plan), cached);
    plan.dynamic.cut = 101;
    assert.equal(api.validateSavedScenario(plan), false);
    api.restoreNamedScenario(savedPlan());
    assert.equal(api.getInputs().dynamic.enabled, false);
});
