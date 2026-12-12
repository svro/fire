const WORK_KEY = 'fireWorkPlanV1';
function emptyWorkPlan() {
    return { enabled: false, people: [1, 2].map(() => ({ salary: 0, phases: [] })) };
}

function validWorkPlan(plan) {
    const money = n => Number.isInteger(n) && n >= 0 && n <= 1000000;
    return plan && typeof plan.enabled === 'boolean' && Array.isArray(plan.people)
        && plan.people.length === 2 && plan.people.every(person => person && money(person.salary)
            && Array.isArray(person.phases) && person.phases.length <= 88
            && person.phases.every((phase, i, phases) => phase && Number.isInteger(phase.age)
                && phase.age >= 18 && phase.age <= 105 && (!i || phase.age > phases[i - 1].age)
                && Number.isInteger(phase.percent) && phase.percent >= 0 && phase.percent <= 100
                && (phase.net === null || money(phase.net))));
}

function readWorkPlan() {
    try {
        const plan = JSON.parse(localStorage.getItem(WORK_KEY));
        if (validWorkPlan(plan)) return plan;
    } catch { /* A missing or unreadable plan leaves the standard savings model active. */ }
    return emptyWorkPlan();
}

let workPlan = readWorkPlan();
let workDraft = null;
let workViewKey;
const workEl = id => document.getElementById('work' + id);
const workText = key => i18next.t('work' + key);

function describeWorkPlan(plan) {
    if (!plan.work?.enabled) return workText('Standard');
    return plan.work.people.slice(0, plan.householdMode === 'solo' ? 1 : 2).map((person, i) => {
        const amounts = [scenarioMoney(person.salary, plan.currency), ...person.phases.map(phase =>
            phase.age + ' → ' + phase.percent + '% · ' + scenarioMoney(workIncome(person, phase.age), plan.currency))];
        return i18next.t('person' + (i + 1)) + ' · ' + amounts.join(' / ');
    }).join(' | ');
}

function renderWorkPlan() {
    if (!workEl('Form')?.elements) return;
    const mode = getHouseholdMode();
    const active = workPlan.enabled;
    const key = JSON.stringify([mode, getCurrency(), i18next.resolvedLanguage, workPlan,
        currentAge1Slider.value, currentAge2Slider.value, retirementAge1Slider.value, retirementAge2Slider.value]);
    if (active) annualSpendingLabel.textContent = workText('Spending');
    if (!workDraft || key !== workViewKey) {
        workViewKey = key;
        annualContributionSlider.parentElement.hidden = active;
        annualContribution2Row.hidden = active || mode === 'solo';
        document.querySelector('[data-i18n="contributionHelp"]').hidden = active;
        if (!active) annualSpendingLabel.textContent =
            i18next.t(mode === 'solo' ? 'annualSpendingSolo' : 'annualContribution0Work');
        workEl('Badge').textContent = active ? workText('Active') : '';
        workEl('Link').textContent = workText('Title') + (active ? ' · ' + workText('Active') : '');
        workEl('Off').hidden = !active;
        workEl('Message').textContent = workDraft && JSON.stringify(workDraft) !== JSON.stringify(workPlan) ? workText('Pending') : '';
        drawWorkFields();
    }
    previewWork();
}

function drawWorkFields() {
    const inputs = getSimulationInputs();
    workDraft ??= JSON.parse(JSON.stringify(workPlan));
    const visible = inputs.householdMode === 'solo' ? 1 : 2;
    const field = (name, label, value, min, max, placeholder = '') =>
        `<label>${label}<input type="number" inputmode="numeric" name="${name}" min="${min}" max="${max}"
            step="1" value="${value ?? ''}" placeholder="${placeholder}" ${name === 'net' ? '' : 'required'}></label>`;
    workEl('People').innerHTML = workDraft.people.slice(0, visible).map((person, i) => {
        const stop = inputs['retirementAge' + (i + 1)];
        const age = inputs['currentAge' + (i + 1)];
        const currency = getCurrency();
        return `<div class="work-person" data-person="${i}">
            <h3>${i18next.t('person' + (i + 1))}<small>${age} → ${stop}</small></h3>
            ${field('salary', workText('Salary') + ' · ' + currency, person.salary, 0, 1000000)}
            ${person.phases.map((phase,j) => `<div class="work-phase" data-phase="${j}">
                ${field('age', workText('From'), phase.age, 18, 105)}
                ${field('percent', workText('Percent'), phase.percent, 0, 100)}
                ${field('net', workText('Net') + ' · ' + currency, phase.net, 0, 1000000, Math.round(person.salary * phase.percent / 100))}
                <button type="button" data-action="remove" aria-label="${workText('Remove')} ${j+1}">×</button>
                <small class="work-warning" hidden>${workText('Later')}</small>
            </div>`).join('')}
            <button type="button" data-action="add">+ ${workText('Add')}</button>
        </div>`;
    }).join('');
}

