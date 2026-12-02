import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { theme } from './theme';
import './styles.css';

type Message = { id: number; role: 'user' | 'assistant'; text: string };

declare global {
  interface Window {
    studioWindow?: {
      minimize: () => void;
      toggleMaximize: () => void;
      close: () => void;
      isMaximized: () => Promise<boolean>;
      onMaximizedChanged: (callback: (maximized: boolean) => void) => () => void;
    };
  }
}

function FacePlaceholder() {
  return (
    <div className="face-stage" aria-label="Character face placeholder">
      <div className="face-halo" />
      <div className="face-orb">
        <svg className="face-art" viewBox="0 0 200 200" role="img" aria-label="A calm, softly illuminated character face" preserveAspectRatio="xMidYMid meet">
          <defs>
            <radialGradient id="face-shading" cx="50%" cy="34%" r="68%">
              <stop offset="0%" stopColor="#b9c5c0" />
              <stop offset="27%" stopColor="#84938d" />
              <stop offset="62%" stopColor="#455657" />
              <stop offset="100%" stopColor="#202c35" />
            </radialGradient>
            <pattern id="face-dots" width="4" height="4" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r="0.72" fill="#edf2ed" opacity="0.46" />
            </pattern>
            <clipPath id="face-clip"><circle cx="100" cy="100" r="98" /></clipPath>
          </defs>
          <circle cx="100" cy="100" r="98" fill="url(#face-shading)" stroke="#8fbebb" strokeOpacity="0.3" strokeWidth="1.5" />
          <g clipPath="url(#face-clip)">
            <rect width="200" height="200" fill="url(#face-dots)" opacity="0.34" />
            <path d="M57 88 Q68 83 79 88" fill="none" stroke="#263638" strokeWidth="2.2" strokeLinecap="round" opacity="0.58" />
            <path d="M121 88 Q132 83 143 88" fill="none" stroke="#263638" strokeWidth="2.2" strokeLinecap="round" opacity="0.58" />
            <ellipse cx="68" cy="96" rx="7.2" ry="3" fill="#18272b" opacity="0.9" />
            <ellipse cx="132" cy="96" rx="7.2" ry="3" fill="#18272b" opacity="0.9" />
            <path d="M98 104 Q100 111 102 104" fill="none" stroke="#435653" strokeWidth="1.5" strokeLinecap="round" opacity="0.62" />
            <path d="M88 132 Q100 137 112 132" fill="none" stroke="#1c3032" strokeWidth="1.7" strokeLinecap="round" opacity="0.9" />
          </g>
        </svg>
      </div>
      <div className="face-caption">Here with you</div>
    </div>
  );
}

