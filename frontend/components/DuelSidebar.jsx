import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { duelAPI } from '../src/duelAPI.js';
import './DuelSidebar.css';

export default function DuelSidebar({ user }) {
    const [oppUsername, setOppUsername] = useState('');
    const [problemRating, setProblemRating] = useState(1400);

    const [requests, setRequests] = useState({
        incoming: [],
        outgoing: [],
        active: []
    });

    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    async function refresh(showErrors = false) {
        try {
            const data = await duelAPI('/requests');
            setRequests(data);
        } catch (err) {
            if (showErrors) setError(err.message);
        }
    }

    // Refresh the sidebar every 5 seconds.
    useEffect(() => {
        refresh(true);

        const timer = setInterval(() => refresh(), 5000);
        return () => clearInterval(timer);
    }, []);

    async function createChallenge(e) {
        e.preventDefault();
        setError('');
        setBusy(true);

        try {
            await duelAPI('', {
                method: 'POST',
                body: JSON.stringify({
                    oppUsername: oppUsername.trim(),
                    problemRating: Number(problemRating)
                })
            });

            setOppUsername('');
            await refresh(true);
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    }

    function renderDuelList(items) {
        if (items.length === 0) {
            return <p className="duel-empty">None</p>;
        }

        return items.map(duel => (
            <Link
                key={duel.id}
                to={`/duel/${duel.id}`}
                className="duel-list-item"
            >
                <span>
                    {duel.player1Username} vs {duel.player2Username}
                </span>
                <small>{duel.problemRating} rated</small>
            </Link>
        ));
    }

    return (
        <aside className="duel-sidebar">
            <h2>Codeforces Duels</h2>

            <form
                className="duel-create-form"
                onSubmit={createChallenge}
            >
                <h3>Challenge a player</h3>

                <label htmlFor="duel-opponent">
                    Opponent username
                </label>

                <input
                    id="duel-opponent"
                    type="text"
                    placeholder="Enter username"
                    value={oppUsername}
                    onChange={e => setOppUsername(e.target.value)}
                    required
                />

                <label htmlFor="duel-rating">
                    Problem rating
                </label>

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
                <p className="duel-error" role="alert">
                    {error}
                </p>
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
        </aside>
    );
}