import { useState, useEffect } from 'react';

export default function DuelTimer({ startedAt, durationSeconds }) {
    const endTime =
        new Date(startedAt).getTime() + durationSeconds * 1000;

    function getRemaining() {
        return Math.max(
            0,
            Math.ceil((endTime - Date.now()) / 1000)
        );
    }

    // recalculate the actual time instead of storing a timer state in a variable, so that 
    // timer is persistent on refresh. getRemaining is fast to calculate.
    const [remaining, setRemaining] = useState(getRemaining);

    useEffect(() => { // mount whenever endTime changes (on start/otherwise)
        setRemaining(getRemaining());

        const timer = setInterval(() => {
            setRemaining(getRemaining());
        }, 250); // update every 250 ms

        return () => clearInterval(timer);
    }, [endTime]);

    const hours = Math.floor(remaining / 3600);
    const minutes = Math.floor(remaining / 60) % 60;
    const seconds = remaining % 60;

    const formatted = [hours, minutes, seconds]
        .map(value => String(value).padStart(2, '0'))
        .join(':');

    return (
        <div className="duel-timer">
            <h2>{formatted}</h2>

            {remaining === 0 && (
                <p>Time expired. Waiting for final results...</p>
            )}
        </div>
    );
}