function App() {
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [listening, setListening] = useState(false);
  const nextId = useRef(1);
  const chatEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    window.studioWindow?.isMaximized().then((value) => { if (active) setMaximized(value); });
    const unsubscribe = window.studioWindow?.onMaximizedChanged(setMaximized);
    return () => { active = false; unsubscribe?.(); };
  }, []);

  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages]);

  function sendMessage(event?: { preventDefault: () => void }) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setMessages((current) => [...current, { id: nextId.current++, role: 'user', text }]);
    setDraft('');
  }

  return (
    <main className="studio-window" style={{
      '--canvas': theme.color.canvas,
      '--surface': theme.color.surface,
      '--surface-raised': theme.color.surfaceRaised,
      '--surface-hover': theme.color.surfaceHover,
      '--border': theme.color.border,
      '--teal': theme.color.teal,
      '--teal-soft': theme.color.tealSoft,
      '--text': theme.color.text,
      '--muted': theme.color.muted,
      '--subtle': theme.color.subtle,
      '--user-bubble': theme.color.userBubble,
      '--assistant-bubble': theme.color.assistantBubble,
      '--danger': theme.color.danger,
      '--titlebar-height': `${theme.size.titleBar}px`,
      '--sidebar-width': `${theme.size.sidebar}px`,
      '--content-max': `${theme.size.contentMax}px`,
      '--face-size': `${theme.size.face}px`,
      '--face-responsive-size': theme.size.faceResponsive,
      '--chat-max': `${theme.size.chatMax}px`,
      '--composer-max': `${theme.size.composerMax}px`,
      '--radius-sm': `${theme.size.radiusSmall}px`,
      '--radius-md': `${theme.size.radiusMedium}px`,
      '--radius-lg': `${theme.size.radiusLarge}px`,
      '--font-reading': theme.font.reading,
      '--font-interface': theme.font.interface,
      '--font-code': theme.font.code,
    } as React.CSSProperties}>
      <header className="titlebar">
        <div className="titlebar-brand"><span className="brand-mark" />Studio</div>
        <div className="titlebar-drag" />
        <div className="window-controls">
          <button aria-label="Minimize" onClick={() => window.studioWindow?.minimize()}><span className="minimize-glyph" /></button>
          <button aria-label={maximized ? 'Restore' : 'Maximize'} onClick={() => window.studioWindow?.toggleMaximize()}><span className={maximized ? 'restore-glyph' : 'maximize-glyph'} /></button>
          <button className="close-control" aria-label="Close" onClick={() => window.studioWindow?.close()}><span className="close-glyph" /></button>
        </div>
      </header>

      <div className="app-body">
        {sidebarOpen && (
          <aside className="sidebar">
            <button className="new-task-button" onClick={() => setSidebarOpen(false)}><span>＋</span> New task</button>
            <div className="sidebar-empty"><span className="sidebar-empty-icon">◌</span><p>Your tasks will appear here.</p></div>
          </aside>
        )}
        <section className="main-column">
          <div className="top-actions">
            <button className="quiet-icon-button" aria-label="Toggle tasks" title="Tasks" onClick={() => setSidebarOpen((open) => !open)}>
              <span className="menu-glyph"><i /><i /><i /></span>
            </button>
            <span className="session-label">A quiet place to build</span>
            <button className="quiet-icon-button menu-button" aria-label="Menu" title="Menu">···</button>
          </div>

          <div className="conversation-area">
            {messages.length === 0 ? (
              <div className="welcome-state">
                <FacePlaceholder />
                <div className="welcome-copy">
                  <h1>What shall we make?</h1>
                  <p>Start with a thought, a question, or a small idea.</p>
                </div>
              </div>
            ) : (
              <div className="chat-content">
                <FacePlaceholder />
                <div className="message-list" aria-live="polite">
                  {messages.map((message) => (
                    <div className={`message-row ${message.role}`} key={message.id}>
                      <div className="message-bubble">{message.text}</div>
                    </div>
                  ))}
                  <div ref={chatEnd} />
                </div>
              </div>
            )}
          </div>

          <footer className="bottom-area">
            <div className="model-line"><span className="status-dot" />No model connected <span className="model-separator">·</span> Ready when you are</div>
            <form className="composer" onSubmit={sendMessage}>
              <textarea
                aria-label="Message"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage(event); } }}
                placeholder="Write a message…"
                rows={1}
              />
              <div className="composer-actions">
                <span className="composer-hint">Enter to send · Shift + Enter for a new line</span>
                <div className="composer-buttons">
                  <button type="button" className={`mic-button ${listening ? 'is-listening' : ''}`} aria-label="Microphone (not connected yet)" title="Voice input will be added in a later phase" onClick={() => setListening(false)}><MicIcon /></button>
                  <button type="submit" className="send-button" disabled={!draft.trim()} aria-label="Send message"><SendIcon /></button>
                </div>
              </div>
            </form>
            <div className="footer-note">Your space. Your pace.</div>
          </footer>
        </section>
      </div>
    </main>
  );
}

function MicIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3m-4 0h8" /></svg>; }
function SendIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-5 16-3-7-8-1Z" /><path d="m12 13 8-9" /></svg>; }

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
