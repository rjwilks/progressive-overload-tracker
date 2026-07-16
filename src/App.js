import { useState, useEffect } from "react";

const SPLIT = {
  PUSH: [
    "Chest Press Machine",
    "Incline Smith Machine Press",
    "Chest Fly",
    "Overhead Press",
    "Lateral Raise",
    "Tricep Pushdown",
    "Skull Crusher",
  ],
  PULL: [
    "Lat Pulldown",
    "Chest Supported Row",
    "Cable Row",
    "Reverse Cable Fly",
    "Preacher Curl",
    "Incline DB Curl",
  ],
  LEGS: [
    "Back Squat",
    "Romanian Deadlift",
    "Leg Press",
    "Leg Curl",
    "Leg Extension",
    "Standing Calf Raise",
  ],
  UPPER: [
    "Incline Bench Press",
    "Seated Cable Fly",
    "Lat Pulldown",
    "Lateral Raise",
    "Chest Supported Row",
    "Skull Crusher",
    "Incline DB Curl",
  ],
  LOWER: [
    "Back Squat",
    "Romanian Deadlift",
    "Leg Press",
    "Leg Curl",
    "Standing Calf Raise",
  ],
};

const DAY_COLORS = {
  PUSH: "#FF4D1C",
  PULL: "#1CB8FF",
  LEGS: "#00E08A",
  UPPER: "#C158FF",
  LOWER: "#FFD600",
};

const DAYS = Object.keys(SPLIT);

