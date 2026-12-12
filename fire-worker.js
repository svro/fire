importScripts('projection.js');

// Generate the same shocks as the main chart once for the entire search.
function createFireSearch({ inputs, costs, count, volatility, inflationVolatility }) {
    const random = seededScenarioRandom();
    const duration = getProjectionDuration(inputs);
    const paths = Array.from({ length: count }, () => {
        const path = buildRandomScenario(110, inputs.annualReturn, inputs.inflation, volatility, inflationVolatility, random);
        path.factors = buildInflationFactors(duration, path.annualInflationRates, inputs.inflation / 100);
        path.expenses = path.factors.map((_, offset) =>
            getExtraCostAmountForOffset(offset, inputs.startYear, path.factors, costs));
        return path;
    });
    const cache = new Map();
    function score(a, b) {
        const key = a + ':' + b;
        if (!cache.has(key)) {
            const variant = { ...inputs, retirementAge1: a, retirementAge2: b };
            let wins = 0;
            for (const path of paths) {
                if (calculateScenarioPortfolioGrowth(variant, path, costs, true)) wins++;
            }
            cache.set(key, wins);
        }
        return cache.get(key);
    }
    // A pension can exceed savings from work. Do not assume a monotonic success rate.
    function scan(person) {
        const scores = {};
        const last = Math.min(105, inputs['endAge' + person] - 1);
        for (let age = inputs['currentAge' + person] + 1; age <= last; age++) {
            scores[age] = person === 1 ? score(age, inputs.retirementAge2) : score(inputs.retirementAge1, age);
        }
        return scores;
    }
    const first = scan(1);
    const second = inputs.householdMode === 'couple' ? scan(2) : null;
    return ({ rows, columns }) => ({
        first, second, grid: rows.map(a => columns.map(b => score(a, b)))
    });
}

let search;
self.onmessage = ({ data }) => {
    if (data.plan) search = createFireSearch(data.plan);
    self.postMessage({ id: data.id, ...search(data) });
};
