// Joshua Ye
// [GenAI Use] Prompt: Create a mock submission system, so I can test problem submission in the UI without 
//  having to submit solutions through codeforces. Make the code align with the interface laid out by duel.js,
//  duelComplete, duelPoller.js, duelProblem.js. Write tests that mirror the actual duel tests first, to ensure that code works properly. 

// [GenAI Use] Output: This file, ../tests/integration/dev.mock.test.js, ../routes/dev.js, also modified server.js
// [GenAI Use] Reflection: This file was created purely in order to better demo our project, and explore the UI
// without having to waste time submitting code through CodeForces. Our project functions 
// properly without this (we have backend tests that check logic/behavior), and upon review, 
// this code is not used upon deployment or when the app is started
// in the usual way using npm start. This code also does not make any important design decisions.

// A fake Codeforces submission store for local testing, so a duel can be won without submitting on
// Codeforces. Turned on with CF_MOCK=1, and never in production.
//
// Submissions are kept in memory in the same shape the Codeforces user.status API returns, and are
// read back through the real findEarliestSubmission, so the verdict, start-time and problem checks
// still run exactly as they do against Codeforces. They are lost when the server restarts.

import { findEarliestSubmission } from './codeforces.js';

export const cfMockEnabled = process.env.CF_MOCK === '1' && process.env.NODE_ENV !== 'production';

// Verdicts the dev route accepts; Codeforces has more, but these cover accepted, judging and rejected.
export const MOCK_VERDICTS = ['OK', 'TESTING', 'WRONG_ANSWER'];

const PROBLEM_ID_RE = /^(?<contestId>\d+)(?<index>[A-Z]\d*)$/;

// Maps a lowercased Codeforces handle to that handle's fake submissions, oldest first.
const submissionsByHandle = new Map();
let nextSubmissionId = 1;

// Records a fake submission, or finishes judging one, and returns it.
// Like on Codeforces, a submission that is still TESTING keeps its time when its verdict comes in:
// if the handle's latest submission of this problem is TESTING, it is updated instead of adding a new one.
export function addMockSubmission(handle, problemId, verdict = 'OK', time = new Date()) {
    const match = PROBLEM_ID_RE.exec(problemId);
    if (!match) {
        throw new Error(`invalid Codeforces problem ID: "${problemId}"`);
    }
    const contestId = Number(match.groups.contestId);
    const index = match.groups.index;

    const key = handle.toLowerCase();
    const submissions = submissionsByHandle.get(key) ?? [];
    submissionsByHandle.set(key, submissions);

    const latest = submissions.findLast((s) => s.problem.contestId === contestId && s.problem.index === index);
    if (latest?.verdict === 'TESTING') {
        latest.verdict = verdict;
        return latest;
    }

    const submission = {
        id: nextSubmissionId++,
        creationTimeSeconds: Math.floor(time.getTime() / 1000),
        problem: { contestId, index },
        verdict,
    };
    submissions.push(submission);
    return submission;
}

// Stands in for getEarliestSubmission: same arguments, same result, but reads the fake submissions.
export async function getMockSubmission(handle, problemId, startTime) {
    const submissions = submissionsByHandle.get(handle.toLowerCase()) ?? [];
    return findEarliestSubmission(submissions, problemId, startTime);
}

// Returns every fake submission, keyed by handle.
export function listMockSubmissions() {
    return Object.fromEntries(submissionsByHandle);
}

export function clearMockSubmissions() {
    submissionsByHandle.clear();
}
