import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { duelAPI } from './duelAPI.js';
import DuelTimer from './DuelTimer.jsx';

export default function DuelPage({ user }) {
    const { id } = useParams();

    const [duel, setDuel] = useState(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);

    // Fetch duel state and poll every 5 seconds.
    useEffect(() => {
        let cancelled = false;

        setLoading(true);
        setDuel(null);
        setError('');

        async function refresh() {
            try {
                const data = await duelAPI(`/${id}`);

                if (!cancelled) {
                    setDuel(data);
                    setError('');
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err.message);
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        refresh();

        const timer = setInterval(refresh, 5000);

        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [id]);

    // Perform a duel action and immediately refresh.
    async function performAction(action) {
        setError('');
        setBusy(true);

        try {
            await duelAPI(`/${id}/${action}`, {
                method: 'POST',
                body: JSON.stringify({})
            });

            setDuel(await duelAPI(`/${id}`));
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    }

    if (loading) {
        return <p>Loading duel...</p>;
    }

    if (!duel) {
        return (
            <div>
                <p>{error || 'Duel not found'}</p>
                <Link to="/">Back to home</Link>
            </div>
        );
    }

    const d = duel;

    // Determine the user's role.
    const username = user.username.toLowerCase();

    const isChallenger =
        username === d.player1Username.toLowerCase();

    const isOpponent =
        username === d.player2Username.toLowerCase();

    const isParticipant = isChallenger || isOpponent;

    const myReady = isChallenger
        ? d.player1Ready
        : d.player2Ready;

    // Determine the current duel state.
    const pending = d.status === 'pending';

    const expired = d.expiresAt &&
        new Date(d.expiresAt).getTime() <= Date.now();

    const unanswered = pending && !d.acceptedAt && !expired;
    const accepted = pending && !!d.acceptedAt && !expired;
    const bothReady = d.player1Ready && d.player2Ready;

    return (
        <div className="duel-page">
            <Link to="/">Back to home</Link>

            <h1>Duel #{d.id}</h1>
            <h2>{d.player1Username} vs {d.player2Username}</h2>

            <p>Problem rating: {d.problemRating}</p>
            <p>Status: {d.status}</p>

            {error && (
                <p role="alert">{error}</p>
            )}

            {expired && pending && (
                <p>Request expired</p>
            )}

            {/* Pending request */}
            {unanswered && (
                <section>
                    <h3>Waiting for acceptance</h3>

                    {isOpponent && (
                        <button
                            disabled={busy}
                            onClick={() => performAction('accept')}
                        >
                            Accept
                        </button>
                    )}

                    {isParticipant && (
                        <button
                            disabled={busy}
                            onClick={() => performAction('cancel')}
                        >
                            Cancel
                        </button>
                    )}
                </section>
            )}

            {/* Waiting for players to ready up */}
            {accepted && (
                <section>
                    <h3>Waiting for players</h3>

                    <p>
                        {d.player1Username}:
                        {d.player1Ready ? ' Ready' : ' Not ready'}
                    </p>

                    <p>
                        {d.player2Username}:
                        {d.player2Ready ? ' Ready' : ' Not ready'}
                    </p>

                    {isParticipant && !myReady && (
                        <button
                            disabled={busy}
                            onClick={() => performAction('ready')}
                        >
                            Ready
                        </button>
                    )}

                    {bothReady && (
                        <button
                            disabled={busy}
                            onClick={() => performAction('start')}
                        >
                            Start Duel
                        </button>
                    )}
                </section>
            )}

            {/* Running duel */}
            {d.status === 'active' && (
                <section>
                    <h3>Duel in progress</h3>

                    <DuelTimer
                        startedAt={d.startedAt}
                        durationSeconds={d.durationSeconds}
                    />

                    <p>Problem: {d.problemId}</p>

                    <p>
                        Started: {new Date(
                            d.startedAt
                        ).toLocaleTimeString()}
                    </p>

                    {d.problemId && (
                        <a
                            href={codeforcesProblemURL(d.problemId)}
                            target="_blank"
                            rel="noreferrer"
                        >
                            Open Codeforces Problem
                        </a>
                    )}
                </section>
            )}

            {/* Completed duel */}
            {d.status === 'finished' && (
                <section>
                    <h3>Duel finished</h3>
                </section>
            )}

            {/* Cancelled duel */}
            {d.status === 'cancelled' && (
                <section>
                    <h3>Duel cancelled</h3>
                </section>
            )}
        </div>
    );
}

function codeforcesProblemURL(problemId) {
    const match = String(problemId).match(/^(\d+)([A-Z]\d*)$/);

    if (!match) return 'https://codeforces.com/problemset';

    return `https://codeforces.com/problemset/problem/${match[1]}/${match[2]}`;
}