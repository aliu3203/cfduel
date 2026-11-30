export function calcElo(r1,r2,result){
    const k = 32;

    //expected score
    const exp1 = 1/(1 + 10 ** ((r2 - r1)/400));

    //actual result, win: 1, lose: 0, draw 0.5
    const s1 = result ==='player1' ? 1: result ==='player2' ? 0: 0.5;

    //calculate the diff between expected and actual multiplied by k
    const delta1 = Math.round(k*(s1-exp1));
    const delta2 = -delta1;
    return{delta1,delta2};
}