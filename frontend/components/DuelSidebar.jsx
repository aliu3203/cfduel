/*
Sanjay [Gen AI Use]

Prompt (summary):
Create a React sidebar for managing Codeforces duels. Use our previously implemented
backend API to select a particular rarting, view duels, and accept/cancel requests.

AI-generated portions:
Initial implementation of DuelSidebar, including duelAPI, refresh, createChallenge, performAction, selectDuel,
renderDuelList, renderSelectedDuel, the React state, and the sidebar JSX.

Reflection:
Not all the code worked perfectly here, there was a bug with some React components because the state wasn't set properly,
and one of the boolean variables was ready for the opponent didn't render properly, so this needed to be fixed.
Overall, the UI uses state variables to dynamically render the ready buttons/accept button, and it keeps this state
persistent by having the button send updates to our node backend.
*/


import { useEffect, useState } from 'react';
import './DuelSidebar.css';

async function duelAPI(path, options = {}) {
    const response = await fetch(`/api/duel${path}`, {
        credentials: 'include',
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...options.headers
        }
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || `HTTP ${response.status}`);
    }

    return data;
}

export default function DuelSidebar({ user }) {
    const [oppUsername, setOppUsername] = useState('');
    const [problemRating, setProblemRating] = useState(1400);

    const [requests, setRequests] = useState({
        incoming: [],
        outgoing: [],
        active: []
    });

    const [selectedId, setSelectedId] = useState(null);
    const [selectedDuel, setSelectedDuel] = useState(null);

    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    async function refresh(showErrors = false) {
        try {
            const data = await duelAPI('/requests');
            setRequests(data);

            if (selectedId) {
                const duel = await duelAPI(`/${selectedId}`);
                setSelectedDuel(duel);
            }
        } catch (err) {
            if (showErrors) setError(err.message);
        }
    }
    
    // refreshes the sidebar every 5 seconds
    useEffect(() => {
        refresh(true);

        const timer = setInterval(() => refresh(), 1000);
        return () => clearInterval(timer);
    }, [selectedId]);


    //refresh the countdown every second
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);
    
    async function createChallenge(e) {
        e.preventDefault();
        setError('');
        setBusy(true);

        try {
            const duel = await duelAPI('', {
                method: 'POST',
                body: JSON.stringify({
                    oppUsername: oppUsername.trim(),
                    problemRating: Number(problemRating)
                })
            });

            setOppUsername('');
            setSelectedId(duel.id);
            await refresh(true);
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    }

    async function performAction(id, action) {
        setError('');
        setBusy(true);

        try {
            await duelAPI(`/${id}/${action}`, {
                method: 'POST',
                body: JSON.stringify({})
            });

            const duel = await duelAPI(`/${id}`);
            setSelectedDuel(duel);

            const data = await duelAPI('/requests');
            setRequests(data);
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    }

    async function selectDuel(id) {
        setError('');
        setSelectedId(id);

        try {
            setSelectedDuel(await duelAPI(`/${id}`));
        } catch (err) {
            setError(err.message);
        }
    }

    function renderDuelList(items) {
        if (items.length === 0) {
            return <p className="duel-empty">None</p>;
        }

        return items.map(duel => (
            <button
                key={duel.id}
                type="button"
                className={
                    'duel-list-item' +
                    (selectedId === duel.id ? ' selected' : '')
                }
                onClick={() => selectDuel(duel.id)}
            >
                <span>
                    {duel.player1Username} vs {duel.player2Username}
                </span>
                <small>{duel.problemRating} rated</small>
            </button>
        ));
    }

    function renderSelectedDuel() {
        if (!selectedDuel) return null;

        const d = selectedDuel;
        const remainingSeconds = d.startedAt? Math.max(0, Math.ceil(new Date(d.startedAt).getTime()/1000 + d.durationSeconds - now/1000)) : 0;
        const hours = Math.floor(remainingSeconds / 3600);
        const minutes = Math.floor((remainingSeconds % 3600) / 60);
        const seconds = remainingSeconds % 60;
        const countdown = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

        const username = user.username.toLowerCase();

        const isChallenger =
            username === d.player1Username.toLowerCase();

        const isOpponent =
            username === d.player2Username.toLowerCase();

        const isParticipant = isChallenger || isOpponent;

        const myReady = isChallenger
            ? d.player1Ready
            : d.player2Ready;

        const pending = d.status === 'pending';
        const expired = d.expiresAt &&
            new Date(d.expiresAt).getTime() <= Date.now();

        const unanswered = pending && !d.acceptedAt && !expired;
        const accepted = pending && !!d.acceptedAt && !expired;
        const bothReady = d.player1Ready && d.player2Ready;

        return (
            <div className="duel-detail">
                <div className="duel-detail-header">
                    <strong>Duel #{d.id}</strong>
                    <button
                        type="button"
                        onClick={() => {
                            setSelectedId(null);
                            setSelectedDuel(null);
                        }}
                    >
                        Close
                    </button>
                </div>

                <p>{d.player1Username} vs {d.player2Username}</p>
                <p>Rating: {d.problemRating}</p>
                <p>Status: {d.status}</p>
                {d.status === 'finished' && (
                    <div className='duel-result'>
                        <h3>Match Ended</h3>
                        {d.result === 'draw' ? (<p>It's a draw</p>) : (<p>Winner: {d.result === 'player1' ? d.player1Username : d.player2Username}</p>)}
                    </div>
                )}

                {expired && pending && (
                    <p className="duel-warning">Request expired</p>
                )}

                {d.acceptedAt && (
                    <div className="duel-readiness">
                        <p>
                            {d.player1Username}:
                            {d.player1Ready ? ' Ready' : ' Not ready'}
                        </p>
                        <p>
                            {d.player2Username}:
                            {d.player2Ready ? ' Ready' : ' Not ready'}
                        </p>
                    </div>
                )}

                {unanswered && isOpponent && (
                    <button
                        disabled={busy}
                        onClick={() => performAction(d.id, 'accept')}
                    >
                        Accept
                    </button>
                )}

                {unanswered && isParticipant && (
                    <button
                        disabled={busy}
                        className="duel-secondary"
                        onClick={() => performAction(d.id, 'cancel')}
                    >
                        Cancel
                    </button>
                )}

                {accepted && isParticipant && !myReady && (
                    <button
                        disabled={busy}
                        onClick={() => performAction(d.id, 'ready')}
                    >
                        Ready
                    </button>
                )}

                {accepted && bothReady && (
                    <button
                        disabled={busy}
                        onClick={() => performAction(d.id, 'start')}
                    >
                        Start Duel
                    </button>
                )}

                {d.status === 'active' && d.problemId && (
                    <div className="duel-active-info">
                        <p>Problem: {d.problemId}</p>
                        <p>
                            Started: {new Date(
                                d.startedAt
                            ).toLocaleTimeString()}
                        </p>
                        <p>Time remaining: {countdown}</p>
                        <a
                            href={codeforcesProblemURL(d.problemId)}
                            target="_blank"
                            rel="noreferrer"
                        >
                            Open Codeforces Problem
                        </a>
                    </div>
                )}
            </div>
        );
    }

    return (
        <aside className="duel-sidebar">
            <h2>Codeforces Duels</h2>

            <form className="duel-create-form" onSubmit={createChallenge}>
                <h3>Challenge a player</h3>

                <label htmlFor="duel-opponent">Opponent username</label>
                <input
                    id="duel-opponent"
                    type="text"
                    placeholder="Enter username"
                    value={oppUsername}
                    onChange={e => setOppUsername(e.target.value)}
                    required
                />

                <label htmlFor="duel-rating">Problem rating</label>
                <select
                    id="duel-rating"
                    value={problemRating}
                    onChange={e => setProblemRating(Number(e.target.value))}
                >
                    {Array.from(
                        { length: 28 },
                        (_, i) => 800 + i * 100
                    ).map(rating => (
                        <option key={rating} value={rating}>
                            {rating}
                        </option>
                    ))}
                </select>

                <button type="submit" disabled={busy}>
                    {busy ? 'Working...' : 'Send Challenge'}
                </button>
            </form>

            {error && (
                <p className="duel-error" role="alert">{error}</p>
            )}

            <section className="duel-list-section">
                <h3>Incoming Requests</h3>
                {renderDuelList(requests.incoming)}
            </section>

            <section className="duel-list-section">
                <h3>Outgoing Requests</h3>
                {renderDuelList(requests.outgoing)}
            </section>

            <section className="duel-list-section">
                <h3>Active Duels</h3>
                {renderDuelList(requests.active)}
            </section>

            {renderSelectedDuel()}
        </aside>
    );
}

function codeforcesProblemURL(problemId) {
    const match = String(problemId).match(/^(\d+)([A-Z]\d*)$/);

    if (!match) return 'https://codeforces.com/problemset';

    return `https://codeforces.com/problemset/problem/${match[1]}/${match[2]}`;
}
