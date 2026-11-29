import { useParams, Link } from "react-router-dom";

export default function DuelPage({ user }) {
    const { id } = useParams();

    return (
        <div>
            <h1>Duel {id}</h1>
            <p>Logged in as {user.username}</p>

            <Link to="/">Back to home</Link>
        </div>
    );
}