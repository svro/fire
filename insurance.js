const INSURANCE_KEY = 'fireInsuranceV1';

function emptyInsurance() {
    return [1, 2].map(() => ({
        enabled: false, amount: 0, frequency: 12, indexed: true,
        start: 'stop', end: 'pension', from: 55, to: 64
    }));
}

function validInsurance(data) {
    const age = n => Number.isInteger(n) && n >= 18 && n <= 110;
    return Array.isArray(data) && data.length === 2 && data.every(p => p
        && typeof p.enabled === 'boolean' && typeof p.indexed === 'boolean'
        && Number.isFinite(p.amount) && p.amount >= 0 && p.amount <= 10000000
        && [1, 4, 12].includes(p.frequency)
        && ['stop', 'age'].includes(p.start) && ['pension', 'age', 'end'].includes(p.end)
        && age(p.from) && age(p.to));
}

function readInsurance() {
    try {
        const saved = JSON.parse(localStorage.getItem(INSURANCE_KEY));
        if (validInsurance(saved)) return saved;
    } catch { /* Leave existing plans usable if local storage is unavailable. */ }
    return emptyInsurance();
}

function realInsuranceTotal(data) {
    return data.cashflowInsurance.reduce((sum, cost, i) => sum + cost / data.inflationFactors[i], 0);
}

let insurancePlan = readInsurance();
let insuranceViewKey;
const insEl = name => document.getElementById('insurance' + name);
const insText = key => i18next.t('insurance' + key);

function insuranceCard(policy, index) {
    const options = (field, choices) => choices.map(([value, key]) =>
        `<option value="${value}" ${policy[field] === value ? 'selected' : ''}>${insText(key)}</option>`).join('');
    return `<div class="insurance-person" data-index="${index}">
        <label class="insurance-toggle"><input type="checkbox" name="enabled" ${policy.enabled ? 'checked' : ''}>
            ${i18next.t('person' + (index + 1))} · ${insText('Enable')}</label>
        <div class="insurance-fields">
            <label>${insText('Amount')} · ${getCurrency()}
                <input type="number" inputmode="decimal" min="0" max="10000000" step="0.01" required name="amount" value="${policy.amount}">
            </label>
            <label>${insText('Frequency')}<select name="frequency">${options('frequency', [[12,'Month'],[4,'Quarter'],[1,'Year']])}</select></label>
            <label>${insText('Start')}<select name="start">${options('start', [['stop','Stop'],['age','Custom']])}</select></label>
            <label>${insText('From')}<input type="number" inputmode="numeric" name="from" min="18" max="110" required value="${policy.from}"></label>
            <label>${insText('End')}<select name="end">${options('end', [['pension','Pension'],['age','Custom'],['end','Horizon']])}</select></label>
            <label>${insText('To')}<input type="number" inputmode="numeric" name="to" min="18" max="110" required value="${policy.to}"></label>
            <label class="insurance-toggle"><input type="checkbox" name="indexed" ${policy.indexed ? 'checked' : ''}> ${insText('Index')}</label>
            <strong class="insurance-period"></strong>
        </div>
    </div>`;
}

function renderInsurance(inputs, base) {
    const list = insEl('People');
    if (!list?.children) return;
    const visible = inputs.householdMode === 'solo' ? 1 : 2;
    const key = [visible, getCurrency(), i18next.resolvedLanguage, i18next.isInitialized].join('/');
    const policies = insurancePlan.slice(0, visible);
    if (key !== insuranceViewKey) {
        insuranceViewKey = key;
        list.innerHTML = policies.map(insuranceCard).join('');
        insEl('Error').textContent = '';
    }
    const active = policies.some(p => p.enabled);
    insEl('Badge').textContent = active ? i18next.t('workActive') : '';
    insEl('Total').hidden = !active;
    insEl('Total').textContent = insText('Total') + ' · ' + formatCurrencyAmount(realInsuranceTotal(base));
    policies.forEach((policy, i) => {
        const card = list.children[i];
        card.querySelector('.insurance-fields').hidden = !policy.enabled;
        card.querySelector('[name=from]').parentElement.hidden = policy.start !== 'age';
        card.querySelector('[name=to]').parentElement.hidden = policy.end !== 'age';
        const period = insurancePeriod(inputs, i + 1);
        const info = card.querySelector('.insurance-period');
        info.textContent = period ? period.first + '–' + period.end + ' · '
            + (period.end - period.first + 1) + ' × ' + formatCurrencyAmount(period.annual)
            + ' ' + insText('Base') : insText('Outside');
    });
}

document.addEventListener('DOMContentLoaded', () => {
    insEl('Link').onclick = () => { insEl('Details').open = true; };
    if (location.hash === '#insurancePanel') insEl('Details').open = true;
    insEl('People').addEventListener('input', event => {
        const field = event.target;
        const index = Number(field.closest('[data-index]').dataset.index);
        if (!field.validity.valid) {
            insEl('Error').textContent = insText('Invalid');
            return;
        }
        const value = field.type === 'checkbox' ? field.checked :
            field.type === 'number' || field.name === 'frequency' ? Number(field.value) : field.value;
        const next = insurancePlan.slice();
        next[index] = { ...next[index], [field.name]: value };
        if (!validInsurance(next)) return;
        try {
            localStorage.setItem(INSURANCE_KEY, JSON.stringify(next));
            insEl('Error').textContent = '';
        } catch {
            insuranceViewKey = null;
            updateChart();
            insEl('Error').textContent = i18next.t('scenarioStorageError');
            return;
        }
        insurancePlan = next;
        updateChart(true);
    });
    insEl('People').addEventListener('focusout', event => {
        const field = event.target;
        if (field.type === 'number' && !field.validity.valid) {
            field.value = insurancePlan[field.closest('[data-index]').dataset.index][field.name];
            insEl('Error').textContent = '';
        }
    });
});
