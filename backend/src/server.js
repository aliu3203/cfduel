import app from './app.js';
import { setActiveDuels } from './services/duelComplete.js';
import { cfMockEnabled, getMockSubmission } from './services/codeforcesMock.js';

const port = process.env.PORT || 3000;

//Joshua Ye: see ./services/codeforcesMock.js
// [GenAI] OUTPUT START
if (process.env.CF_MOCK === '1' && !cfMockEnabled) {
    throw new Error('CF_MOCK=1 is not allowed when NODE_ENV=production');
}

// With CF_MOCK=1, duel results come from fake submissions (POST /api/dev/mock-submission)
// instead of Codeforces. Otherwise setActiveDuels uses the real Codeforces lookup.
const getSubmission = cfMockEnabled ? getMockSubmission : undefined;
if (cfMockEnabled) {
    console.log('CF_MOCK=1: duel results come from /api/dev/mock-submission, not Codeforces');
}
// [GenAI] OUTPUT END

let running = false;
async function pollDuels(){
    if(running){
        return;
    }
    running = true;
    try{
        await setActiveDuels(getSubmission);
    } catch(err){
        console.error(err);
    }
    finally{
        running = false;
    }
}

app.listen(port, () => {
    console.log(`Express app listening at http://localhost:${port}`);

    pollDuels();
    //poll duels every 5 seconds
    setInterval(pollDuels,5000);

});
