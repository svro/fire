function refreshFireSearch() {
    if (document.getElementById('firePanel').open) fireSearch.refresh();
}

const fireSearch = (() => {
    const el = id => document.getElementById('fire' + id);
    const t = (key, params) => i18next.t('fire' + key, params);
    let worker, timer, plan, signature, result, choice;
    let id = 0;
    const size = 5;
    const starts = [];
    const ages = [];
    const couple = () => plan.inputs.householdMode === 'couple';
    const target = () => Number(el('Target').value);
    const meets = wins => wins * 100 >= target() * plan.count;
    const percent = wins => (wins / plan.count).toLocaleString(getNumberLocale(),
        { style: 'percent', maximumFractionDigits: 1 });
    const windowAges = i => ages[i].slice(starts[i], starts[i] + size);
    const center = (i, age) => {
        starts[i] = clamp(ages[i].indexOf(age) - 2, 0, Math.max(0, ages[i].length - size));
    };
    function button(label, click, className = '') {
        const node = document.createElement('button');
        node.type = 'button';
        node.className = className;
        node.textContent = label;
        node.onclick = click;
        return node;
    }
    function stop() {
        clearTimeout(timer);
        worker?.terminate();
        worker = null;
        signature = null;
        result = null;
        id++;
    }
    function refresh() {
        const next = {
            inputs: { ...getSimulationInputs(), startYear: new Date().getFullYear() },
            costs: extraCosts, count: Number(simulationCountSlider.value),
            volatility: Number(returnVolatilitySlider.value),
            inflationVolatility: Number(inflationVolatilitySlider.value)
        };
        const key = JSON.stringify(next);
        if (key === signature) {
            if (result) render();
            else el('Status').textContent = t('Busy');
            return;
        }
        stop();
        signature = key;
        plan = next;
        const p = plan.inputs;
        for (const i of [1, 2]) {
            const min = p['currentAge' + i] + 1;
            const max = Math.min(105, p['endAge' + i] - 1);
            ages[i] = Array.from({ length: max - min + 1 }, (_, index) => min + index);
            center(i, p['retirementAge' + i]);
        }
        choice = [p.retirementAge1, p.retirementAge2];
        el('Output').hidden = true;
        el('Status').textContent = i18next.isInitialized ? t('Busy') : '…';
        timer = setTimeout(() => request(true), 220);
    }
    function failed() {
        stop();
        el('Output').hidden = true;
        el('Status').textContent = t('Error');
    }
    function request(initial = false) {
        result = null;
        el('Status').textContent = t('Busy');
        el('Grid').replaceChildren();
        el('Choice').replaceChildren();
        el('Nav').replaceChildren();
        try {
            if (initial) {
                worker = new Worker('fire-worker.js');
                worker.onerror = failed;
                worker.onmessage = ({ data }) => {
                    if (data.id !== id) return;
                    result = data;
                    el('Status').textContent = '';
                    render();
                };
            }
            worker.postMessage({ id: ++id, plan: initial ? plan : null, rows: windowAges(1),
                columns: couple() ? windowAges(2) : [plan.inputs.retirementAge2] });
        } catch { failed(); }
    }
    function render() {
        const p = plan.inputs;
        el('Output').hidden = false;
        el('Explanation').textContent = t(couple() ? 'Couple' : 'Solo');
        el('Count').textContent = plan.count + ' · Monte Carlo';
        el('MapTitle').textContent = t(couple() ? 'Map' : 'Ages');
        el('Legend').textContent = t('Legend', { target: target() });
        el('Answers').replaceChildren();
        el('Nav').replaceChildren();
        for (const i of (couple() ? [1, 2] : [1])) {
            const scores = i === 1 ? result.first : result.second;
            const earliest = ages[i].find(age => meets(scores[age]));
            const who = i18next.t('person' + i);
            const other = i === 1 ? 2 : 1;
            const note = couple() ? i18next.t('person' + other) + ' · ' + p['retirementAge' + other] : '';
            const card = button('', () => {
                choice = [p.retirementAge1, p.retirementAge2];
                choice[i - 1] = earliest;
                center(1, choice[0]);
                center(2, choice[1]);
                request();
            });
            card.disabled = earliest === undefined;
            const label = document.createElement('span');
            label.textContent = who + ' · ' + ages[i][0] + '–' + ages[i].at(-1);
            const answer = document.createElement('strong');
            answer.textContent = earliest ? earliest + ' · ' + percent(scores[earliest]) : t('None');
            card.append(label, answer, note);
            el('Answers').append(card);

            const nav = document.createElement('div');
            for (const dir of [-1, 1]) {
                const arrow = button(dir < 0 ? '−' : '+', () => {
                    starts[i] = clamp(starts[i] + size * dir, 0, Math.max(0, ages[i].length - size));
                    request();
                });
                arrow.disabled = dir < 0 ? !starts[i] : starts[i] + size >= ages[i].length;
                arrow.setAttribute('aria-label', who + ' ' + arrow.textContent);
                if (dir > 0) nav.append(who);
                nav.append(arrow);
            }
            el('Nav').append(nav);
        }
        drawGrid();
    }
    function drawGrid() {
        const grid = el('Grid');
        grid.replaceChildren();
        const columns = couple() ? windowAges(2) : [plan.inputs.retirementAge2];
        grid.style.setProperty('--cols', columns.length);
        function header(text) {
            const node = document.createElement('strong');
            node.textContent = text;
            grid.append(node);
        }
        header(couple() ? '↓ →' : i18next.t('person1'));
        if (couple()) columns.forEach(header);
        else header(t('Rate'));
        el('Choice').replaceChildren();
        windowAges(1).forEach((a, ri) => {
            header(a);
            columns.forEach((b, ci) => {
                const wins = result.grid[ri][ci];
                const selected = choice[0] === a && choice[1] === b;
                const label = (couple() ? a + ' / ' + b : a) + ' · ' + percent(wins);
                const cell = button(percent(wins), () => {
                    choice = [a, b];
                    drawGrid();
                    el('Grid').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
                }, meets(wins) ? 'fire-pass' : wins * 100 >= (target() - 10) * plan.count ? 'fire-close' : 'fire-low');
                cell.setAttribute('aria-label', label);
                cell.setAttribute('aria-pressed', selected);
                grid.append(cell);
                if (selected) {
                    const apply = button(t('Apply'), () => {
                        retirementAge1Slider.value = a;
                        if (couple()) retirementAge2Slider.value = b;
                        retirementAge1Slider.dispatchEvent(new Event('input'));
                        if (couple()) retirementAge2Slider.dispatchEvent(new Event('input'));
                    }, 'scenario-primary');
                    apply.disabled = a === plan.inputs.retirementAge1 && b === plan.inputs.retirementAge2;
                    el('Choice').append(label, apply.disabled ? ' · ' + t('Current') : apply);
                }
            });
        });
    }
    document.querySelector('.fire-link').addEventListener('click', () => { el('Panel').open = true; });
    if (location.hash === '#fireSearch') el('Panel').open = true;
    el('Panel').addEventListener('toggle', () => el('Panel').open ? refresh() : stop());
    el('Target').addEventListener('change', () => { if (result) render(); });
    return { refresh };
})();
