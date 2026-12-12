const DYNAMIC_KEY = 'fireDynamicV1';
function defaultDynamic() {
    return { enabled: false, trigger: 15, cut: 10, floor: 0 };
}

function validDynamic(rule) {
    const percent = n => Number.isInteger(n) && n >= 1 && n <= 100;
    return rule && typeof rule.enabled === 'boolean' && percent(rule.trigger) && percent(rule.cut)
        && Number.isInteger(rule.floor) && rule.floor >= 0 && rule.floor <= 1000000;
}

function readDynamic() {
    try {
        const rule = JSON.parse(localStorage.getItem(DYNAMIC_KEY));
        if (validDynamic(rule)) return rule;
    } catch { /* Continue with fixed spending if storage is unavailable. */ }
    return defaultDynamic();
}

let dynamicPlan = readDynamic();
const dynEl = suffix => document.getElementById('dyn' + suffix);
const dynText = (key, params) => i18next.t('dyn' + key, params);

function renderDynamic(inputs, projection, mc, scenario, real) {
    const rule = inputs.dynamic;
    dynEl('Enabled').checked = rule.enabled;
    dynEl('Body').hidden = !rule.enabled;
    dynEl('Badge').textContent = rule.enabled ? i18next.t('workActive') : '';
    dynEl('Link').textContent = dynText('Title') + (rule.enabled ? ' · ' + i18next.t('workActive') : '');
    if (!rule.enabled) return;
    for (const key of ['trigger', 'cut', 'floor']) {
        const field = dynEl(key[0].toUpperCase() + key.slice(1));
        if (field !== document.activeElement) field.value = rule[key];
    }
    dynEl('Currency').textContent = dynText('Floor') + ' · ' + getCurrency();
    const reduced = flexibleBudget(inputs.annualSpending, rule);
    const money = formatCurrencyAmount;
    const number = n => n.toLocaleString(getNumberLocale(), { maximumFractionDigits: 1 });
    const pct = n => n.toLocaleString(getNumberLocale(), { style: 'percent', maximumFractionDigits: 1 });
    dynEl('Budget').textContent = dynText('Budget', {
        normal: money(inputs.annualSpending / 12), low: money(reduced / 12)
    }) + (reduced === inputs.annualSpending ? ' ' + dynText('NoRoom') : '');

    const container = dynEl('Results');
    container.textContent = '';
    function metric(label, value) {
        const card = document.createElement('div');
        const title = document.createElement('span');
        const amount = document.createElement('strong');
        title.textContent = label;
        amount.textContent = value;
        card.append(title, amount);
        container.append(card);
    }
    if (mc) {
        metric(dynText('FixedRate'), pct(mc.fixedRate));
        metric(dynText('FlexRate'), pct(mc.successRate));
        metric(dynText('Years'), number(mc.meanCutYears));
        metric(dynText('Mean'), money(mc.meanCuts));
        dynEl('Dates').textContent = dynText('Paths', { count: mc.simulationCount });
    } else {
        const fixed = calculateScenarioPortfolioGrowth({ ...inputs, dynamic: null }, scenario);
        const ending = data => money(data.values.at(-1) / (real ? data.inflationFactors.at(-1) : 1));
        const outcome = data => data.hasShortfall ? dynText('Gap', { year: data.firstShortfallYear }) : i18next.t('scenarioNoShortfall');
        metric(dynText('FixedEnd'), ending(fixed) + ' · ' + outcome(fixed));
        metric(dynText('FlexEnd'), ending(projection) + ' · ' + outcome(projection));
        metric(dynText('Count'), number(projection.reducedYears.length));
        metric(dynText('Total'), money(projection.realCuts));
        dynEl('Dates').textContent = projection.reducedYears.length
            ? projection.reducedYears.join(' · ') : dynText('NoCuts');
    }
    dynEl('MC').hidden = Boolean(mc);
}

document.addEventListener('DOMContentLoaded', () => {
    dynEl('Link').onclick = () => { dynEl('Panel').open = true; };
    if (location.hash === '#dynamicPanel') dynEl('Panel').open = true;
    dynEl('MC').onclick = () => {
        analysisModeSelect.value = 'monte-carlo';
        analysisModeSelect.dispatchEvent(new Event('change'));
    };
    for (const key of ['enabled', 'trigger', 'cut', 'floor']) {
        const field = dynEl(key[0].toUpperCase() + key.slice(1));
        field.addEventListener('input', () => {
            const next = { ...dynamicPlan, [key]: key === 'enabled' ? field.checked : field.valueAsNumber };
            if (!validDynamic(next)) {
                dynEl('Error').textContent = dynText('Invalid');
                return;
            }
            try {
                localStorage.setItem(DYNAMIC_KEY, JSON.stringify(next));
                dynEl('Error').textContent = '';
            } catch {
                if (key === 'enabled') field.checked = dynamicPlan.enabled;
                else field.value = dynamicPlan[key];
                dynEl('Error').textContent = i18next.t('scenarioStorageError');
                return;
            }
            dynamicPlan = next;
            updateChart(true);
        });
        field.addEventListener('blur', () => {
            if (!field.validity.valid) {
                field.value = dynamicPlan[key];
                dynEl('Error').textContent = '';
            }
        });
    }
});
