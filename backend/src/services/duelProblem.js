import { DuelError } from './duel.js';
import { limitedFetch } from './codeforces.js';
// Get a problem that neither person has solved (selectDuelProblem)

async function cfGet(path) {
    let response;

    try {
        response = await limitedFetch(`https://codeforces.com/api/${path}`);
    } catch {
        throw new DuelError(502, 'Codeforces is unavailable');
    }

    if (!response.ok) {
        throw new DuelError(502, 'Codeforces API request failed');
    }

    const data = await response.json();

    if (data.status !== 'OK') {
        throw new DuelError(502, 'Codeforces API request failed');
    }

    return data.result;
}


// Sanjay [Gen AI Usage]
// Create a function that gets the submissions of two particular handles using the codeforces API. Filter by a particular rating and 
// make sure that solved problems are excluded. 
export async function selectDuelProblem(handle1, handle2, rating) {
    const problems = await cfGet('problemset.problems');

    const submissions1 = await cfGet(
        `user.status?handle=${encodeURIComponent(handle1)}&from=1&count=10000`
    );

    const submissions2 = await cfGet(
        `user.status?handle=${encodeURIComponent(handle2)}&from=1&count=10000`
    );

    const solved = new Set();

    for (const submission of [...submissions1, ...submissions2]) {
        if (submission.verdict === 'OK') {
            const problem = submission.problem;

            if (problem.contestId && problem.index) {
                solved.add(`${problem.contestId}${problem.index}`);
            }
        }
    }

    const candidates = problems.problems.filter(problem => {
        if (!problem.contestId || !problem.index) return false;
        if (problem.rating !== rating) return false;

        const id = `${problem.contestId}${problem.index}`;
        return !solved.has(id);
    });

    if (candidates.length === 0) {
        throw new DuelError(409, 'No eligible Codeforces problems found');
    }

    const selected = candidates[
        Math.floor(Math.random() * candidates.length)
    ];

    return `${selected.contestId}${selected.index}`;
}
// Gen AI Usage end. Reflection:
// I learned that we can use & to string together multiple arguments in a query. 
// The implementation decides to use a math.random() call on the length, which suffices for random numbers for the purposes of this app. 
