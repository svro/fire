// Age bounds are inclusive. Age at retirement denotes the last working year.
function insurancePeriod(inputs, person) {
    const policy = inputs.insurance?.[person - 1];
    if (!policy?.enabled || (person === 2 && inputs.householdMode !== 'couple')) return null;
    const age = inputs['currentAge' + person];
    const start = policy.start === 'stop' ? inputs['retirementAge' + person] + 1 : policy.from;
    const pension = person === 1 ? inputs.pensionAge : inputs.pensionAge2;
    const last = policy.end === 'pension' ? pension - 1 : policy.end === 'age' ? policy.to : 110;
    const first = Math.max(age + 1, start);
    const end = Math.min(inputs['endAge' + person], last);
    if (first > end) return null;
    return { first, end, annual: policy.amount * policy.frequency, indexed: policy.indexed };
}

function insuranceDue(period, age, factor) {
    if (!period || age < period.first || age > period.end) return 0;
    return period.annual * (period.indexed ? factor : 1);
}

// A phase begins in the projection year in which the specified age is reached.
function workIncome(person, age) {
    let monthly = person.salary;
    for (const phase of person.phases) {
        if (phase.age > age) break;
        monthly = phase.net ?? Math.round(person.salary * phase.percent / 100);
    }
    return monthly;
}

