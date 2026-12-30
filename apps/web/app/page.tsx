"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";

type User = {
  id: string;
  name: string;
  email: string;
  role: "FAN" | "ADMIN";
};

type Match = {
  id: string;
  name: string;
  teamA: string;
  teamB: string;
  status: "SCHEDULED" | "LIVE" | "COMPLETED" | "ABANDONED";
  currentInnings: number;
  currentOver: number;
  legalBalls: number;
  totalRuns: number;
  totalWickets: number;
};

type Ball = {
  id: string;
  seq: number;
  innings: number;
  overNumber: number;
  deliveryNumber: number;
  batter: string;
  bowler: string;
  batterRuns: number;
  extras: number;
  totalRuns: number;
  extraType: string | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  commentary: string | null;
};

type ChatMessage = {
  id: string;
  text: string;
  createdAt: string;
  user: { id: string; name: string };
};

type LeaderboardRow = {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictions: number;
};

type BallEvent = {
  type: "ball";
  ball: Ball;
  score?: Pick<
    Match,
    "totalRuns" | "totalWickets" | "currentOver" | "legalBalls"
  > & { overs: string };
};

type ChatEvent = { type: "chat:message"; message: ChatMessage };
type CommentaryEvent = {
  type: "ball:commentary";
  ballId: string;
  commentary: string;
};

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "")
  .trim()
  .replace(/\/+$/, "");
