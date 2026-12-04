// [GenAI Use] Andrew Prompt: refactor from commonjs to esm standards
// [GenAI Use] LLM Start:
// Sanjay (Gen AI Assistance): Bug fixes on individual lines.
function validDate(date){
    if(typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)){
        return false;
    }
    const parsed = new Date(`${date}T00:00:00Z`); // AI help: adding the Z at the end does UTC, we also convert to ISO string and get the first 10 chars for date
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function validateHistorySearch({oppUsername,problemNum,startDate,endDate}){
    if(oppUsername !== undefined && typeof oppUsername !== "string"){
        return "invalid opponent username";
    }
    if(problemNum !== undefined && typeof problemNum !== "string"){
        return "invalid problem number";
    }
    const SDexist = startDate !== undefined && startDate !== '';
    const EDexist = endDate !== undefined && endDate !== '';
    if(SDexist !== EDexist){
        return "both start date and end date need to be specified";
    }
    if(SDexist){
        if(!validDate(startDate) || !validDate(endDate)){
            return "invalid date format";
        }
        if(startDate > endDate){
            return "start date must not be after end date";
        }
    }
    return null;
}

export function validateCreate({oppUsername, problemRating}){
    if(typeof oppUsername !== "string" || oppUsername.trim().length === 0){
        return "invalid opponent username";
    }

    if(typeof problemRating !== "number" ||
       !Number.isInteger(problemRating) ||
       problemRating < 800 ||
       problemRating > 3500 ||
       problemRating % 100 !== 0){ // AI help: Making sure that this is a multiple of 100, problem rating must be valid.
        return "invalid problem rating";
    }

    return null;
}
