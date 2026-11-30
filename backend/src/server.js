import app from './app.js';
import { setActiveDuels } from './services/duelComplete.js';

const port = process.env.PORT || 3000;

let running = false;
async function pollDuels(){
    if(running){
        return;
    }
    running = true;
    try{
        await setActiveDuels();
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