const DEMO_MATCH: Match = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Krikbuzz Showcase",
  teamA: "India",
  teamB: "Australia",
  status: "LIVE",
  currentInnings: 1,
  currentOver: 0,
  legalBalls: 3,
  totalRuns: 9,
  totalWickets: 0,
};
const DEMO_BALLS: Ball[] = [
  {
    id: "demo-ball-1", seq: 1, innings: 1, overNumber: 1, deliveryNumber: 1,
    batter: "Rohit Sharma", bowler: "Mitchell Starc", batterRuns: 4, extras: 0,
    totalRuns: 4, extraType: null, isLegal: true, isWicket: false, wicketType: null,
    commentary: "Rohit Sharma scores 4 runs from Mitchell Starc.",
  },
  {
    id: "demo-ball-2", seq: 2, innings: 1, overNumber: 1, deliveryNumber: 2,
    batter: "Rohit Sharma", bowler: "Mitchell Starc", batterRuns: 0, extras: 1,
    totalRuns: 1, extraType: "WIDE", isLegal: false, isWicket: false, wicketType: null,
    commentary: "Mitchell Starc concedes 1 extra run.",
  },
  {
    id: "demo-ball-3", seq: 3, innings: 1, overNumber: 1, deliveryNumber: 3,
    batter: "Rohit Sharma", bowler: "Mitchell Starc", batterRuns: 4, extras: 0,
    totalRuns: 4, extraType: null, isLegal: true, isWicket: false, wicketType: null,
    commentary: "Rohit Sharma scores 4 runs from Mitchell Starc.",
  },
];

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.message ?? `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export default function Home() {
  const [matches, setMatches] = useState<Match[]>([]);
  const [match, setMatch] = useState<Match | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [connected, setConnected] = useState(false);
  const [demoToken, setDemoToken] = useState<string | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [chatText, setChatText] = useState("");
  const [predictionMessage, setPredictionMessage] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const lastSeqRef = useRef(0);

  const currentOver = useMemo(() => (match ? match.currentOver + 1 : 1), [match]);
  const liveToken = authToken ?? demoToken;

  useEffect(() => {
    const storedToken = window.localStorage.getItem("krikbuzz-token");
    const storedUser = window.localStorage.getItem("krikbuzz-user");
    if (storedToken && storedUser) {
      // Local storage is an external browser source; hydrate it after mount.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAuthToken(storedToken);
      setUser(JSON.parse(storedUser) as User);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function loadMatches() {
      setLoading(true); setError(null);
      try {
        const result = await apiRequest<Match[]>("/api/matches");
        if (!active) return;
        if (result.length === 0) {
          setMatches([DEMO_MATCH]); setMatch(DEMO_MATCH); setBalls(DEMO_BALLS); setDemoMode(true);
        } else {
          setMatches(result); setMatch(result[0]); setDemoMode(false);
        }
      } catch (requestError) {
        if (!active) return;
        setMatches([DEMO_MATCH]); setMatch(DEMO_MATCH); setBalls(DEMO_BALLS); setDemoMode(true);
        setError(requestError instanceof Error ? `Live API unavailable. Showing safe demo data: ${requestError.message}` : "Live API unavailable. Showing safe demo data.");
      } finally { if (active) setLoading(false); }
    }
    void loadMatches();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const matchId = match?.id;
    if (!matchId || demoMode) return;
    let active = true;
    async function loadMatchData() {
      try {
        const [matchData, ballData, leaderboardData, chatData] = await Promise.all([
          apiRequest<Match>(`/api/matches/${matchId}`),
          apiRequest<Ball[]>(`/api/matches/${matchId}/balls`),
          apiRequest<LeaderboardRow[]>(`/api/matches/${matchId}/predictions/leaderboard`),
          apiRequest<ChatMessage[]>(`/api/matches/${matchId}/chat`),
        ]);
        if (!active) return;
        setMatch(matchData); setBalls(ballData); setLeaderboard(leaderboardData); setChat(chatData);
        lastSeqRef.current = ballData.at(-1)?.seq ?? 0; setError(null);
      } catch (requestError) {
        if (active) setError(requestError instanceof Error ? requestError.message : "Unable to load match data");
      } finally { if (active) setLoading(false); }
    }
    void loadMatchData();
    return () => { active = false; };
  }, [match?.id, demoMode]);

  useEffect(() => {
    const matchId = match?.id;
    if (!matchId || demoMode) return;
    let active = true;
    async function createViewerSession() {
      try {
        const session = await apiRequest<{ token: string }>("/api/auth/demo");
        if (active) setDemoToken(session.token);
      } catch { if (active) setConnected(false); }
    }
    void createViewerSession();
    return () => { active = false; };
  }, [match?.id, demoMode]);

  useEffect(() => {
    const matchId = match?.id;
    if (!matchId || demoMode || !liveToken) return;
    let disposed = false;
    let retryTimer: number | undefined;
    let socket: ReturnType<typeof io> | undefined;
    const connect = () => {
      if (disposed) return;
      socket = io(API_BASE || window.location.origin, {
        path: "/ws", transports: ["websocket", "polling"], reconnection: false,
        query: { matchId, since: String(lastSeqRef.current) }, auth: { token: liveToken },
      });
      socket.on("connect", () => setConnected(true));
      socket.on("replay:complete", () => setConnected(true));
      socket.on("ball", (event: BallEvent) => {
        lastSeqRef.current = Math.max(lastSeqRef.current, event.ball.seq);
        setBalls((current) => {
          const next = current.some((ball) => ball.seq === event.ball.seq)
            ? current.map((ball) => ball.seq === event.ball.seq ? { ...ball, ...event.ball } : ball)
            : [...current, event.ball];
          return next.sort((left, right) => left.seq - right.seq);
        });
        if (event.score) setMatch((current) => current ? { ...current, ...event.score } : current);
      });
      socket.on("ball:commentary", (event: CommentaryEvent) => {
        setBalls((current) => current.map((ball) => ball.id === event.ballId ? { ...ball, commentary: event.commentary } : ball));
      });
      socket.on("chat:message", (event: ChatEvent) => {
        setChat((current) => current.some((message) => message.id === event.message.id) ? current : [...current, event.message]);
      });
      socket.on("connect_error", () => setConnected(false));
      socket.on("disconnect", () => {
        setConnected(false);
        if (!disposed) retryTimer = window.setTimeout(connect, 2_000);
      });
    };
    connect();
    return () => {
      disposed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      socket?.disconnect(); setConnected(false);
    };
  }, [match?.id, demoMode, liveToken]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setAuthError(null);
    try {
      const session = await apiRequest<{ token: string; user: User }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      setAuthToken(session.token); setUser(session.user);
      window.localStorage.setItem("krikbuzz-token", session.token); window.localStorage.setItem("krikbuzz-user", JSON.stringify(session.user));
      setAuthOpen(false); setPassword("");
    } catch (loginError) { setAuthError(loginError instanceof Error ? loginError.message : "Login failed"); }
  }
  async function handleSignup(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  setAuthError(null);

  try {
    const session = await apiRequest<{ token: string; user: User }>(
      "/api/auth/signup",
      {
        method: "POST",
        body: JSON.stringify({
          name,
          email,
          password,
        }),
      },
    );

    setAuthToken(session.token);
    setUser(session.user);

    window.localStorage.setItem("krikbuzz-token", session.token);
    window.localStorage.setItem(
      "krikbuzz-user",
      JSON.stringify(session.user),
    );

    setAuthOpen(false);
    setName("");
    setEmail("");
    setPassword("");
    setAuthMode("login");
  } catch (signupError) {
    setAuthError(
      signupError instanceof Error
        ? signupError.message
        : "Registration failed",
    );
  }
}

  function logout() {
    setAuthToken(null); setUser(null); window.localStorage.removeItem("krikbuzz-token"); window.localStorage.removeItem("krikbuzz-user");
  }

  async function submitPrediction(bucket: "ZERO_TO_FIVE" | "SIX_TO_TEN" | "ELEVEN_PLUS") {
    if (!match || !authToken) return;
    setPredictionMessage(null);
    try {
      await apiRequest(`/api/matches/${match.id}/predictions`, { method: "POST", headers: { authorization: `Bearer ${authToken}` }, body: JSON.stringify({ innings: match.currentInnings, over: currentOver, bucket }) });
      setPredictionMessage(`Prediction saved for over ${currentOver}.`);
      setLeaderboard(await apiRequest<LeaderboardRow[]>(`/api/matches/${match.id}/predictions/leaderboard`));
    } catch (predictionError) { setPredictionMessage(predictionError instanceof Error ? predictionError.message : "Prediction could not be saved"); }
  }

  async function submitChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!match || !authToken || !chatText.trim()) return;
    try {
      const message = await apiRequest<ChatMessage>(`/api/matches/${match.id}/chat`, { method: "POST", headers: { authorization: `Bearer ${authToken}` }, body: JSON.stringify({ text: chatText }) });
      setChat((current) => [...current, message]); setChatText("");
    } catch (chatError) { setError(chatError instanceof Error ? chatError.message : "Chat failed"); }
  }

  async function askMatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!match || !question.trim()) return;
    setAsking(true); setAnswer(null);
    try {
      const result = await apiRequest<{ answer: string }>(`/api/matches/${match.id}/ask`, { method: "POST", body: JSON.stringify({ question }) });
      setAnswer(result.answer);
    } catch (askError) { setAnswer(askError instanceof Error ? askError.message : "Ask the Match is unavailable"); }
    finally { setAsking(false); }
  }

  if (loading && !match) return <main className="page-shell" aria-live="polite">Loading Krikbuzz Live…</main>;
  if (!match) return <main className="page-shell"><div className="empty-state">No matches are available yet.</div></main>;

  return (
    <main className="page-shell">
      <header className="topbar">
        <div><p className="eyebrow">CRICKET • LIVE</p><h1>Krikbuzz Live</h1></div>
        <div className="topbar-actions">
          <span className={`connection ${connected ? "is-live" : ""}`} role="status"><span aria-hidden="true">●</span> {connected ? "Live" : "Disconnected"}</span>
          {user ? <button className="button button-quiet" type="button" onClick={logout}>Sign out</button> : <button className="button button-primary" type="button" onClick={() => setAuthOpen((open) => !open)}>Fan sign in</button>}
        </div>
      </header>

      {authOpen && !user && (
  <form
    className="auth-panel"
    onSubmit={authMode === "login" ? handleLogin : handleSignup}
    aria-label="Fan authentication form"
  >
    <h2>{authMode === "login" ? "Fan sign in" : "Create fan account"}</h2>

    {authMode === "signup" && (
      <>
        <label htmlFor="name">Full name</label>
        <input
          id="name"
          type="text"
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          minLength={2}
        />
      </>
    )}

    <label htmlFor="email">Email</label>
    <input
      id="email"
      type="email"
      autoComplete="email"
      value={email}
      onChange={(event) => setEmail(event.target.value)}
      required
    />

    <label htmlFor="password">Password</label>
    <input
      id="password"
      type="password"
      autoComplete={
        authMode === "login" ? "current-password" : "new-password"
      }
      value={password}
      onChange={(event) => setPassword(event.target.value)}
      required
      minLength={8}
    />

    {authError && (
      <p className="form-error" role="alert">
        {authError}
      </p>
    )}

    <button className="button button-primary" type="submit">
      {authMode === "login" ? "Sign in" : "Create account"}
    </button>

    <p className="helper-text">
      {authMode === "login"
        ? "New to Krikbuzz? Create your fan account."
        : "Already registered? Sign in instead."}
    </p>

    <button
      className="button button-quiet"
      type="button"
      onClick={() => {
        setAuthMode(authMode === "login" ? "signup" : "login");
        setAuthError(null);
      }}
    >
      {authMode === "login" ? "Create account" : "Back to sign in"}
    </button>
  </form>
)}

      <section className="match-selector" aria-label="Match selector"><label htmlFor="match-select">Match</label><select id="match-select" value={match.id} onChange={(event) => { const selected = matches.find((item) => item.id === event.target.value); if (selected) setMatch(selected); }}>{matches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></section>

      <section className="score-card" aria-labelledby="score-heading"><div className="score-card-heading"><div><p className="eyebrow">{match.status === "LIVE" ? "IN PLAY" : match.status}</p><h2 id="score-heading">{match.teamA} <span>vs</span> {match.teamB}</h2></div><div className="score-total" aria-label={`${match.totalRuns} runs for ${match.totalWickets} wickets`}><strong>{match.totalRuns}/{match.totalWickets}</strong><span>{match.currentOver}.{match.legalBalls} overs</span></div></div><div className="score-meta"><span>Innings {match.currentInnings}</span><span>{balls.length} deliveries in feed</span><span>{connected ? "Replaying missed events automatically" : "Waiting for realtime connection"}</span></div></section>

      <div className="content-grid">
        <section className="panel feed-panel" aria-labelledby="feed-heading"><div className="panel-heading"><h2 id="feed-heading">Ball-by-ball</h2><span className="panel-count">{balls.length}</span></div>{balls.length === 0 ? <div className="empty-state">No deliveries have been recorded.</div> : <ol className="ball-list" aria-label="Ball-by-ball feed">{[...balls].reverse().map((ball) => <li key={ball.id} className="ball-item"><div className="ball-number">{ball.overNumber}.{ball.deliveryNumber}</div><div><p className="ball-summary"><strong>{ball.batter}</strong> · {ball.bowler}</p><p className="ball-commentary">{ball.commentary ?? "Commentary pending…"}</p></div><span className={`run-pill ${ball.isWicket ? "is-wicket" : ""}`}>{ball.isWicket ? "W" : ball.totalRuns}</span></li>)}</ol>}</section>

        <section className="panel" aria-labelledby="prediction-heading"><div className="panel-heading"><h2 id="prediction-heading">Predict the over</h2><span className="panel-count">Over {currentOver}</span></div><p className="panel-copy">Choose how many runs will be scored. Predictions lock when the over begins.</p><div className="bucket-grid">{(["ZERO_TO_FIVE", "SIX_TO_TEN", "ELEVEN_PLUS"] as const).map((bucket) => <button key={bucket} className="bucket-button" type="button" disabled={!user || user.role !== "FAN" || demoMode} onClick={() => void submitPrediction(bucket)}>{bucket === "ZERO_TO_FIVE" ? "0–5" : bucket === "SIX_TO_TEN" ? "6–10" : "11+"}</button>)}</div>{!user && <p className="helper-text">Sign in as a fan to submit a prediction.</p>}{predictionMessage && <p className="helper-text" role="status">{predictionMessage}</p>}</section>

        <section className="panel" aria-labelledby="leaderboard-heading"><div className="panel-heading"><h2 id="leaderboard-heading">Leaderboard</h2><span className="panel-count">Points</span></div>{leaderboard.length === 0 ? <div className="empty-state">No settled predictions yet.</div> : <ol className="leaderboard-list">{leaderboard.map((entry) => <li key={entry.userId}><span className="rank">{entry.rank}</span><span>{entry.name}<small>{entry.predictions} predictions</small></span><strong>{entry.points}</strong></li>)}</ol>}</section>

        <section className="panel" aria-labelledby="chat-heading"><div className="panel-heading"><h2 id="chat-heading">Fan chat</h2><span className="panel-count">Moderated</span></div><div className="chat-list" aria-live="polite">{chat.length === 0 ? <div className="empty-state">Be the first fan to say hello.</div> : chat.map((message) => <p key={message.id}><strong>{message.user.name}</strong><span>{message.text}</span></p>)}</div>{user && user.role === "FAN" && !demoMode ? <form className="inline-form" onSubmit={submitChat}><label className="sr-only" htmlFor="chat-message">Message</label><input id="chat-message" value={chatText} onChange={(event) => setChatText(event.target.value)} placeholder="Share your take" maxLength={500} /><button className="button button-primary" type="submit">Send</button></form> : <p className="helper-text">Sign in as a fan to join the chat.</p>}</section>

        <section className="panel ask-panel" aria-labelledby="ask-heading"><div className="panel-heading"><h2 id="ask-heading">Ask the Match</h2><span className="panel-count">Grounded</span></div><p className="panel-copy">Answers are based only on stored match and ball data.</p><form className="ask-form" onSubmit={askMatch}><label className="sr-only" htmlFor="match-question">Ask a question about this match</label><input id="match-question" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="What is the score?" maxLength={300} /><button className="button button-accent" type="submit" disabled={asking}>{asking ? "Thinking…" : "Ask"}</button></form>{answer && <div className="answer" role="status">{answer}</div>}</section>
      </div>
      <footer className="footer">Krikbuzz Live · a transparent, fan-first match centre</footer>
    </main>
  );
}

