'use client';

import { useEffect, useState } from 'react';

function Bars({ rows, keyName = 'name' }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div>
      {rows.length === 0 ? <p style={{ color: '#667781', fontSize: 13 }}>Nothing yet.</p> : null}
      {rows.map((r) => (
        <div className="bar" key={r[keyName]}>
          <div className="label">{r[keyName].replaceAll('_', ' ')}</div>
          <div className="track"><div className="fill" style={{ width: `${(r.n / max) * 100}%` }} /></div>
          <div className="num">{r.n}</div>
        </div>
      ))}
    </div>
  );
}

export default function DashboardPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/dashboard')
      .then((r) => r.json())
      .then((d) => (d.error ? setError(d.error) : setData(d)))
      .catch((e) => setError(e.message));
  }, []);

  const human = data?.sentiment.filter((s) => s.source === 'human') || [];
  const ai = data?.sentiment.filter((s) => s.source === 'ai') || [];

  return (
    <div className="dash">
      <a className="back" href="/">← Back to the chat</a>
      <h1>Analytics</h1>
      <div className="sub">What people ask, how the answers landed, and what it costs.</div>

      {error ? <div className="error">{error}</div> : null}

      <div className="cards">
        <div className="card"><div className="k">Conversations</div><div className="v">{data?.totals.conversations ?? '—'}</div></div>
        <div className="card"><div className="k">Input tokens</div><div className="v">{data?.totals.inputTokens.toLocaleString() ?? '—'}</div></div>
        <div className="card"><div className="k">Output tokens</div><div className="v">{data?.totals.outputTokens.toLocaleString() ?? '—'}</div></div>
        <div className="card"><div className="k">Estimated cost</div><div className="v">{data?.totals.costLabel ?? '—'}</div></div>
      </div>

      <div className="panel">
        <h2>Question types</h2>
        <Bars rows={data?.categories || []} />
      </div>

      <div className="panel">
        <h2>Sentiment — feedback the user gave</h2>
        <Bars rows={human} />
        <h2 style={{ marginTop: 18 }}>Sentiment — inferred by the agent</h2>
        <Bars rows={ai} />
      </div>

      <div className="panel">
        <h2>Token spend by stage</h2>
        <table>
          <thead>
            <tr><th>Stage</th><th>Calls</th><th>Input</th><th>Output</th><th>Cost</th></tr>
          </thead>
          <tbody>
            {(data?.stages || []).map((s) => (
              <tr key={s.stage}>
                <td>{s.stage}</td>
                <td>{s.calls}</td>
                <td>{s.inputTokens.toLocaleString()}</td>
                <td>{s.outputTokens.toLocaleString()}</td>
                <td>{s.costLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h2>Conversations</h2>
        <table>
          <thead>
            <tr><th>Session</th><th>Messages</th><th>Cost</th><th>Last activity</th></tr>
          </thead>
          <tbody>
            {(data?.conversations || []).map((c) => (
              <tr key={c.id}>
                <td style={{ fontFamily: 'monospace', fontSize: 11 }}>{c.id.slice(0, 8)}</td>
                <td>{c.messages}</td>
                <td>{c.costLabel}</td>
                <td>{c.lastAt ? new Date(c.lastAt).toLocaleString() : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
