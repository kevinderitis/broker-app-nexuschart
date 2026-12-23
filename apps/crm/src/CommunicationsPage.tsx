import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import { useEffect, useRef, useState } from 'react';
import { api, getAccessToken } from './auth';

const API_ORIGIN = (import.meta.env.VITE_API_URL ?? import.meta.env.VITE_SOCKET_URL ?? 'https://api-nexus-j6in.onrender.com')
  .replace(/\/api\/v1\/?$/, '')
  .replace(/\/+$/, '');
const SOCKET_URL = import.meta.env.DEV ? `${window.location.origin}/chat` : `${API_ORIGIN}/chat`;

type Conversation = { id: string; customerId: string; customer: { id: string; email: string; firstName: string; lastName: string } | null; assignedTo: { id: string; email: string; firstName: string; lastName: string } | null; status: string; subject: string; lastMessageAt: string; createdAt: string; unreadCount: number; events: Array<{ type: string; at: string }>; };
type Message = { id: string; conversationId: string; senderId: string; senderRole: string; body: string; internal: boolean; createdAt: string; };

export default function CommunicationsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [assignedFilter, setAssignedFilter] = useState('');
  const [body, setBody] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [sending, setSending] = useState(false);
  const socketRef = useRef<Socket | null>(null);

  const conversations = useQuery({ queryKey: ['conversations', statusFilter, assignedFilter], queryFn: async () => (await api.get<Conversation[]>('/conversations', { params: { status: statusFilter || undefined, assigned: assignedFilter || undefined } })).data, refetchInterval: 15_000 });

  const [threadMessages, setThreadMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatMessagesRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);
  useEffect(() => {
    const el = chatMessagesRef.current;
    if (!el) return;
    requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
  }, [threadMessages]);

  useEffect(() => {
    if (!selectedId) { setThreadMessages([]); setHasMore(false); return; }
    api.get<Message[]>(`/conversations/${selectedId}/messages`, { params: { limit: 10 } }).then(({ data }) => {
      setThreadMessages(data);
      setHasMore(data.length === 10);
    }).catch(() => undefined);
  }, [selectedId]);

  // socket append
  // (handled in socket effect below)

  // WebSocket
  useEffect(() => {
    let socket: Socket | null = null;
    try {
      const token = getAccessToken();
      socket = io(SOCKET_URL, { auth: { token }, transports: ['websocket', 'polling'] });
      socketRef.current = socket;
      socket.on('message', (msg: Message) => {
        if (msg.conversationId === selectedIdRef.current) setThreadMessages((current) => current.some((m) => m.id === msg.id) ? current : [...current, msg]);
        queryClient.invalidateQueries({ queryKey: ['conversations'] });
        queryClient.invalidateQueries({ queryKey: ['chat-unread'] });
      });
      socket.on('notification', () => {
        queryClient.invalidateQueries({ queryKey: ['conversations'] });
        queryClient.invalidateQueries({ queryKey: ['chat-unread'] });
      });
    } catch {
      // ignore
    }
    return () => { socket?.disconnect(); socketRef.current = null; };
  }, [queryClient]);

  useEffect(() => {
    if (selectedId && socketRef.current) socketRef.current.emit('join', { conversationId: selectedId });
  }, [selectedId]);

  const selected = conversations.data?.find((c) => c.id === selectedId) ?? null;

  async function send() {
    if (!selectedId || !body.trim()) return;
    setSending(true);
    try {
      socketRef.current?.emit('join', { conversationId: selectedId });
      const msg = await api.post<Message>(`/conversations/${selectedId}/messages`, { body: body.trim(), internal: false });
      setThreadMessages((current) => current.some((m) => m.id === msg.data.id) ? current : [...current, msg.data]);
      setBody('');
    } catch {
      // ignore
    } finally {
      setSending(false);
    }
  }

  async function changeStatus(status: string) {
    if (!selectedId) return;
    await api.patch(`/conversations/${selectedId}/status`, { status });
    queryClient.invalidateQueries({ queryKey: ['conversations'] });
  }

  return (
    <div className="data-page chat-page">
      <div className="chat-layout">
        <section className="management-panel chat-sidebar">
          <div className="chat-search-row">
            <input type="text" placeholder="Search by name..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            <button className="chat-filter-btn" onClick={() => setShowFilters((v) => !v)} aria-label="Filters">⚙</button>
          </div>
          {showFilters && (
            <div className="chat-filter-popover">
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="">All statuses</option><option value="OPEN">Open</option><option value="PENDING">Pending</option><option value="CLOSED">Closed</option></select>
              <select value={assignedFilter} onChange={(e) => setAssignedFilter(e.target.value)}><option value="">All</option><option value="me">Assigned to me</option><option value="unassigned">Unassigned</option></select>
            </div>
          )}
          <div className="chat-list">
            {(conversations.data ?? []).filter((conv) => {
              if (!searchQuery.trim()) return true;
              const q = searchQuery.trim().toLowerCase();
              const name = conv.customer ? `${conv.customer.firstName} ${conv.customer.lastName} ${conv.customer.email}`.toLowerCase() : '';
              return name.includes(q) || (conv.subject || '').toLowerCase().includes(q);
            }).map((conv) => (
              <button key={conv.id} className={`chat-list-item ${selectedId === conv.id ? 'active' : ''}`} onClick={() => setSelectedId(conv.id)}>
                <strong>{conv.customer ? `${conv.customer.firstName} ${conv.customer.lastName}` : 'Customer'}</strong>
                <small>{conv.subject || 'No subject'} · {conv.status}{conv.unreadCount ? ` · ${conv.unreadCount} unread` : ''}</small>
                <small>{new Date(conv.lastMessageAt).toLocaleString('en-US')}</small>
              </button>
            ))}
            {!conversations.data?.length && <p className="empty-note">No conversations.</p>}
          </div>
        </section>
        <section className="management-panel chat-thread">
          {!selected ? <p className="empty-note">Select a conversation.</p> : (
            <>
              <div className="detail-header"><div><p className="eyebrow">CONVERSATION</p><h2>{selected.customer ? `${selected.customer.firstName} ${selected.customer.lastName}` : 'Customer'}</h2><p className="subtle">{selected.subject || 'No subject'} · {selected.status} · Assigned: {selected.assignedTo ? `${selected.assignedTo.firstName} ${selected.assignedTo.lastName}` : 'Unassigned'}</p></div>
                <div className="form-actions">
                  {selected.customer && <button className="secondary-button" onClick={() => navigate(`/customers/${selected.customer!.id}`)}>View profile</button>}
                  <button className="secondary-button" onClick={() => changeStatus(selected.status === 'CLOSED' ? 'OPEN' : 'CLOSED')}>{selected.status === 'CLOSED' ? 'Reopen' : 'Close'}</button>
                </div>
              </div>
              <div className="chat-messages" ref={chatMessagesRef}>
                <div ref={messagesEndRef} />
                {hasMore && <button className="secondary-button" disabled={loadingMore} onClick={async () => { if (!selectedId || !threadMessages.length) return; setLoadingMore(true); try { const before = threadMessages[0].createdAt; const { data } = await api.get<Message[]>(`/conversations/${selectedId}/messages`, { params: { limit: 10, before } }); setThreadMessages((prev) => [...data, ...prev]); setHasMore(data.length === 10); } finally { setLoadingMore(false); } }}>{loadingMore ? 'Loading…' : 'Load more'}</button>}
                {[
                  ...(selected.events ?? []).map((event) => ({ kind: 'event' as const, at: new Date(event.at).getTime(), event })),
                  ...threadMessages.map((message) => ({ kind: 'message' as const, at: new Date(message.createdAt).getTime(), message })),
                ].sort((a, b) => a.at - b.at).map((item) => item.kind === 'event' ? (
                  <div key={`${item.event.type}-${item.event.at}`} className={`chat-event ${item.event.type === 'CLOSED' ? 'closed' : 'reopened'}`}>
                    {item.event.type === 'CLOSED' ? 'Chat closed' : 'Chat reopened'} · {new Date(item.event.at).toLocaleString('en-US')}
                  </div>
                ) : (
                  <div key={item.message.id} className={`chat-message ${item.message.senderRole === 'CUSTOMER' ? 'from-customer' : 'from-staff'} ${item.message.internal ? 'internal' : ''}`}>
                    <div className="chat-meta">{item.message.senderRole}{item.message.internal ? ' · INTERNAL NOTE' : ''} · {new Date(item.message.createdAt).toLocaleString('en-US')}</div>
                    <div className="chat-body">{item.message.body}</div>
                  </div>
                ))}
                {!threadMessages.length && <p className="empty-note">No messages yet.</p>}
                <div ref={messagesEndRef} />
              </div>
              <div className="chat-composer">
                <div className="chat-input-row">
                  <textarea value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} placeholder="Type a message…" rows={1} />
                  <button className="chat-send-btn" disabled={sending || !body.trim()} onClick={() => void send()} aria-label="Send">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
