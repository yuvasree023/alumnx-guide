'use client';

import { useEffect, useRef, useState } from 'react';

const WELCOME = {
  role: 'assistant',
  content:
    "Hi, this is the Alumnx AI Labs assistant. Ask me about the programs, fees or cohorts, and attach your resume if you want me to pull matching jobs from Alumnx Jobs.",
  local: true,
};

function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `c-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export default function ChatPage() {
  const [conversationId, setConversationId] = useState('');
  const [messages, setMessages] = useState([WELCOME]);
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState({});
  const bottomRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    let id = localStorage.getItem('alumnx-conversation');
    if (!id) {
      id = newId();
      localStorage.setItem('alumnx-conversation', id);
    }
    setConversationId(id);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy]);

  async function send() {
    const message = text.trim();
    if ((!message && !file) || busy || !conversationId) return;

    const shown = message || `Uploaded my resume: ${file?.name}`;
    setMessages((m) => [...m, { role: 'user', content: shown, file: file?.name }]);
    setText('');
    const sending = file;
    setFile(null);
    if (fileRef.current) fileRef.current.value = '';
    setBusy(true);
    setError('');

    try {
      let res;
      if (sending) {
        const form = new FormData();
        form.append('conversationId', conversationId);
        form.append('message', message);
        form.append('file', sending);
        res = await fetch('/api/chat', { method: 'POST', body: form });
      } else {
        res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ conversationId, message }),
        });
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Something went wrong.');
      setMessages((m) => [...m, {
        role: 'assistant',
        content: data.answer,
        jobs: data.jobs,
        usage: data.usage,
        id: data.id,
        category: data.category,
        sentiment: data.sentiment,
        sentimentSource: data.sentimentSource,
      }]);
    } catch (err) {
      setError(err.message);
      setMessages((m) => [...m, { role: 'assistant', content: 'I could not answer that just now. Try again in a moment.', local: true }]);
    } finally {
      setBusy(false);
    }
  }

  async function rate(messageId, value) {
    setFeedback((f) => ({ ...f, [messageId]: value }));
    try {
      await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId, messageId, value }),
      });
    } catch {
      /* the dashboard simply will not show it */
    }
  }

  return (
    <div className="shell">
      <div className="topbar">
        <div className="avatar">A</div>
        <div>
          <h1>Alumnx AI Labs</h1>
          <p>Programs, cohorts and jobs</p>
        </div>
        <div className="spacer" />
        <a href="/dashboard">Dashboard</a>
      </div>

      <div className="chat">
        {messages.map((m, i) => (
          <div key={m.id || i} className={`row ${m.role === 'user' ? 'user' : ''}`}>
            <div className={`bubble ${m.role === 'user' ? 'user' : 'bot'}`}>
              {m.content}
              {m.jobs?.length ? (
                <div className="jobs">
                  {m.jobs.map((j) => (
                    <div className="job" key={j.apply}>
                      <a href={j.apply} target="_blank" rel="noreferrer">{j.title}</a>
                      <div className="line2">
                        {[j.mode, j.location, j.experience].filter(Boolean).join(' · ')}
                      </div>
                      {j.matchedSkills?.length ? (
                        <div className="why">matches: {j.matchedSkills.join(', ')}</div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              {m.role === 'assistant' && m.usage ? (
                <div className="meta">
                  <span>{m.usage.inputTokens} in / {m.usage.outputTokens} out tokens</span>
                  <span>·</span>
                  <span>{m.usage.costLabel} this reply</span>
                  <span>·</span>
                  <span>{m.usage.conversationCostLabel} so far</span>
                </div>
              ) : null}

              {m.role === 'assistant' && m.id ? (
                <div className="fb">
                  {[
                    ['happy', 'Happy'],
                    ['neutral', 'Neutral'],
                    ['not_happy', 'Not happy'],
                  ].map(([value, label]) => (
                    <button
                      key={value}
                      className={feedback[m.id] === value ? 'on' : ''}
                      onClick={() => rate(m.id, value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ))}
        {busy ? <div className="typing">Alumnx is typing…</div> : null}
        {error ? <div className="error">{error}</div> : null}
        <div ref={bottomRef} />
      </div>

      {file ? <div className="attach-note">Attached: {file.name} — send to have it read.</div> : null}

      <div className="composer">
        <input
          ref={fileRef}
          type="file"
          accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
          style={{ display: 'none' }}
          onChange={(e) => setFile(e.target.files?.[0] || null)}
        />
        <button className="iconbtn" title="Attach your resume" onClick={() => fileRef.current?.click()}>📎</button>
        <textarea
          rows={1}
          value={text}
          placeholder="Type a message"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
          }}
        />
        <button className="send" onClick={send} disabled={busy || (!text.trim() && !file)}>➤</button>
      </div>
    </div>
  );
}