function fmt(date) {
  return new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function getDelta(current, previous) {
  if (!previous) return null;
  const diff = current - previous;
  return diff;
}

export default function OverloadTracker() {
  const [activeDay, setActiveDay] = useState("PUSH");
  const [view, setView] = useState("log"); // log | history | ai
  const [logs, setLogs] = useState({});
  const [inputs, setInputs] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [aiInput, setAiInput] = useState("");
  const [aiMessages, setAiMessages] = useState([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [saveFlash, setSaveFlash] = useState(false);

  // Load from storage
  useEffect(() => {
    async function load() {
      try {
        const result = await window.storage.get("overload-logs");
        if (result && result.value) {
          setLogs(JSON.parse(result.value));
        }
      } catch (e) {
        // no data yet
      }
      setLoaded(true);
    }
    load();
  }, []);

  // Save to storage
  async function saveLogs(newLogs) {
    setLogs(newLogs);
    try {
      await window.storage.set("overload-logs", JSON.stringify(newLogs));
    } catch (e) {
      console.error("Save failed", e);
    }
  }

  function handleInput(exercise, field, value) {
    setInputs(prev => ({
      ...prev,
      [activeDay]: {
        ...prev[activeDay],
        [exercise]: {
          ...(prev[activeDay]?.[exercise] || {}),
          [field]: value,
        },
      },
    }));
  }

  async function logWorkout() {
    const dayInputs = inputs[activeDay] || {};
    const exercises = SPLIT[activeDay];
    const entry = {
      date: new Date().toISOString(),
      exercises: {},
    };
    exercises.forEach(ex => {
      const val = dayInputs[ex];
      if (val?.weight || val?.reps) {
        entry.exercises[ex] = {
          weight: parseFloat(val.weight) || 0,
          reps: val.reps || "",
          sets: val.sets || "",
        };
      }
    });
    if (Object.keys(entry.exercises).length === 0) return;

    const newLogs = { ...logs };
    if (!newLogs[activeDay]) newLogs[activeDay] = [];
    newLogs[activeDay] = [entry, ...newLogs[activeDay]];
    await saveLogs(newLogs);
    setInputs(prev => ({ ...prev, [activeDay]: {} }));
    setSaveFlash(true);
    setTimeout(() => setSaveFlash(false), 1800);
  }

  function getLastTwo(day, exercise) {
    const sessions = logs[day] || [];
    const entries = sessions
      .filter(s => s.exercises?.[exercise])
      .slice(0, 2);
    return entries;
  }

  async function sendAiMessage() {
    if (!aiInput.trim()) return;
    const userMsg = aiInput.trim();
    setAiInput("");
    setAiMessages(prev => [...prev, { role: "user", content: userMsg }]);
    setAiLoading(true);

    // Build context from logs
    const logSummary = Object.entries(logs).map(([day, sessions]) => {
      if (!sessions.length) return null;
      const latest = sessions[0];
      const prev = sessions[1];
      const lines = Object.entries(latest.exercises).map(([ex, data]) => {
        const prevData = prev?.exercises?.[ex];
        const delta = prevData ? (data.weight - prevData.weight) : null;
        return `${ex}: ${data.weight}lbs × ${data.reps} reps${data.sets ? ` × ${data.sets} sets` : ""}${delta !== null ? ` (${delta >= 0 ? "+" : ""}${delta}lbs vs last)` : ""}`;
      });
      return `${day} (${fmt(latest.date)}):\n${lines.join("\n")}`;
    }).filter(Boolean).join("\n\n");

    const systemPrompt = `You are a concise, knowledgeable strength training coach helping an 18-year-old male (6'1", 170lbs, lean bulk) track progressive overload. His split is Push/Pull/Legs/Upper/Lower. Be direct, specific, and motivating. Keep responses short (3-5 sentences max unless analyzing data). Here is his recent workout log:\n\n${logSummary || "No workouts logged yet."}`;

    const history = [...aiMessages, { role: "user", content: userMsg }];

    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 1000,
          system: systemPrompt,
          messages: history,
        }),
      });
      const data = await res.json();
      const reply = data.content?.map(b => b.text || "").join("") || "No response.";
      setAiMessages(prev => [...prev, { role: "assistant", content: reply }]);
    } catch (e) {
      setAiMessages(prev => [...prev, { role: "assistant", content: "Error reaching AI. Try again." }]);
    }
    setAiLoading(false);
  }

  if (!loaded) return (
    <div style={{ background: "#0a0a0a", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "#333", fontFamily: "monospace" }}>
      LOADING...
    </div>
  );

  const color = DAY_COLORS[activeDay];
  const exercises = SPLIT[activeDay];
  const dayLogs = logs[activeDay] || [];

  return (
    <div style={{
      fontFamily: "'DM Mono', 'Courier New', monospace",
      background: "#0a0a0a",
      minHeight: "100vh",
      color: "#eee",
    }}>
      {/* Header */}
      <div style={{
        padding: "28px 20px 16px",
        borderBottom: "1px solid #1a1a1a",
        position: "sticky",
        top: 0,
        background: "#0a0a0a",
        zIndex: 10,
      }}>
        <div style={{ fontSize: 10, letterSpacing: 4, color: "#444", marginBottom: 4 }}>PROGRESSIVE OVERLOAD</div>
        <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: -1 }}>
          WEIGHT <span style={{ color }}>TRACKER</span>
        </div>

        {/* View tabs */}
        <div style={{ display: "flex", gap: 4, marginTop: 16 }}>
          {[["log", "LOG"], ["history", "HISTORY"], ["ai", "ASK AI"]].map(([key, label]) => (
            <button key={key} onClick={() => setView(key)} style={{
              padding: "6px 12px",
              fontSize: 9,
              letterSpacing: 2,
              border: view === key ? `1px solid ${color}` : "1px solid #222",
              background: view === key ? color : "transparent",
              color: view === key ? "#000" : "#555",
              borderRadius: 2,
              cursor: "pointer",
              transition: "all 0.15s",
            }}>{label}</button>
          ))}
        </div>
      </div>

      <div style={{ padding: "20px 20px", maxWidth: 640, margin: "0 auto" }}>

        {/* Day selector */}
        <div style={{ display: "flex", gap: 6, marginBottom: 24, flexWrap: "wrap" }}>
          {DAYS.map(day => (
            <button key={day} onClick={() => setActiveDay(day)} style={{
              flex: "1 1 auto",
              padding: "10px 6px",
              fontSize: 9,
              fontWeight: 700,
              letterSpacing: 2,
              border: activeDay === day ? `1px solid ${DAY_COLORS[day]}` : "1px solid #1e1e1e",
              background: activeDay === day ? DAY_COLORS[day] : "#111",
              color: activeDay === day ? "#000" : DAY_COLORS[day],
              borderRadius: 3,
              cursor: "pointer",
              transition: "all 0.15s",
            }}>{day}</button>
          ))}
        </div>

        {/* LOG VIEW */}
        {view === "log" && (
          <>
            <div style={{ fontSize: 10, letterSpacing: 3, color: "#444", marginBottom: 14 }}>
              LOG TODAY'S WEIGHTS — <span style={{ color }}>{activeDay}</span>
            </div>

            {exercises.map(ex => {
              const [last, prev] = getLastTwo(activeDay, ex);
              const lastWeight = last?.exercises?.[ex]?.weight;
              const prevWeight = prev?.exercises?.[ex]?.weight;
              const delta = lastWeight && prevWeight ? getDelta(lastWeight, prevWeight) : null;
              const currentInput = inputs[activeDay]?.[ex] || {};

              return (
                <div key={ex} style={{
                  background: "#111",
                  border: "1px solid #1a1a1a",
                  borderLeft: `3px solid ${color}`,
                  borderRadius: 4,
                  padding: "14px 16px",
                  marginBottom: 8,
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
                    <div style={{ fontSize: 12, fontWeight: 600 }}>{ex}</div>
                    {lastWeight && (
                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontSize: 11, color: "#555" }}>Last: <span style={{ color: "#aaa" }}>{lastWeight}lbs</span></div>
                        {delta !== null && (
                          <div style={{ fontSize: 10, color: delta > 0 ? "#00E08A" : delta < 0 ? "#FF4D1C" : "#555" }}>
                            {delta > 0 ? "▲" : delta < 0 ? "▼" : "—"} {Math.abs(delta)}lbs
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div style={{ display: "flex", gap: 8 }}>
                    {[["weight", "WEIGHT (lbs)"], ["reps", "REPS"], ["sets", "SETS"]].map(([field, label]) => (
                      <div key={field} style={{ flex: 1 }}>
                        <div style={{ fontSize: 8, color: "#444", letterSpacing: 2, marginBottom: 4 }}>{label}</div>
                        <input
                          type="number"
                          placeholder={field === "weight" ? lastWeight ? `${lastWeight}` : "0" : field === "reps" ? last?.exercises?.[ex]?.reps || "—" : last?.exercises?.[ex]?.sets || "—"}
                          value={currentInput[field] || ""}
                          onChange={e => handleInput(ex, field, e.target.value)}
                          style={{
                            width: "100%",
                            background: "#0a0a0a",
                            border: "1px solid #222",
                            borderRadius: 3,
                            padding: "8px 10px",
                            color: "#eee",
                            fontSize: 13,
                            fontFamily: "inherit",
                            boxSizing: "border-box",
                            outline: "none",
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}

            <button onClick={logWorkout} style={{
              width: "100%",
              marginTop: 8,
              padding: "14px",
              background: saveFlash ? "#00E08A" : color,
              border: "none",
              borderRadius: 4,
              color: "#000",
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: 3,
              cursor: "pointer",
              transition: "all 0.3s",
              fontFamily: "inherit",
            }}>
              {saveFlash ? "✓ SAVED" : "SAVE WORKOUT"}
            </button>
          </>
        )}

        {/* HISTORY VIEW */}
        {view === "history" && (
          <>
            <div style={{ fontSize: 10, letterSpacing: 3, color: "#444", marginBottom: 14 }}>
              SESSION HISTORY — <span style={{ color }}>{activeDay}</span>
            </div>

            {dayLogs.length === 0 ? (
              <div style={{ color: "#333", fontSize: 12, padding: "32px 0", textAlign: "center", letterSpacing: 2 }}>
                NO SESSIONS LOGGED YET
              </div>
            ) : (
              dayLogs.map((session, si) => {
                const prevSession = dayLogs[si + 1];
                return (
                  <div key={si} style={{
                    background: "#111",
                    border: "1px solid #1a1a1a",
                    borderRadius: 4,
                    padding: "16px",
                    marginBottom: 10,
                  }}>
                    <div style={{ fontSize: 10, color: color, letterSpacing: 2, marginBottom: 12 }}>
                      {fmt(session.date)} {si === 0 ? "· LATEST" : ""}
                    </div>
                    {Object.entries(session.exercises).map(([ex, data]) => {
                      const prevData = prevSession?.exercises?.[ex];
                      const delta = prevData ? getDelta(data.weight, prevData.weight) : null;
                      return (
                        <div key={ex} style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "7px 0",
                          borderBottom: "1px solid #161616",
                        }}>
                          <div style={{ fontSize: 11, color: "#888" }}>{ex}</div>
                          <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                            <div style={{ fontSize: 12, color: "#ccc" }}>
                              {data.weight}lbs
                              {data.sets && data.reps && (
                                <span style={{ color: "#555", fontSize: 10 }}> · {data.sets}×{data.reps}</span>
                              )}
                            </div>
                            {delta !== null && (
                              <div style={{
                                fontSize: 10,
                                fontWeight: 700,
                                color: delta > 0 ? "#00E08A" : delta < 0 ? "#FF4D1C" : "#444",
                                minWidth: 40,
                                textAlign: "right",
                              }}>
                                {delta > 0 ? "+" : ""}{delta}lbs
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })
            )}
          </>
        )}

        {/* AI VIEW */}
        {view === "ai" && (
          <>
            <div style={{ fontSize: 10, letterSpacing: 3, color: "#444", marginBottom: 14 }}>
              ASK YOUR COACH — KNOWS YOUR LOGS
            </div>

            <div style={{
              background: "#111",
              border: "1px solid #1a1a1a",
              borderRadius: 4,
              padding: "16px",
              minHeight: 280,
              maxHeight: 420,
              overflowY: "auto",
              marginBottom: 12,
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}>
              {aiMessages.length === 0 && (
                <div style={{ color: "#333", fontSize: 11, letterSpacing: 1, margin: "auto", textAlign: "center", lineHeight: 2 }}>
                  ASK ANYTHING ABOUT YOUR PROGRESS<br />
                  <span style={{ fontSize: 10, color: "#2a2a2a" }}>e.g. "Am I progressing on bench?" or "What should I increase next?"</span>
                </div>
              )}
              {aiMessages.map((msg, i) => (
                <div key={i} style={{
                  alignSelf: msg.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "85%",
                  background: msg.role === "user" ? color : "#1a1a1a",
                  color: msg.role === "user" ? "#000" : "#ccc",
                  padding: "10px 14px",
                  borderRadius: 4,
                  fontSize: 11,
                  lineHeight: 1.7,
                }}>
                  {msg.content}
                </div>
              ))}
              {aiLoading && (
                <div style={{ alignSelf: "flex-start", background: "#1a1a1a", padding: "10px 14px", borderRadius: 4 }}>
                  <span style={{ color: color, fontSize: 18, letterSpacing: 4 }}>···</span>
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                placeholder="Ask about your progress..."
                value={aiInput}
                onChange={e => setAiInput(e.target.value)}
                onKeyDown={e => e.key === "Enter" && sendAiMessage()}
                style={{
                  flex: 1,
                  background: "#111",
                  border: "1px solid #222",
                  borderRadius: 3,
                  padding: "12px 14px",
                  color: "#eee",
                  fontSize: 12,
                  fontFamily: "inherit",
                  outline: "none",
                }}
              />
              <button onClick={sendAiMessage} style={{
                padding: "12px 18px",
                background: color,
                border: "none",
                borderRadius: 3,
                color: "#000",
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: 2,
                cursor: "pointer",
                fontFamily: "inherit",
              }}>SEND</button>
            </div>

            <div style={{ fontSize: 9, color: "#2a2a2a", marginTop: 10, letterSpacing: 1, lineHeight: 1.8 }}>
              AI HAS FULL ACCESS TO YOUR LOGGED WORKOUT DATA ACROSS ALL DAYS
            </div>
          </>
        )}
      </div>
    </div>
  );
}
