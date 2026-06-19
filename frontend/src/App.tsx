import React, { useState, useEffect, useRef } from 'react';
import { supabase, isSupabaseConfigured } from './supabase';
import { 
  Mail, 
  MessageSquare, 
  Newspaper, 
  RefreshCw, 
  Send, 
  Plus, 
  LogOut, 
  CheckCircle, 
  ChevronDown, 
  ChevronUp, 
  User, 
  BookOpen
} from 'lucide-react';
import './App.css';

const API_BASE = 'http://localhost:5000/api';

interface Thread {
  id: string;
  subject: string;
  summary: string;
  updated_at: string;
}

interface Message {
  id: string;
  subject: string;
  from_address: string;
  to_address: string;
  date: string;
  body: string;
  snippet: string;
  category: string;
  summary: string;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  sources?: {
    id: string;
    thread_id: string;
    subject: string;
    from: string;
    date: string;
    category: string;
  }[];
}

export default function App() {
  // Render configuration setup wizard if Supabase keys are not set in the .env file
  if (!isSupabaseConfigured) {
    return (
      <div className="auth-container">
        <div className="auth-box glass-card" style={{ maxWidth: '520px', padding: '40px' }}>
          <div className="auth-logo">Gmail Intelligence</div>
          <div className="auth-subtitle">🔧 Configuration Setup Required</div>
          
          <div style={{ textAlign: 'left', marginTop: '20px', fontSize: '13px', lineHeight: '1.6' }}>
            <p style={{ marginBottom: '12px', color: 'var(--text-secondary)' }}>
              To start using the platform, you must configure your Supabase connection keys in the frontend project.
            </p>
            
            <div style={{ background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.2)', padding: '12px', borderRadius: '8px', marginBottom: '20px', color: '#f87171' }}>
              <strong>Error:</strong> <code>VITE_SUPABASE_URL</code> or <code>VITE_SUPABASE_ANON_KEY</code> is missing from <code>frontend/.env</code>.
            </div>
            
            <p style={{ fontWeight: '600', marginBottom: '6px' }}>Instructions:</p>
            <ol style={{ marginLeft: '20px', color: 'var(--text-secondary)', marginBottom: '20px' }}>
              <li>Create a <code>.env</code> file in the <code>frontend/</code> directory.</li>
              <li>Add the following lines, substituting your actual Supabase details:
                <pre style={{ background: 'rgba(0, 0, 0, 0.3)', padding: '8px', borderRadius: '4px', marginTop: '6px', fontSize: '11px', overflowX: 'auto', fontFamily: 'monospace', color: 'var(--text-primary)' }}>
{`VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
VITE_API_BASE=http://localhost:5000/api`}
                </pre>
              </li>
              <li>Save the file and refresh this page.</li>
            </ol>
          </div>
          
          <button className="btn btn-primary" onClick={() => window.location.reload()}>
            Refresh Page
          </button>
        </div>
      </div>
    );
  }

  // Authentication & Profile States
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState('');
  
  // Gmail Status States
  const [isLinked, setIsLinked] = useState(false);
  const [linkedEmail, setLinkedEmail] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  
  // Navigation
  const [activeTab, setActiveTab] = useState<'threads' | 'chat' | 'digest' | 'compose'>('threads');
  
  // Thread View States
  const [threads, setThreads] = useState<Thread[]>([]);
  const [filteredThreads, setFilteredThreads] = useState<Thread[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [threadDetail, setThreadDetail] = useState<{ thread: Thread; messages: Message[] } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  
  // Reply Drafting States
  const [replyPrompt, setReplyPrompt] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [isDraftingReply, setIsDraftingReply] = useState(false);
  const [isSendingReply, setIsSendingReply] = useState(false);
  
  // Compose New States
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composePrompt, setComposePrompt] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [isDraftingNew, setIsDraftingNew] = useState(false);
  const [isSendingNew, setIsSendingNew] = useState(false);
  
  // AI Chat States
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [expandedSources, setExpandedSources] = useState<Record<number, boolean>>({});
  
  // Newsletter Digest States
  const [digest, setDigest] = useState<string | null>(null);
  const [isDigestLoading, setIsDigestLoading] = useState(false);
  
  // Syncing States
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState('');

  const chatBottomRef = useRef<HTMLDivElement>(null);

  // 1. Initial Load: Check local session and URL params
  useEffect(() => {
    const savedId = localStorage.getItem('gmail_intel_userId');
    const savedEmail = localStorage.getItem('gmail_intel_userEmail');
    
    if (savedId && savedEmail) {
      setUserId(savedId);
      setUserEmail(savedEmail);
    }

    // Check query params for OAuth redirection callback
    const params = new URLSearchParams(window.location.search);
    const authSuccess = params.get('auth_success');
    const email = params.get('linked_email');
    
    if (authSuccess === 'true' && email) {
      setLinkedEmail(email);
      setIsLinked(true);
      
      // Clean query params from URL
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  // 2. Load Gmail OAuth Connection Status
  useEffect(() => {
    if (!userId) return;
    
    const checkConnection = async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/status?userId=${userId}`);
        const data = await res.json();
        setIsLinked(data.connected);
        
        // Fetch profile detail to get last sync time
        const { data: profile } = await supabase
          .from('profiles')
          .select('email, last_sync_time')
          .eq('id', userId)
          .single();
          
        if (profile) {
          setLastSyncTime(profile.last_sync_time);
          if (data.connected && !linkedEmail) {
            setLinkedEmail(profile.email);
          }
        }
      } catch (err) {
        console.error('Failed to check OAuth connection status:', err);
      }
    };
    
    checkConnection();
  }, [userId, linkedEmail]);

  // 3. Load Threads when active tab is threads
  useEffect(() => {
    if (!userId || activeTab !== 'threads') return;
    fetchThreads();
  }, [userId, activeTab]);

  // Scroll to bottom of chat
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const fetchThreads = async () => {
    try {
      const res = await fetch(`${API_BASE}/threads?userId=${userId}`);
      const data = await res.json();
      setThreads(data);
      setFilteredThreads(data);
    } catch (err) {
      console.error('Failed to fetch threads:', err);
    }
  };

  // 4. Handle Thread Selection
  const selectThread = async (threadId: string) => {
    setSelectedThreadId(threadId);
    setThreadDetail(null); // loading
    setReplyPrompt('');
    setReplyBody('');
    
    try {
      const res = await fetch(`${API_BASE}/threads/${threadId}?userId=${userId}`);
      const data = await res.json();
      setThreadDetail(data);
    } catch (err) {
      console.error('Failed to fetch thread detail:', err);
    }
  };

  // Search Filter
  useEffect(() => {
    if (!searchQuery) {
      setFilteredThreads(threads);
      return;
    }
    const filtered = threads.filter(t => 
      t.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.summary?.toLowerCase().includes(searchQuery.toLowerCase())
    );
    setFilteredThreads(filtered);
  }, [searchQuery, threads]);

  // 5. OAuth: Redirect to Google
  const connectGmail = async () => {
    if (!userId) return;
    try {
      const res = await fetch(`${API_BASE}/auth/url?userId=${userId}`);
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      }
    } catch (err) {
      alert('Failed to initialize Google Auth Redirect');
    }
  };

  // 6. Manual Sync Trigger
  const triggerSync = async () => {
    if (!userId) return;
    setIsSyncing(true);
    setSyncStatusMsg('Connecting to Gmail...');
    
    try {
      const res = await fetch(`${API_BASE}/sync/trigger`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, maxEmails: 5 })
      });
      const data = await res.json();
      if (data.success) {
        setSyncStatusMsg(`Successfully synced ${data.synced} new emails.`);
        setLastSyncTime(new Date().toISOString());
        fetchThreads();
      } else {
        setSyncStatusMsg(`Sync Failed: ${data.error}`);
      }
    } catch (err: any) {
      setSyncStatusMsg(`Sync Error: ${err.message}`);
    } finally {
      setTimeout(() => {
        setIsSyncing(false);
        setSyncStatusMsg('');
      }, 4000);
    }
  };

  // 7. AI Reply Drafting
  const draftReply = async () => {
    if (!selectedThreadId || !replyPrompt) return;
    setIsDraftingReply(true);
    try {
      const res = await fetch(`${API_BASE}/threads/${selectedThreadId}/draft-reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, prompt: replyPrompt })
      });
      const data = await res.json();
      if (data.draft) {
        setReplyBody(data.draft);
      } else {
        alert(data.error || 'Failed to generate reply draft.');
      }
    } catch (err) {
      alert('Error generating reply draft.');
    } finally {
      setIsDraftingReply(false);
    }
  };

  // Send Thread Reply
  const sendReply = async () => {
    if (!selectedThreadId || !replyBody) return;
    setIsSendingReply(true);
    try {
      const res = await fetch(`${API_BASE}/threads/${selectedThreadId}/send-reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, replyText: replyBody })
      });
      const data = await res.json();
      if (data.success) {
        alert('Reply sent successfully!');
        setReplyBody('');
        setReplyPrompt('');
        // Reload thread detail to pull the sent reply (needs a quick sync usually, or just reload local detail)
        selectThread(selectedThreadId);
      } else {
        alert(data.error || 'Failed to send reply.');
      }
    } catch (err) {
      alert('Error sending reply.');
    } finally {
      setIsSendingReply(false);
    }
  };

  // 8. AI Compose New Email Drafting
  const draftNewEmail = async () => {
    if (!composePrompt) return;
    setIsDraftingNew(true);
    try {
      const res = await fetch(`${API_BASE}/emails/compose-draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, prompt: composePrompt })
      });
      const data = await res.json();
      if (data.draft) {
        setComposeBody(data.draft);
      } else {
        alert(data.error || 'Failed to generate draft.');
      }
    } catch (err) {
      alert('Error generating email draft.');
    } finally {
      setIsDraftingNew(false);
    }
  };

  // Send New Email
  const sendNewEmail = async () => {
    if (!composeTo || !composeSubject || !composeBody) {
      alert('Recipient, Subject, and Email Body are required to send.');
      return;
    }
    setIsSendingNew(true);
    try {
      const res = await fetch(`${API_BASE}/emails/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          to: composeTo,
          subject: composeSubject,
          body: composeBody
        })
      });
      const data = await res.json();
      if (data.success) {
        alert('Email sent successfully!');
        setComposeTo('');
        setComposeSubject('');
        setComposePrompt('');
        setComposeBody('');
        setActiveTab('threads');
      } else {
        alert(data.error || 'Failed to send email.');
      }
    } catch (err) {
      alert('Error sending email.');
    } finally {
      setIsSendingNew(false);
    }
  };

  // 9. AI Chat Assistant agent
  const sendChatMessage = async () => {
    if (!chatInput.trim()) return;
    
    const userMessage = chatInput;
    setChatMessages(prev => [...prev, { role: 'user', content: userMessage }]);
    setChatInput('');
    setIsChatLoading(true);

    try {
      // Package last 6 messages as conversation context history
      const historyContext = chatMessages.slice(-6).map(m => ({
        role: m.role,
        content: m.content
      }));

      const res = await fetch(`${API_BASE}/chat/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          query: userMessage,
          history: historyContext
        })
      });
      const data = await res.json();
      
      setChatMessages(prev => [...prev, {
        role: 'assistant',
        content: data.answer,
        sources: data.sources || []
      }]);
    } catch (err) {
      setChatMessages(prev => [...prev, {
        role: 'assistant',
        content: 'Sorry, I encountered an error searching your inbox.'
      }]);
    } finally {
      setIsChatLoading(false);
    }
  };

  // 10. Newsletter Digest Generator
  const generateNewsletterDigest = async () => {
    setIsDigestLoading(true);
    setDigest(null);
    try {
      const res = await fetch(`${API_BASE}/emails/newsletter-digest?userId=${userId}`);
      const data = await res.json();
      setDigest(data.digest);
    } catch (err) {
      setDigest('Error generating newsletter digest.');
    } finally {
      setIsDigestLoading(false);
    }
  };

  // Login handler
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) return;

    try {
      // Find or create profile in DB
      let { data: profile, error } = await supabase
        .from('profiles')
        .select('id')
        .eq('email', emailInput.trim())
        .maybeSingle();

      if (error && error.code !== 'PGRST116') {
        throw error;
      }

      let activeId = profile?.id;

      if (!activeId) {
        activeId = crypto.randomUUID();
        const { error: insertError } = await supabase
          .from('profiles')
          .insert({ id: activeId, email: emailInput.trim() });
          
        if (insertError) throw insertError;
      }

      setUserId(activeId);
      setUserEmail(emailInput.trim());
      localStorage.setItem('gmail_intel_userId', activeId);
      localStorage.setItem('gmail_intel_userEmail', emailInput.trim());
    } catch (err: any) {
      alert(`Login Failed: ${err.message}`);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('gmail_intel_userId');
    localStorage.removeItem('gmail_intel_userEmail');
    setUserId(null);
    setUserEmail(null);
    setIsLinked(false);
    setLinkedEmail(null);
    setThreads([]);
    setThreadDetail(null);
    setChatMessages([]);
  };

  // Helper formatting for categories
  const getCategoryClass = (category: string) => {
    if (!category) return 'category-work-professional';
    return 'category-' + category.toLowerCase().replace(/ \/ /g, '-').replace(/ /g, '-');
  };

  // Simple local render of markdown headings in responses
  const renderMarkdown = (text: string) => {
    if (!text) return '';
    return text.split('\n').map((line, i) => {
      if (line.startsWith('### ')) {
        return <h3 key={i}>{line.replace('### ', '')}</h3>;
      }
      if (line.startsWith('- ')) {
        return <li key={i}>{line.replace('- ', '')}</li>;
      }
      return <p key={i}>{line}</p>;
    });
  };

  // Render Login Panel
  if (!userId) {
    return (
      <div className="auth-container">
        <div className="auth-box glass-card">
          <div className="auth-logo">Gmail Intelligence</div>
          <div className="auth-subtitle">AI-Driven Gmail Automation & RAG Agent</div>
          <form className="auth-form" onSubmit={handleLogin}>
            <div className="form-group">
              <label htmlFor="email">Email Address</label>
              <input 
                id="email"
                type="email" 
                placeholder="you@example.com" 
                value={emailInput} 
                onChange={(e) => setEmailInput(e.target.value)}
                required
              />
            </div>
            <button className="btn btn-primary" type="submit">Get Started</button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      {/* Sidebar Navigation */}
      <aside className="sidebar">
        <div>
          <div className="logo-section">
            <div className="logo-text">Gmail Intel</div>
          </div>
          
          <nav className="nav-links">
            <div 
              className={`nav-item ${activeTab === 'threads' ? 'active' : ''}`}
              onClick={() => setActiveTab('threads')}
            >
              <Mail size={18} />
              <span>Inbox Threads</span>
            </div>
            <div 
              className={`nav-item ${activeTab === 'chat' ? 'active' : ''}`}
              onClick={() => setActiveTab('chat')}
            >
              <MessageSquare size={18} />
              <span>AI Chat Assistant</span>
            </div>
            <div 
              className={`nav-item ${activeTab === 'digest' ? 'active' : ''}`}
              onClick={() => setActiveTab('digest')}
            >
              <Newspaper size={18} />
              <span>Newsletter Digest</span>
            </div>
            <div 
              className={`nav-item ${activeTab === 'compose' ? 'active' : ''}`}
              onClick={() => setActiveTab('compose')}
            >
              <Plus size={18} />
              <span>Compose Email</span>
            </div>
          </nav>
        </div>

        <div className="user-profile-section">
          <div className="user-email-text" title={userEmail || ''}>
            <User size={12} style={{ marginRight: 6 }} />
            {userEmail}
          </div>
          <button className="btn btn-secondary btn-danger" style={{ width: '100%', padding: '6px' }} onClick={handleLogout}>
            <LogOut size={14} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Panel */}
      <main className="main-panel">
        {/* Header */}
        <header className="panel-header">
          <div>
            <span className="panel-title">
              {activeTab === 'threads' && 'Inbox Threads'}
              {activeTab === 'chat' && 'AI Knowledge Agent'}
              {activeTab === 'digest' && 'Newsletter Curation'}
              {activeTab === 'compose' && 'Compose Message'}
            </span>
          </div>

          <div className="panel-actions">
            {!isLinked ? (
              <button className="btn btn-primary" onClick={connectGmail}>
                <RefreshCw size={14} />
                <span>Link Gmail OAuth</span>
              </button>
            ) : (
              <div className="panel-actions">
                <div className="sync-status-indicator">
                  <CheckCircle size={14} style={{ color: '#34d399' }} />
                  <span>Linked: {linkedEmail}</span>
                  {lastSyncTime && (
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      (Synced: {new Date(lastSyncTime).toLocaleTimeString()})
                    </span>
                  )}
                </div>
                <button 
                  className="btn btn-secondary" 
                  onClick={triggerSync}
                  disabled={isSyncing}
                >
                  <RefreshCw size={14} className={isSyncing ? 'loading-shimmer' : ''} />
                  <span>{isSyncing ? 'Syncing...' : 'Sync Inbox'}</span>
                </button>
              </div>
            )}
          </div>
        </header>

        {syncStatusMsg && (
          <div style={{ background: 'var(--primary)', padding: '8px 32px', fontSize: '12px', textAlign: 'center' }}>
            {syncStatusMsg}
          </div>
        )}

        {/* Tab Contents */}
        <div className={`panel-content ${activeTab === 'chat' || activeTab === 'threads' ? 'no-scroll' : ''}`}>
          {/* Threads View */}
          {activeTab === 'threads' && (
            <div className="threads-layout">
              <div className="threads-sidebar">
                <div className="search-box">
                  <input 
                    type="text" 
                    placeholder="Search threads..." 
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{ width: '100%' }}
                  />
                </div>
                
                <div className="threads-list">
                  {filteredThreads.length === 0 ? (
                    <div style={{ color: 'var(--text-muted)', textAlign: 'center', marginTop: 24 }}>No threads found.</div>
                  ) : (
                    filteredThreads.map(t => (
                      <div 
                        key={t.id}
                        className={`thread-item ${selectedThreadId === t.id ? 'selected' : ''}`}
                        onClick={() => selectThread(t.id)}
                      >
                        <div className="thread-meta">
                          <span className="thread-date">{new Date(t.updated_at).toLocaleDateString()}</span>
                        </div>
                        <div className="thread-subject">{t.subject}</div>
                        <div className="thread-snippet">{t.summary || 'Click to load conversation details and summary.'}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Thread Inspector Detail */}
              <div className="thread-detail-container glass-card">
                {!selectedThreadId ? (
                  <div className="thread-detail-empty">
                    <Mail size={48} />
                    <span>Select an email thread from the list to view history and summaries.</span>
                  </div>
                ) : !threadDetail ? (
                  <div className="thread-detail-empty">
                    <RefreshCw size={32} className="loading-shimmer" />
                    <span>Loading conversation history...</span>
                  </div>
                ) : (
                  <>
                    <div className="thread-detail-header">
                      <div className="thread-header-info">
                        <div className="thread-subject-title">{threadDetail.thread.subject}</div>
                        <div style={{ display: 'flex', gap: 12 }}>
                          {threadDetail.messages.length > 0 && (
                            <span className={`category-badge ${getCategoryClass(threadDetail.messages[0].category)}`}>
                              {threadDetail.messages[0].category || 'Unclassified'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {threadDetail.thread.summary && (
                      <div className="thread-detail-summary-card">
                        <div className="thread-summary-title">Thread-Level AI Summary</div>
                        <div className="thread-summary-text">{threadDetail.thread.summary}</div>
                      </div>
                    )}

                    <div className="thread-messages-list">
                      {threadDetail.messages.map((msg) => (
                        <div key={msg.id} className="message-card">
                          <div className="message-card-header">
                            <span className="message-from">From: {msg.from_address}</span>
                            <span className="message-date">{new Date(msg.date).toLocaleString()}</span>
                          </div>
                          {msg.summary && (
                            <div className="message-card-summary">
                              <strong>AI Summary:</strong> {msg.summary}
                            </div>
                          )}
                          <div className="message-card-body">{msg.body}</div>
                        </div>
                      ))}
                    </div>

                    {/* Inline Context-Aware Reply box */}
                    <div className="thread-reply-section">
                      <div className="reply-draft-generator">
                        <input 
                          type="text" 
                          placeholder="Reply instructions (e.g. 'Accept the meeting for tomorrow at 2pm')"
                          value={replyPrompt}
                          onChange={(e) => setReplyPrompt(e.target.value)}
                        />
                        <button 
                          className="btn btn-secondary" 
                          onClick={draftReply}
                          disabled={isDraftingReply || !replyPrompt}
                        >
                          {isDraftingReply ? 'Drafting...' : 'AI Draft'}
                        </button>
                      </div>
                      
                      {replyBody && (
                        <>
                          <textarea
                            className="reply-editor-textarea"
                            value={replyBody}
                            onChange={(e) => setReplyBody(e.target.value)}
                            placeholder="Edit the drafted reply..."
                          />
                          <div className="reply-action-row">
                            <button className="btn btn-secondary" onClick={() => setReplyBody('')}>Discard</button>
                            <button 
                              className="btn btn-primary" 
                              onClick={sendReply}
                              disabled={isSendingReply}
                            >
                              <Send size={14} />
                              <span>{isSendingReply ? 'Sending...' : 'Send Reply'}</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* AI Chat Agent */}
          {activeTab === 'chat' && (
            <div className="chat-container">
              <div className="chat-history-box">
                {chatMessages.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', textAlign: 'center', marginTop: 80 }}>
                    <MessageSquare size={48} style={{ marginBottom: 12 }} />
                    <p style={{ fontWeight: 500, color: 'var(--text-primary)' }}>Your Email Knowledge Base Assistant</p>
                    <p style={{ fontSize: '13px', maxWidth: '400px', margin: '8px auto 0' }}>
                      Ask questions referencing your synced emails. The assistant has read them and will formulate answers with source attributions.
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 24, fontSize: '12px', color: 'var(--text-secondary)' }}>
                      <span>💡 Try: "Summarize data migration discussions"</span>
                      <span>💡 Try: "Which companies rejected my applications?"</span>
                    </div>
                  </div>
                ) : (
                  chatMessages.map((msg, i) => (
                    <div key={i} className={`chat-bubble ${msg.role}`}>
                      <div className="markdown-body">
                        {renderMarkdown(msg.content)}
                      </div>
                      
                      {msg.role === 'assistant' && msg.sources && msg.sources.length > 0 && (
                        <div className="chat-sources-container">
                          <div 
                            className="sources-toggle"
                            onClick={() => setExpandedSources(prev => ({ ...prev, [i]: !prev[i] }))}
                          >
                            <span>Sources ({msg.sources.length})</span>
                            {expandedSources[i] ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          </div>
                          
                          {expandedSources[i] && (
                            <div className="sources-list">
                              {msg.sources.map((s, idx) => (
                                <div key={idx} className="source-item" onClick={() => selectThread(s.thread_id)}>
                                  <div className="source-item-title" title={s.subject}>
                                    <strong>{s.from.split(' <')[0]}</strong>: {s.subject}
                                  </div>
                                  <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                                    {new Date(s.date).toLocaleDateString()}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
                {isChatLoading && (
                  <div className="chat-bubble assistant" style={{ fontStyle: 'italic', color: 'var(--text-secondary)' }}>
                    Searching email indexes and formulating response...
                  </div>
                )}
                <div ref={chatBottomRef} />
              </div>

              <div className="chat-input-area">
                <textarea 
                  placeholder="Ask a question about your emails..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendChatMessage();
                    }
                  }}
                />
                <button 
                  className="btn btn-primary chat-send-btn" 
                  onClick={sendChatMessage}
                  disabled={isChatLoading || !chatInput.trim()}
                >
                  <Send size={18} />
                </button>
              </div>
            </div>
          )}

          {/* Newsletter Digest */}
          {activeTab === 'digest' && (
            <div className="newsletter-digest-box">
              <div style={{ textAlign: 'center', marginBottom: 24 }}>
                <p style={{ color: 'var(--text-secondary)', fontSize: '14px', marginBottom: 16 }}>
                  Extracts all emails classified as **Newsletters** from the past 4 days, aggregates the stories, and uses semantic similarity to remove duplicate coverages.
                </p>
                <button 
                  className="btn btn-primary" 
                  onClick={generateNewsletterDigest}
                  disabled={isDigestLoading}
                >
                  <BookOpen size={16} />
                  <span>{isDigestLoading ? 'Curation in progress...' : 'Generate 4-Day Digest'}</span>
                </button>
              </div>

              {isDigestLoading && (
                <div style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '40px 0' }}>
                  <RefreshCw size={32} className="loading-shimmer" style={{ marginBottom: 16 }} />
                  <p>Running semantic comparison and article extraction across newsletters...</p>
                </div>
              )}

              {digest && (
                <div className="glass-card" style={{ padding: '24px 32px' }}>
                  <div className="markdown-body">
                    {renderMarkdown(digest)}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Compose New Email */}
          {activeTab === 'compose' && (
            <div className="compose-container glass-card" style={{ padding: '32px' }}>
              <div className="form-group" style={{ marginBottom: 16 }}>
                <label>To (Recipient Email)</label>
                <input 
                  type="email" 
                  placeholder="recipient@example.com"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 16 }}>
                <label>Subject</label>
                <input 
                  type="text" 
                  placeholder="Email Subject"
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 16 }}>
                <label>Prompt for AI Draft</label>
                <div style={{ display: 'flex', gap: 12 }}>
                  <input 
                    type="text" 
                    placeholder="Short description (e.g. 'Politely ask product team about the delay on Q3 release')"
                    value={composePrompt}
                    onChange={(e) => setComposePrompt(e.target.value)}
                    style={{ flexGrow: 1 }}
                  />
                  <button 
                    className="btn btn-secondary" 
                    onClick={draftNewEmail}
                    disabled={isDraftingNew || !composePrompt}
                  >
                    {isDraftingNew ? 'Drafting...' : 'AI Draft'}
                  </button>
                </div>
              </div>

              {composeBody && (
                <div className="form-group" style={{ marginTop: 16 }}>
                  <label>Email Body</label>
                  <textarea
                    className="reply-editor-textarea"
                    style={{ minHeight: '200px' }}
                    value={composeBody}
                    onChange={(e) => setComposeBody(e.target.value)}
                  />
                  <div className="reply-action-row" style={{ marginTop: 16 }}>
                    <button className="btn btn-secondary" onClick={() => setComposeBody('')}>Clear</button>
                    <button 
                      className="btn btn-primary" 
                      onClick={sendNewEmail}
                      disabled={isSendingNew}
                    >
                      <Send size={14} />
                      <span>{isSendingNew ? 'Sending...' : 'Send Email'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