function previewWork() {
    const inputs = getSimulationInputs();
    const preview = workEl('Preview');
    const people = workDraft.people.slice(0, inputs.householdMode === 'solo' ? 1 : 2);
    const offsets = new Set([1]);

    people.forEach((person, i) => {
        const current = inputs['currentAge' + (i + 1)];
        const stop = inputs['retirementAge' + (i + 1)];
        offsets.add(stop - current + 1);
        const card = workEl('People').children[i];
        person.phases.forEach((phase, j) => {
            const row = card.querySelector('[data-phase="' + j + '"]');
            const duplicate = j > 0 && phase.age <= person.phases[j-1].age;
            row.querySelector('[name=age]').setCustomValidity(duplicate ? workText('Order') : '');
            row.querySelector('[name=net]').placeholder = Math.round(person.salary * phase.percent / 100);
            row.querySelector('small').hidden = phase.age <= stop;
            if (phase.age > current && phase.age <= stop) offsets.add(phase.age - current);
        });
    });
    if (!validWorkPlan({ enabled: true, people: [people[0], people[1] ?? workPlan.people[1]] })) {
        preview.textContent = workText('Order');
        return;
    }
    const rows = [...offsets].sort((a,b) => a-b).map(offset => {
        const income = people.reduce((sum, person, i) => {
            const age = inputs['currentAge' + (i + 1)] + offset;
            return sum + (age <= inputs['retirementAge' + (i + 1)] ? workIncome(person, age) : 0);
        }, 0);
        const balance = income * 12 - inputs.annualSpending;
        return `<div><span>${new Date().getFullYear() + offset}</span><strong class="${balance < 0 ? 'scenario-negative' : 'scenario-positive'}">${formatCurrencyAmount(balance)}</strong></div>`;
    });
    preview.innerHTML = '<strong>' + workText('Preview') + '</strong>' + rows.join('');
}

document.addEventListener('DOMContentLoaded', () => {
    const form = workEl('Form');
    workEl('Link').onclick = () => { workEl('Details').open = true; };
    if (location.hash === '#workPanel') workEl('Details').open = true;
    form.addEventListener('input', event => {
        const input = event.target;
        const person = workDraft.people[input.closest('[data-person]').dataset.person];
        const row = input.closest('[data-phase]');
        const record = row ? person.phases[row.dataset.phase] : person;
        record[input.name] = input.value === '' ? null : Number(input.value);
        workEl('Message').textContent = workText('Pending');
        previewWork();
    });
    workEl('People').addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        const i = Number(button.closest('[data-person]').dataset.person);
        const phases = workDraft.people[i].phases;
        if (button.dataset.action === 'remove') {
            phases.splice(Number(button.closest('[data-phase]').dataset.phase), 1);
        } else {
            if (!form.reportValidity()) return;
            const inputs = getSimulationInputs();
            const stop = inputs['retirementAge' + (i + 1)];
            const min = Math.max(inputs['currentAge' + (i + 1)], phases.at(-1)?.age ?? 0) + 1;
            if (min > 105) {
                workEl('Message').textContent = workText('Order');
                return;
            }
            phases.push({ age: Math.max(min, stop - (phases.length ? 2 : 5)),
                percent: phases.length ? 50 : 80, net: null });
        }
        drawWorkFields();
        previewWork();
        workEl('Message').textContent = workText('Pending');
    });
    function commit(next) {
        if (!validWorkPlan(next)) return;
        try { localStorage.setItem(WORK_KEY, JSON.stringify(next)); }
        catch { workEl('Message').textContent = i18next.t('scenarioStorageError'); return; }
        workPlan = next;
        workDraft = null;
        workViewKey = null;
        updateUI();
        workEl('Message').textContent = workText(next.enabled ? 'Applied' : 'Standard');
    }
    form.onsubmit = event => {
        event.preventDefault();
        if (getHouseholdMode() === 'solo') workDraft.people[1] = workPlan.people[1];
        commit({ ...workDraft, enabled: true });
    };
    workEl('Off').onclick = () => commit({ ...workPlan, enabled: false });
    workEl('Cancel').onclick = () => {
        workDraft = null;
        workViewKey = null;
        renderWorkPlan();
    };
    renderWorkPlan();
});
