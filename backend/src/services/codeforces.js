//make sure that each api request is spaced by 2.1s
const INTERVAL = 2100; //2.1 seconds between every request because codeforce website stipulated that we can only make 1 req per 2 secs

let nextReq = 0;
let queue = Promise.resolve();
/* ai-assisted implementation, limitedFetch function below by Shau-Heng Hsu
Prompt: to satisfy the api request freq requirement of cf (once per 2 sec), write me a fetch function that limits the api request frequency
Reflection: this function ensures that we don’t access codeforces api above the frequency stipulated on their official website.
Too frequent API requests will lead to our program’s failure, and this limitFetch function saves the day.
*/
export function limitedFetch(url, opt = {}){
    const request = queue.then(async () => {
        //only allow to request every 2.1s
        const wait = Math.max(0,nextReq - Date.now());
        if(wait !== 0){
            await new Promise(resolve => setTimeout(resolve,wait));
        }
        nextReq = Date.now() + INTERVAL;
        return fetch(url,opt);
    });
    queue = request.then(()=>undefined, ()=>undefined); //promise is fulfilled regardless of success or not
    return request;
}

// Talks to the Codeforces API to find out when a user solved a duel problem.

const PROBLEM_ID_RE = /^(?<contestId>\d+)(?<index>[A-Z]\d*)$/;

// Codeforces lists submissions newest first; nobody submits more than this during one duel.
const RECENT_SUBMISSIONS_TO_CHECK = 100;

// Give up on a request after this long, so one slow reply can't hold up every duel.
const REQUEST_TIMEOUT_MS = 10_000;



/* ai-assisted implementation, parseProblemId, statusOf and findEarliestSubmission, getEarliestSubmission below by Kyle Lei
Prompt: how do I make a call to the codeforces API.
Can you make a function that makes a call to the codeforces API and has it return the the earliest accepted submission
Reflection: Claude Code then suggested I make two functions with a helper function. Which I thought was a better idea.
Prompt: Andrew's review caught an error and I prompted Claude to fix it by looking at the PR review.
*/

/* ai-assisted implementation for all the functions before a certain point
Prompt: Since we are migrating to esm can you fix the code that I had wrote so that it matches the new syntax.
Reflection: I felt that claudes changes didn't change any of the core logic besides fixing syntax
*/
// Splits a problem ID like "1850A" into its contest number and problem letter.
function parseProblemId(problemId) {
    const match = PROBLEM_ID_RE.exec(problemId);
    if (!match) {
        throw new Error(`invalid Codeforces problem ID: "${problemId}"`);
    }
    return { contestId: Number(match.groups.contestId), index: match.groups.index };
}

// Turns a Codeforces verdict into 'accepted', 'judging' (it might still be accepted), or 'rejected'.
// Codeforces leaves the verdict out right after a submission is made, then shows TESTING while it runs.
function statusOf(verdict) {
    if (verdict === 'OK') {
        return 'accepted';
    }
    if (verdict === undefined || verdict === 'TESTING') {
        return 'judging';
    }
    return 'rejected'; // WRONG_ANSWER, TIME_LIMIT_EXCEEDED, COMPILATION_ERROR, ...
}

// Returns the user's earliest submission of the problem at or after startTime that wasn't rejected,
// as { time, status } where status is 'accepted' or 'judging', or null if there isn't one.
// Codeforces records times in whole seconds, so a submission in the same second as the start counts.
export function findEarliestSubmission(submissions, problemId, startTime) {
    const problem = parseProblemId(problemId);
    const startSeconds = Math.floor(startTime.getTime() / 1000);

    const candidates = submissions.filter((submission) =>
        statusOf(submission.verdict) !== 'rejected'
        && submission.problem.contestId === problem.contestId
        && submission.problem.index === problem.index
        && submission.creationTimeSeconds >= startSeconds
    );

    if (candidates.length === 0) {
        return null;
    }
    const earliest = candidates.reduce((earliestSoFar, submission) =>
        submission.creationTimeSeconds < earliestSoFar.creationTimeSeconds ? submission : earliestSoFar
    );
    return { time: new Date(earliest.creationTimeSeconds * 1000), status: statusOf(earliest.verdict) };
}

/* ai-assisted implementation, getEarliestSubmission below by Kyle Lei
Prompt: same plan as above (the part that calls the Codeforces user.status API).
Reflection: Claude Code checked the real Codeforces API to get the exact error for an unknown handle and
the shape of a submission, so the tests fake real replies. I learned that Codeforces sends an HTML page
instead of JSON when it is down, which is why the response is parsed inside a try/catch.
*/
// Fetches the user's recent submissions from Codeforces and returns their earliest submission of the
// problem at or after startTime that wasn't rejected, as { time, status }, or null if there isn't one.
export async function getEarliestSubmission(handle, problemId, startTime) {
    const url = new URL('https://codeforces.com/api/user.status');
    url.searchParams.set('handle', handle);
    url.searchParams.set('from', '1');
    url.searchParams.set('count', String(RECENT_SUBMISSIONS_TO_CHECK));

    const response = await limitedFetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

    let body;
    try {
        body = await response.json();
    } catch {
        // Codeforces sends an HTML error page instead of JSON when it is down.
        throw new Error(`Codeforces request failed with HTTP ${response.status}`);
    }
    if (body.status !== 'OK') {
        // e.g. "handle: User with handle nobody not found" or "Call limit exceeded"
        throw new Error(`Codeforces API error: ${body.comment}`);
    }

    return findEarliestSubmission(body.result, problemId, startTime);
}
