import {
  MessageSquare,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Search,
  Video,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { CallSessionRecord, ConversationRecord } from '../../types/database';
import { formatCallDuration } from '../../utils/chatUtils';
import { AppLink } from '../ui/Button';
import { LoadingState } from '../ui/Feedback';

interface ConversationSidebarProps {
  sidebarTab: 'chats' | 'history';
  selectedConvId: string | null;
  searchQuery: string;
  loading: boolean;
  filteredConvs: ConversationRecord[];
  callHistory: CallSessionRecord[];
  onlineUserIds: string[];
  currentUserId: string;
  onTabChange: (tab: 'chats' | 'history') => void;
  onSearchQueryChange: (val: string) => void;
  onSelectConversation: (convId: string | null) => void;
  onNavigateAppointment: (appointmentId: string) => void;
}

export function ConversationSidebar({
  sidebarTab,
  selectedConvId,
  searchQuery,
  loading,
  filteredConvs,
  callHistory,
  onlineUserIds,
  currentUserId,
  onTabChange,
  onSearchQueryChange,
  onSelectConversation,
  onNavigateAppointment,
}: ConversationSidebarProps) {
  const { p7 } = useApp();

  return (
    <aside
      className={`min-h-0 min-w-0 flex-col overflow-hidden border-b border-border lg:border-b-0 lg:border-r ${
        selectedConvId ? 'hidden lg:flex' : 'flex'
      }`}
    >
      <div className="shrink-0 border-b border-border p-4">
        <h1 className="font-display text-xl font-bold text-ink">{p7.navLabel}</h1>
        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-lg bg-surface-subtle p-1">
          <button
            type="button"
            onClick={() => onTabChange('chats')}
            className={`min-h-9 rounded-md text-xs font-semibold cursor-pointer ${
              sidebarTab === 'chats'
                ? 'bg-surface text-ink shadow-sm'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            {p7.tabs.chats}
          </button>
          <button
            type="button"
            onClick={() => onTabChange('history')}
            className={`min-h-9 rounded-md text-xs font-semibold cursor-pointer ${
              sidebarTab === 'history'
                ? 'bg-surface text-ink shadow-sm'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            {p7.tabs.history}
          </button>
        </div>

        {sidebarTab === 'chats' && (
          <label className="relative mt-3 block">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder={p7.sidebar.searchPlaceholder}
              className="w-full rounded-lg border border-border bg-canvas py-2 pl-9 pr-3 text-sm text-ink focus:border-brand focus:outline-none"
            />
          </label>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {loading ? (
          <div className="p-4">
            <LoadingState label="Loading..." />
          </div>
        ) : sidebarTab === 'chats' ? (
          filteredConvs.length === 0 ? (
            <div className="p-4 text-center">
              <MessageSquare className="mx-auto h-8 w-8 text-ink-muted" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-ink">{p7.sidebar.emptyChats}</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                {p7.sidebar.emptyChatsBody}
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <AppLink to="/doctors" variant="primary" size="sm">
                  {p7.sidebar.findDoctorsCta}
                </AppLink>
                <AppLink to="/appointments" variant="outline" size="sm">
                  {p7.sidebar.myAppointmentsCta}
                </AppLink>
              </div>
            </div>
          ) : (
            <ul className="space-y-1">
              {filteredConvs.map((conv) => {
                const active = conv.id === selectedConvId;
                const peerOnline = Boolean(
                  conv.peer_user_id && onlineUserIds.includes(conv.peer_user_id)
                );
                return (
                  <li key={conv.id}>
                    <button
                      type="button"
                      onClick={() => onSelectConversation(conv.id)}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left cursor-pointer cc-transition ${
                        active ? 'bg-brand-soft' : 'hover:bg-surface-subtle'
                      }`}
                    >
                      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal-soft text-sm font-bold text-teal">
                        {conv.peer_avatar_url && conv.peer_avatar_url.startsWith('https://') ? (
                          <img
                            src={conv.peer_avatar_url}
                            alt={conv.peer_name ?? 'Participant'}
                            className="h-11 w-11 rounded-full object-cover"
                          />
                        ) : (
                          (conv.peer_name ?? 'C').slice(0, 1).toUpperCase()
                        )}
                        <span
                          aria-hidden="true"
                          className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-surface ${
                            peerOnline ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-ink">
                            {conv.peer_name}
                          </span>
                          {(conv.unread_count ?? 0) > 0 && (
                            <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-on-brand tabular-nums">
                              {(conv.unread_count ?? 0) > 99 ? '99+' : conv.unread_count}
                            </span>
                          )}
                        </div>
                        <p className="truncate text-xs text-ink-muted">
                          {conv.last_message_preview ??
                            (conv.appointment_id ? p7.chat.appointmentLinked : p7.chat.directChat)}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : callHistory.length === 0 ? (
          <p className="p-4 text-center text-sm text-ink-muted">{p7.history.empty}</p>
        ) : (
          <ul className="space-y-2 p-2">
            {callHistory.map((item) => {
              const isMissed = item.status === 'missed' || item.status === 'declined';
              const isOutgoing = item.initiated_by === currentUserId;
              return (
                <li
                  key={item.id}
                  className="rounded-xl border border-border bg-surface-subtle p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-ink">
                      {item.call_type === 'video' ? (
                        <Video
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isMissed ? 'text-emergency' : isOutgoing ? 'text-brand' : 'text-teal'
                          }`}
                          aria-hidden="true"
                        />
                      ) : isMissed ? (
                        <PhoneMissed className="h-3.5 w-3.5 shrink-0 text-emergency" aria-hidden="true" />
                      ) : isOutgoing ? (
                        <PhoneOutgoing className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                      ) : (
                        <PhoneIncoming className="h-3.5 w-3.5 shrink-0 text-teal" aria-hidden="true" />
                      )}
                      <span className="truncate">
                        {item.peer_name ??
                          (item.call_type === 'video'
                            ? p7.history.videoLabel
                            : p7.history.audioLabel)}
                      </span>
                    </span>
                    <span className="shrink-0 capitalize text-ink-muted">{item.status}</span>
                  </div>
                  <p className="mt-1 text-ink-muted">
                    {item.call_type === 'video' ? p7.history.videoLabel : p7.history.audioLabel} ·{' '}
                    {p7.history.durationLabel}: {formatCallDuration(item.duration_seconds)}
                  </p>
                  <p className="mt-0.5 text-ink-muted">
                    {new Date(item.started_at).toLocaleString()}
                  </p>
                  {item.appointment_id && (
                    <button
                      type="button"
                      onClick={() => onNavigateAppointment(item.appointment_id!)}
                      className="mt-1 font-medium text-brand hover:underline cursor-pointer"
                    >
                      {p7.history.appointmentBadge}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
