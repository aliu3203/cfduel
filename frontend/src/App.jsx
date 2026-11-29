import { useState, useEffect } from "react";
import { Routes, Route, Navigate } from "react-router-dom";

import LoginPage from "./LoginPage";
import RegisterPage from "./RegisterPage";
import HomePage from "./HomePage";
import DuelHistory from "./DuelHistory.jsx";
import DuelSidebar from "../components/DuelSidebar.jsx";
import DuelPage from "./DuelPage.jsx";

export default function App() {
    const [page, setPage] = useState("login");
    const [user, setUser] = useState(null);

    const [checkingSession, setCheckingSession] = useState(true);

    useEffect(() => {
        fetch(`/api/auth/me`, {
            credentials: "include"
        })
            .then(res => res.ok ? res.json() : null)
            .then(setUser)
            .catch(console.error)
            .finally(() => setCheckingSession(false));
    }, []);

    if (checkingSession) {
        return <p>Loading...</p>;
    }

    if (user) {
        return (
            <Routes>
                <Route
                    path="/"
                    element={
                        <div className="duel-page-layout">
                            <main className="duel-page-main">
                                <HomePage
                                    user={user}
                                    onLogout={() => setUser(null)}
                                >
                                    <DuelHistory />
                                </HomePage>
                            </main>

                            <DuelSidebar user={user} />
                        </div>
                    }
                />

                <Route
                    path="/duel/:id"
                    element={<DuelPage user={user} />}
                />

                <Route
                    path="*"
                    element={<Navigate to="/" replace />}
                />
            </Routes>
        );
    }

    return (
        <>
            {page === "login" ? (
                <LoginPage onLogin={setUser} />
            ) : (
                <RegisterPage onSuccess={() => setPage("login")} />
            )}

            <button
                type="button"
                onClick={() => setPage(
                    page === "login" ? "register" : "login"
                )}
            >
                {page === "login"
                    ? "Don't have an account? Register"
                    : "Already have an account? Login"}
            </button>
        </>
    );
}