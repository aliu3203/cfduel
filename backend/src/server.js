import app from './app.js';
import { startDuelPoller } from './services/duelPoller.js';
import { cfMockEnabled, getMockSubmission } from './services/codeforcesMock.js';
const port = process.env.PORT || 3000;

if (process.env.CF_MOCK === '1' && !cfMockEnabled) {
    throw new Error('CF_MOCK=1 is not allowed when NODE_ENV=production');
}

app.listen(port, () => {
    console.log(`Express app listening at http://localhost:${port}`);
});

// Finishes active duels once someone solves the problem or time runs out.
// It runs here rather than in app.js so tests that import the app don't start it.
// With CF_MOCK=1 it reads fake submissions from POST /api/dev/mock-submission instead of Codeforces.
if (cfMockEnabled) {
    console.log('CF_MOCK=1: duel results come from /api/dev/mock-submission, not Codeforces');
    startDuelPoller({ getSubmission: getMockSubmission });
} else {
    startDuelPoller();
}