// Shared by the planner and the FIRE search worker. checkOnly skips chart data.
function normalizeHouseholdMode(value) {
    return value === 'solo' ? 'solo' : 'couple';
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function getProjectionDuration(inputs) {
    if ((inputs.householdMode || 'couple') === 'solo') {
        return Math.max(0, inputs.endAge1 - inputs.currentAge1);
    }

    return Math.max(inputs.endAge1 - inputs.currentAge1, inputs.endAge2 - inputs.currentAge2);
}

function getScenarioRate(rates, index, fallbackRate) {
    if (Array.isArray(rates) && rates[index] !== undefined) {
        return rates[index];
    }

    return fallbackRate;
}

function buildInflationFactors(duration, inflationRates, fallbackRate) {
    const inflationFactors = [1];

    for (let year = 1; year <= duration; year++) {
        const rate = getScenarioRate(inflationRates, year - 1, fallbackRate);
        inflationFactors[year] = inflationFactors[year - 1] * (1 + rate);
    }

    return inflationFactors;
}

function getExtraCostAmountForOffset(offset, simulationStartYear, inflationFactors, costs = extraCosts) {
    const currentYear = simulationStartYear + offset;
    const inflationFactor = inflationFactors[offset] || 1;

    return costs.reduce((total, cost) => {
        if (currentYear < cost.startYear || currentYear > cost.endYear) {
            return total;
        }

        return total + (cost.amount * inflationFactor);
    }, 0);
}

function flexibleBudget(annual, rule) {
    return Math.min(annual, Math.max(rule.floor * 12, annual * (100 - rule.cut) / 100));
}

function calculateScenarioPortfolioGrowth(inputs, scenario = {}, costs = extraCosts, checkOnly = false) {
    const householdMode = normalizeHouseholdMode(inputs.householdMode);
    const isCouple = householdMode === 'couple';
    const duration = getProjectionDuration(inputs);
    const policy1 = insurancePeriod(inputs, 1);
    const policy2 = insurancePeriod(inputs, 2);
    const defaultAnnualReturnRate = inputs.annualReturn / 100;
    const defaultInflationRate = inputs.inflation / 100;
    const annualReturnRates = scenario.annualReturnRates || [];
    const annualInflationRates = scenario.annualInflationRates || [];
    const extraCostShocks = scenario.extraCostShocks || {};
    const pension1Multiplier = scenario.pension1Multiplier ?? 1;
    const pension2Multiplier = scenario.pension2Multiplier ?? 1;
    const inflationFactors = scenario.factors ?? buildInflationFactors(duration, annualInflationRates, defaultInflationRate);
    const simulationStartYear = inputs.startYear ?? new Date().getFullYear();
    const data = checkOnly ? null : {
        years: [],
        ages1: [],
        ages2: [],
        values: [],
        growthYears: [],
        growthValues: [],
        oneWorksYears: [],
        oneWorksValues: [],
        withdrawalYears: [],
        withdrawalValues: [],
        cashflowContributions: [],
        cashflowPensions: [],
        cashflowSpending: [],
        reducedYears: [],
        realCuts: 0,
        cashflowExtras: [],
        cashflowInsurance: [0],
        cashflowNet: [],
        inflationFactors,
        cashflowShortfall: [],
        firstShortfallYear: null,
        hasShortfall: false
    };

    // Invested market index, excluding household deposits and withdrawals.
    let realIndex = 1;
    let peak = 1;
    const rule = inputs.dynamic?.enabled ? inputs.dynamic : null;
    const reduced = rule ? flexibleBudget(inputs.annualSpending, rule) : inputs.annualSpending;
    let portfolioValue = inputs.currentAssets;
    const currentYearExtraCosts = scenario.expenses?.[0] ?? getExtraCostAmountForOffset(0, simulationStartYear, inflationFactors, costs);

    const initialShortfall = Math.max(0, currentYearExtraCosts - portfolioValue);
    if (checkOnly && initialShortfall > 0.005) return false;
    portfolioValue = Math.max(0, portfolioValue - currentYearExtraCosts);
    if (!checkOnly) {
        data.hasShortfall = initialShortfall > 0.005;
        data.firstShortfallYear = data.hasShortfall ? simulationStartYear : null;
        data.cashflowShortfall.push(initialShortfall);

        data.years.push(simulationStartYear);
        data.ages1.push(inputs.currentAge1);
        data.ages2.push(isCouple ? inputs.currentAge2 : undefined);
        data.values.push(portfolioValue);
        data.growthYears.push(simulationStartYear);
        data.growthValues.push(portfolioValue);
        data.cashflowContributions.push(0);
        data.cashflowPensions.push(0);
        data.cashflowSpending.push(0);
        data.cashflowExtras.push(currentYearExtraCosts);
        data.cashflowNet.push(-currentYearExtraCosts);
    }
    for (let offset = 1; offset <= duration; offset++) {
        const age1 = inputs.currentAge1 + offset;
        const age2 = inputs.currentAge2 + offset;
        const year = simulationStartYear + offset;
        const annualReturnRate = getScenarioRate(annualReturnRates, offset - 1, defaultAnnualReturnRate);
        const contributionFactor = inflationFactors[Math.max(0, offset - 1)] || 1;
        const retirementFactor = inflationFactors[offset] || 1;
        const person1Working = age1 <= inputs.retirementAge1 && age1 <= inputs.endAge1;
        const person2Working = isCouple && age2 <= inputs.retirementAge2 && age2 <= inputs.endAge2;
        const workerCount = Number(person1Working) + Number(person2Working);

        let annualContributionThisYear = 0;
        let totalAnnualPensionThisYear = 0;
        let currentAnnualSpending = 0;

        if (inputs.work?.enabled) {
            // Salaries and household expenses are both in today's purchasing power.
            const first = person1Working ? workIncome(inputs.work.people[0], age1) : 0;
            const second = person2Working ? workIncome(inputs.work.people[1], age2) : 0;
            annualContributionThisYear = (first + second) * 12 * retirementFactor;
            currentAnnualSpending = inputs.annualSpending * retirementFactor;
        } else if (workerCount === 2) {
            annualContributionThisYear = inputs.annualContribution * contributionFactor;
        } else if (workerCount === 1) {
            annualContributionThisYear = (isCouple ? inputs.annualContribution2 : inputs.annualContribution) * contributionFactor;
        } else {
            currentAnnualSpending = inputs.annualSpending * retirementFactor;
        }

        if (rule) {
            // Use only returns known at the beginning of this year. Never compound the cut.
            if (!workerCount && reduced < inputs.annualSpending &&
                realIndex <= peak * (1 - rule.trigger / 100) + peak * 1e-12) {
                currentAnnualSpending = reduced * retirementFactor;
                if (!checkOnly) {
                    data.reducedYears.push(year);
                    data.realCuts += inputs.annualSpending - reduced;
                }
            }
            realIndex *= (1 + annualReturnRate) * contributionFactor / retirementFactor;
            peak = Math.max(peak, realIndex);
        }

        // Neither income mode includes pension payments in contributions.
        // Each retired person's pension is independent of the partner's work status.
        if (!person1Working && age1 >= inputs.pensionAge && age1 <= inputs.endAge1) {
            totalAnnualPensionThisYear += inputs.monthlyPension * pension1Multiplier * retirementFactor * 12;
        }

        if (isCouple && !person2Working && age2 >= inputs.pensionAge2 && age2 <= inputs.endAge2) {
            totalAnnualPensionThisYear += inputs.monthlyPension2 * pension2Multiplier * retirementFactor * 12;
        }

        const scenarioShockThisYear = extraCostShocks[offset] || 0;
        const extraCostThisYear = (scenario.expenses?.[offset] ?? getExtraCostAmountForOffset(offset, simulationStartYear, inflationFactors, costs)) + scenarioShockThisYear;
        // Keep this separate from cached extra costs: the heatmap varies both stop ages.
        const premium = insuranceDue(policy1, age1, retirementFactor) + insuranceDue(policy2, age2, retirementFactor);
        const netCashflow = annualContributionThisYear + totalAnnualPensionThisYear - currentAnnualSpending - extraCostThisYear - premium;

        portfolioValue = portfolioValue * (1 + annualReturnRate) + netCashflow;
        const shortfall = Math.max(0, -portfolioValue);
        if (checkOnly) {
            if (shortfall > 0.005) return false;
            portfolioValue = Math.max(0, portfolioValue);
            continue;
        }
        data.cashflowShortfall.push(shortfall);
        // Ignore sub-cent floating-point noise, but remember any funding failure.
        if (shortfall > 0.005) {
            data.hasShortfall = true;
            data.firstShortfallYear ??= year;
        }
        portfolioValue = Math.max(0, portfolioValue);

        data.years.push(year);
        data.ages1.push(age1 <= inputs.endAge1 ? age1 : undefined);
        data.ages2.push(isCouple && age2 <= inputs.endAge2 ? age2 : undefined);
        data.values.push(portfolioValue);
        data.cashflowContributions.push(annualContributionThisYear);
        data.cashflowPensions.push(totalAnnualPensionThisYear);
        data.cashflowSpending.push(currentAnnualSpending);
        data.cashflowExtras.push(extraCostThisYear);
        data.cashflowInsurance.push(premium);
        data.cashflowNet.push(netCashflow);

        if (workerCount === 2 || (!isCouple && workerCount === 1)) {
            data.growthYears.push(year);
            data.growthValues.push(portfolioValue);
        } else if (workerCount === 1) {
            if (data.oneWorksYears.length === 0) {
                data.oneWorksYears.push(year - 1);
                data.oneWorksValues.push(data.values[data.values.length - 2]);
            }

            data.oneWorksYears.push(year);
            data.oneWorksValues.push(portfolioValue);
        } else {
            if (data.withdrawalYears.length === 0) {
                data.withdrawalYears.push(year - 1);
                data.withdrawalValues.push(data.values[data.values.length - 2]);
            }

            data.withdrawalYears.push(year);
            data.withdrawalValues.push(portfolioValue);
        }
    }

    return checkOnly ? true : data;
}

function sampleStandardNormal(random = Math.random) {
    let u = 0;
    let v = 0;

    while (u === 0) u = random();
    while (v === 0) v = random();

    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function buildRandomScenario(duration, annualReturn, inflation, returnVolatility, inflationVolatility, random = Math.random) {
    const annualReturnRates = [];
    const annualInflationRates = [];

    for (let year = 0; year < duration; year++) {
        const sampledReturn = (annualReturn + sampleStandardNormal(random) * returnVolatility) / 100;
        const sampledInflation = (inflation + sampleStandardNormal(random) * inflationVolatility) / 100;

        annualReturnRates.push(clamp(sampledReturn, -0.95, 1.5));
        annualInflationRates.push(clamp(sampledInflation, -0.05, 0.2));
    }

    return {
        annualReturnRates,
        annualInflationRates
    };
}

function seededScenarioRandom(seed = 20261106) {
    return () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return (seed + 0.5) / 4294967296;
    };
}
