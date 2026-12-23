import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { Lock, PhoneCall, ShieldAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';
import {
  createSignedChatMediaUrl,
  fetchCallHistory,
  fetchConversationMessages,
  fetchConversations,
  markConversationRead,
  removeRealtimeChannel,
  sendChatMessage,
  subscribeToConversation,
  subscribeToUserConversations,
  uploadChatDocument,
  uploadVoiceMessage,
} from '../lib/chatService';
import type {
  CallSessionRecord,
  ChatMessageRecord,
  ConversationRecord,
} from '../types/database';
import { filterConversations, mergeMessagesIdempotently } from '../utils/chatUtils';
import { AppLink } from '../components/ui/Button';
import { EmptyState } from '../components/ui/Feedback';
import { ConversationSidebar } from '../components/chat/ConversationSidebar';
import { MessageThreadPane } from '../components/chat/MessageThreadPane';

export function MessagesPage() {
  const { p7, currentSearch, navigate, pushToast } = useApp();
  const { user, configured } = useAuth();
  const { startCall, callBusy } = useCall();
  const userId = user?.id ?? null;

  const [sidebarTab, setSidebarTab] = useState<'chats' | 'history'>('chats');
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [callHistory, setCallHistory] = useState<CallSessionRecord[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('c');
  });
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [messageInput, setMessageInput] = useState('');
  const [showVoiceRecorder, setShowVoiceRecorder] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [peerTyping, setPeerTyping] = useState(false);
  const [loading, setLoading] = useState(false);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [schemaPending, setSchemaPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [mediaLinks, setMediaLinks] = useState<Record<string, string>>({});
  const [unreadBelowCount, setUnreadBelowCount] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const userConvsChanRef = useRef<RealtimeChannel | null>(null);
  const selectedConvIdRef = useRef<string | null>(selectedConvId);
  const typingTimeoutRef = useRef<number | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const forceScrollRef = useRef<boolean>(true);
  const prevMsgCountRef = useRef<number>(0);

  // Sync selectedConvId whenever ?c= changes (e.g., clicking a notification while already on /messages)
  useEffect(() => {
    const urlConvId = new URLSearchParams(currentSearch).get('c');
    setSelectedConvId((prev) => (prev === urlConvId ? prev : urlConvId));
  }, [currentSearch]);

  useEffect(() => {
    selectedConvIdRef.current = selectedConvId;
  }, [selectedConvId]);

  const selectConversation = useCallback(
    (convId: string | null) => {
      setSelectedConvId(convId);
      setShowInfo(false);
      setUnreadBelowCount(0);
      forceScrollRef.current = true;
      isNearBottomRef.current = true;
      navigate(convId ? `/messages?c=${encodeURIComponent(convId)}` : '/messages', {
        replace: true,
      });
    },
    [navigate]
  );

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const el = messagesScrollRef.current;
    if (el) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: reduceMotion ? 'auto' : behavior,
      });
    } else {
      messagesEndRef.current?.scrollIntoView({
        behavior: reduceMotion ? 'auto' : behavior,
        block: 'end',
      });
    }
    isNearBottomRef.current = true;
    setUnreadBelowCount(0);
  }, []);

  const handleMessagesScroll = useCallback(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 120;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) {
      setUnreadBelowCount(0);
    }
  }, []);

  const selectedConv = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) ?? null,
    [conversations, selectedConvId]
  );

  const filteredConvs = useMemo(
    () => filterConversations(conversations, searchQuery),
    [conversations, searchQuery]
  );

  const loadSidebar = useCallback(async () => {
    if (!userId || !configured) return;
    setLoading(true);
    const [convRes, histRes] = await Promise.all([
      fetchConversations(userId),
      fetchCallHistory(userId),
    ]);
    if (convRes.code === 'schema_pending' || histRes.code === 'schema_pending') {
      setSchemaPending(true);
      setConversations([]);
      setCallHistory([]);
    } else {
      setSchemaPending(false);
      if (convRes.ok && convRes.data) setConversations(convRes.data);
      if (histRes.ok && histRes.data) setCallHistory(histRes.data);
    }
    setLoading(false);
  }, [userId, configured]);

  useEffect(() => {
    if (!userId || !configured) return;
    void loadSidebar();

    removeRealtimeChannel(userConvsChanRef.current);
    userConvsChanRef.current = subscribeToUserConversations(userId, {
      onConversationUpdate: (updated) => {
        setConversations((prev) => {
          const exists = prev.some((c) => c.id === updated.id);
          if (!exists) {
            void loadSidebar();
            return prev;
          }
          return prev
            .map((c) =>
              c.id === updated.id
                ? {
                    ...c,
                    last_message_at: updated.last_message_at,
                    last_message_preview: updated.last_message_preview,
                    updated_at: updated.updated_at,
                  }
                : c
            )
            .sort((a, b) => {
              const am = Date.parse(a.last_message_at ?? a.created_at) || 0;
              const bm = Date.parse(b.last_message_at ?? b.created_at) || 0;
              return bm - am;
            });
        });
      },
      onNewMessage: (msg) => {
        if (msg.sender_id === userId || msg.message_type === 'call_event') return;
        setConversations((prev) => {
          const idx = prev.findIndex((c) => c.id === msg.conversation_id);
          if (idx === -1) return prev;
          const isOpen = selectedConvIdRef.current === msg.conversation_id;
          return prev.map((c) =>
            c.id === msg.conversation_id
              ? {
                  ...c,
                  unread_count: isOpen ? 0 : (c.unread_count ?? 0) + 1,
                }
              : c
          );
        });
      },
    });

    return () => {
      removeRealtimeChannel(userConvsChanRef.current);
      userConvsChanRef.current = null;
    };
  }, [userId, configured, loadSidebar]);

  // Load selected conversation messages + subscribe to Realtime channel
  useEffect(() => {
    if (!userId || !configured || !selectedConvId) {
      setMessages([]);
      setPeerTyping(false);
      return;
    }

    let cancelled = false;
    setMessagesLoading(true);
    setUnreadBelowCount(0);
    forceScrollRef.current = true;
    isNearBottomRef.current = true;
    prevMsgCountRef.current = 0;

    void fetchConversationMessages(selectedConvId).then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        setMessages(res.data);
        setConversations((prev) =>
          prev.map((c) => (c.id === selectedConvId ? { ...c, unread_count: 0 } : c))
        );
        void markConversationRead(selectedConvId, userId);
      }
      setMessagesLoading(false);
    });

    removeRealtimeChannel(channelRef.current);
    channelRef.current = subscribeToConversation(selectedConvId, userId, {
      onMessage: (msg) => {
        setMessages((prev) => mergeMessagesIdempotently(prev, [msg]));
        if (msg.sender_id === userId) {
          forceScrollRef.current = true;
        } else {
          void markConversationRead(selectedConvId, userId);
          if (!isNearBottomRef.current) {
            setUnreadBelowCount((c) => c + 1);
          }
        }
      },
      onMessageUpdate: (msg) => {
        setMessages((prev) => mergeMessagesIdempotently(prev, [msg]));
      },
      onTyping: ({ isTyping }) => {
        setPeerTyping(isTyping);
      },
      onPresenceSync: (ids) => {
        setOnlineUserIds(ids);
      },
    });

    return () => {
      cancelled = true;
      removeRealtimeChannel(channelRef.current);
      channelRef.current = null;
    };
  }, [userId, configured, selectedConvId]);

  useEffect(() => {
    const prevCount = prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;
    if (messages.length === 0) return;

    if (forceScrollRef.current) {
      forceScrollRef.current = false;
      requestAnimationFrame(() => scrollToBottom('auto'));
      return;
    }

    if (messages.length > prevCount && isNearBottomRef.current) {
      requestAnimationFrame(() => scrollToBottom('smooth'));
    }
  }, [messages.length, scrollToBottom]);

  const emitTyping = (isTyping: boolean) => {
    if (!channelRef.current || !user) return;
    void channelRef.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: { userId: user.id, isTyping },
    });
  };

  const handleInputChange = (val: string) => {
    setMessageInput(val);
    emitTyping(val.trim().length > 0);
    if (typingTimeoutRef.current !== null) {
      window.clearTimeout(typingTimeoutRef.current);
    }
    typingTimeoutRef.current = window.setTimeout(() => emitTyping(false), 2000);
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedConvId || !messageInput.trim() || sending) return;
    const body = messageInput.trim();
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setSending(true);
    setMessageInput('');
    emitTyping(false);

    const res = await sendChatMessage({
      conversationId: selectedConvId,
      messageType: 'text',
      body,
      clientTempId: tempId,
    });
    setSending(false);
    if (!res.ok || !res.data) {
      setMessageInput(body);
      pushToast({ title: res.error ?? 'Message failed to send.', tone: 'error' });
      return;
    }
    forceScrollRef.current = true;
    setMessages((prev) => mergeMessagesIdempotently(prev, [res.data!]));
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedConvId) return;
    setUploading(true);
    const res = await uploadChatDocument({ conversationId: selectedConvId, file });
    setUploading(false);
    if (!res.ok || !res.data) {
      pushToast({ title: res.error ?? 'Attachment upload failed.', tone: 'error' });
      return;
    }
    setMessages((prev) => mergeMessagesIdempotently(prev, [res.data!]));
  };

  const handleSendVoice = async (blob: Blob, durationSeconds: number) => {
    if (!selectedConvId) return;
    setUploading(true);
    const res = await uploadVoiceMessage({
      conversationId: selectedConvId,
      blob,
      durationSeconds,
    });
    setUploading(false);
    if (!res.ok || !res.data) {
      pushToast({ title: res.error ?? 'Voice upload failed.', tone: 'error' });
      return;
    }
    setShowVoiceRecorder(false);
    forceScrollRef.current = true;
    setMessages((prev) => mergeMessagesIdempotently(prev, [res.data!]));
  };

  const handleLoadMediaUrl = async (msg: ChatMessageRecord) => {
    if (!msg.attachment_path || mediaLinks[msg.id]) return;
    const res = await createSignedChatMediaUrl(msg.attachment_path);
    if (res.ok && res.data) {
      setMediaLinks((prev) => ({ ...prev, [msg.id]: res.data! }));
    } else {
      pushToast({ title: res.error ?? 'Unable to open private file.', tone: 'error' });
    }
  };

  const isPeerOnline = Boolean(
    selectedConv?.peer_user_id && onlineUserIds.includes(selectedConv.peer_user_id)
  );

  // Unauthenticated gate
  if (!user) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
          <header className="mb-6 rounded-2xl border border-brand-strong/20 bg-gradient-to-br from-brand-strong via-brand to-emergency p-6 text-on-brand shadow-[var(--cc-shadow-sm)]">
            <h1 className="font-display text-3xl font-bold tracking-tight text-on-brand sm:text-4xl">
              {p7.pageTitle}
            </h1>
            <p className="mt-2 max-w-2xl text-base text-on-brand/90">{p7.pageSubtitle}</p>
          </header>

          <section className="mb-6 flex flex-col gap-3 rounded-2xl border border-emergency/30 bg-emergency-soft p-4 shadow-[var(--cc-shadow-sm)] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-emergency" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-emergency">{p7.emergencyNoticeTitle}</h2>
                <p className="mt-0.5 text-sm text-ink">{p7.emergencyNoticeBody}</p>
              </div>
            </div>
            <AppLink to="/emergency" variant="emergency" size="sm">
              <PhoneCall className="h-4 w-4" aria-hidden="true" />
              {p7.emergencyCta}
            </AppLink>
          </section>

          <EmptyState
            icon={<Lock className="h-5 w-5" aria-hidden="true" />}
            title={p7.signInTitle}
            description={p7.signInBody}
            action={
              <div className="flex flex-wrap gap-3">
                <AppLink to="/signin" variant="primary" size="md">
                  {p7.signInCta}
                </AppLink>
                <AppLink to="/register" variant="outline" size="md">
                  {p7.registerCta}
                </AppLink>
              </div>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col overflow-hidden px-3 py-3 sm:px-6 sm:py-4 lg:px-8">
      {/* Compact Emergency Notice Strip */}
      <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-emergency/30 bg-emergency-soft px-3.5 py-2 text-xs sm:px-4 sm:text-sm">
        <span className="flex min-w-0 items-center gap-2 font-medium text-ink">
          <ShieldAlert className="h-4 w-4 shrink-0 text-emergency" aria-hidden="true" />
          <span className="truncate">{p7.emergencyNoticeTitle} · {p7.noRecordingNotice}</span>
        </span>
        <AppLink to="/emergency" className="shrink-0 font-semibold text-emergency hover:underline">
          {p7.emergencyCta}
        </AppLink>
      </div>

      {!configured && (
        <div className="mb-3 shrink-0 rounded-xl border border-border bg-surface-subtle p-3 text-sm text-ink-secondary">
          {p7.notConfiguredBody}
        </div>
      )}

      {schemaPending && (
        <div className="mb-3 shrink-0 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
          <h2 className="text-sm font-semibold text-ink">{p7.schemaPendingTitle}</h2>
          <p className="mt-1 text-sm text-ink-secondary">{p7.schemaPendingBody}</p>
        </div>
      )}

      {/* Main Split-Pane Workspace (viewport-locked, independently scrollable panes) */}
      <div className="grid min-h-0 min-w-0 flex-1 overflow-hidden rounded-2xl border border-border bg-surface shadow-[var(--cc-shadow-sm)] lg:grid-cols-[340px_1fr]">
        <ConversationSidebar
          sidebarTab={sidebarTab}
          selectedConvId={selectedConvId}
          searchQuery={searchQuery}
          loading={loading}
          filteredConvs={filteredConvs}
          callHistory={callHistory}
          onlineUserIds={onlineUserIds}
          currentUserId={user.id}
          onTabChange={setSidebarTab}
          onSearchQueryChange={setSearchQuery}
          onSelectConversation={selectConversation}
          onNavigateAppointment={(appointmentId) => navigate(`/appointments/${appointmentId}`)}
        />

        <MessageThreadPane
          selectedConvId={selectedConvId}
          selectedConv={selectedConv}
          currentUserId={user.id}
          isPeerOnline={isPeerOnline}
          peerTyping={peerTyping}
          callBusy={callBusy}
          schemaPending={schemaPending}
          showInfo={showInfo}
          messagesLoading={messagesLoading}
          messages={messages}
          mediaLinks={mediaLinks}
          unreadBelowCount={unreadBelowCount}
          showVoiceRecorder={showVoiceRecorder}
          uploading={uploading}
          sending={sending}
          messageInput={messageInput}
          messagesScrollRef={messagesScrollRef}
          messagesEndRef={messagesEndRef}
          fileInputRef={fileInputRef}
          onSelectConversation={selectConversation}
          onStartCall={(callType) => {
            if (!selectedConv) return;
            void startCall({
              conversationId: selectedConv.id,
              callType,
              peerLabel: selectedConv.peer_name ?? 'Consultation',
              peerAvatarUrl: selectedConv.peer_avatar_url,
              peerRole: selectedConv.peer_role,
              appointmentId: selectedConv.appointment_id,
            });
          }}
          onToggleInfo={() => setShowInfo((prev) => !prev)}
          onCloseInfo={() => setShowInfo(false)}
          onMessagesScroll={handleMessagesScroll}
          onScrollToBottom={scrollToBottom}
          onLoadMediaUrl={(msg) => void handleLoadMediaUrl(msg)}
          onSendVoice={handleSendVoice}
          onCancelVoiceRecorder={() => setShowVoiceRecorder(false)}
          onOpenVoiceRecorder={() => setShowVoiceRecorder(true)}
          onFileSelected={(e) => void handleFileSelected(e)}
          onInputChange={handleInputChange}
          onSendText={(e) => void handleSendText(e)}
        />
      </div>
    </div>
  );
}
