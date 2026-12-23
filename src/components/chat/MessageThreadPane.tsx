import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  Check,
  CheckCheck,
  ExternalLink,
  FileText,
  Info,
  MessageSquare,
  Mic,
  Paperclip,
  Phone,
  Send,
  Video,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { ChatMessageRecord, ConversationRecord } from '../../types/database';
import { formatVoiceDuration } from '../../utils/chatUtils';
import { AppLink, Button } from '../ui/Button';
import { LoadingState } from '../ui/Feedback';
import { VoiceRecorder } from './VoiceRecorder';

interface MessageThreadPaneProps {
  selectedConvId: string | null;
  selectedConv: ConversationRecord | null;
  currentUserId: string;
  isPeerOnline: boolean;
  peerTyping: boolean;
  callBusy: boolean;
  schemaPending: boolean;
  showInfo: boolean;
  messagesLoading: boolean;
  messages: ChatMessageRecord[];
  mediaLinks: Record<string, string>;
  unreadBelowCount: number;
  showVoiceRecorder: boolean;
  uploading: boolean;
  sending: boolean;
  messageInput: string;
  messagesScrollRef: React.RefObject<HTMLDivElement | null>;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onSelectConversation: (convId: string | null) => void;
  onStartCall: (callType: 'audio' | 'video') => void;
  onToggleInfo: () => void;
  onCloseInfo: () => void;
  onMessagesScroll: () => void;
  onScrollToBottom: (behavior?: ScrollBehavior) => void;
  onLoadMediaUrl: (msg: ChatMessageRecord) => void;
  onSendVoice: (blob: Blob, durationSeconds: number) => Promise<void>;
  onCancelVoiceRecorder: () => void;
  onOpenVoiceRecorder: () => void;
  onFileSelected: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onInputChange: (val: string) => void;
  onInputBlur?: () => void;
  onSendText: (e: React.FormEvent) => void;
}

export function MessageThreadPane({
  selectedConvId,
  selectedConv,
  currentUserId,
  isPeerOnline,
  peerTyping,
  callBusy,
  schemaPending,
  showInfo,
  messagesLoading,
  messages,
  mediaLinks,
  unreadBelowCount,
  showVoiceRecorder,
  uploading,
  sending,
  messageInput,
  messagesScrollRef,
  messagesEndRef,
  fileInputRef,
  onSelectConversation,
  onStartCall,
  onToggleInfo,
  onCloseInfo,
  onMessagesScroll,
  onScrollToBottom,
  onLoadMediaUrl,
  onSendVoice,
  onCancelVoiceRecorder,
  onOpenVoiceRecorder,
  onFileSelected,
  onInputChange,
  onInputBlur,
  onSendText,
}: MessageThreadPaneProps) {
  const { p7 } = useApp();

  return (
    <section
      className={`min-h-0 min-w-0 flex-col overflow-hidden ${selectedConvId ? 'flex' : 'hidden lg:flex'}`}
    >
      {!selectedConv ? (
        <div className="flex min-h-0 flex-1 items-center justify-center p-8 text-center">
          <div className="max-w-sm">
            <MessageSquare className="mx-auto h-10 w-10 text-brand" aria-hidden="true" />
            <h2 className="mt-3 text-lg font-semibold text-ink">
              {p7.chat.selectConversation}
            </h2>
            <p className="mt-1 text-sm text-ink-muted">{p7.chat.selectConversationBody}</p>
          </div>
        </div>
      ) : (
        <>
          {/* Chat Header with Clear Audio & Video Call Buttons */}
          <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface px-3 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => onSelectConversation(null)}
                aria-label={p7.chat.backToList}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border text-ink hover:bg-surface-subtle lg:hidden cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-soft text-xs font-bold text-teal">
                {selectedConv.peer_avatar_url && selectedConv.peer_avatar_url.startsWith('https://') ? (
                  <img
                    src={selectedConv.peer_avatar_url}
                    alt={selectedConv.peer_name ?? 'Participant'}
                    className="h-9 w-9 rounded-full object-cover"
                  />
                ) : (
                  (selectedConv.peer_name ?? 'C').slice(0, 1).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-ink">
                  {selectedConv.peer_name}
                </h2>
                <p className="text-xs text-ink-muted">
                  {peerTyping
                    ? p7.sidebar.typing
                    : isPeerOnline
                      ? p7.sidebar.online
                      : p7.sidebar.offline}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={callBusy || schemaPending}
                onClick={() => onStartCall('audio')}
              >
                <Phone className="h-4 w-4 text-teal" aria-hidden="true" />
                <span className="hidden sm:inline">{p7.chat.audioCall}</span>
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={callBusy || schemaPending}
                onClick={() => onStartCall('video')}
              >
                <Video className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">{p7.chat.videoCall}</span>
              </Button>
              <button
                type="button"
                onClick={onToggleInfo}
                aria-label={p7.chat.info}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-border text-ink-secondary hover:bg-surface-subtle cursor-pointer"
              >
                <Info className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Conversation Info Drawer */}
          {showInfo && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-surface-subtle px-4 py-3 text-xs">
              <div>
                <p className="font-semibold text-ink">{p7.chat.infoHeading}</p>
                <p className="mt-0.5 text-ink-muted">{p7.chat.encryptionNote}</p>
              </div>
              <div className="flex items-center gap-2">
                {selectedConv.appointment_id && (
                  <AppLink
                    to={`/appointments/${selectedConv.appointment_id}`}
                    variant="outline"
                    size="sm"
                  >
                    {p7.chat.viewAppointment}
                  </AppLink>
                )}
                <button
                  type="button"
                  onClick={onCloseInfo}
                  className="rounded p-1 text-ink-muted hover:text-ink cursor-pointer"
                  aria-label="Close info"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* Messages List (independently scrollable with new-message indicator) */}
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <div
              ref={messagesScrollRef}
              onScroll={onMessagesScroll}
              className="h-full space-y-3 overflow-y-auto overscroll-contain bg-canvas/50 p-4 sm:p-5"
            >
              {messagesLoading ? (
                <LoadingState label="Loading messages..." />
              ) : messages.length === 0 ? (
                <p className="py-12 text-center text-sm text-ink-muted">{p7.chat.noMessages}</p>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.sender_id === currentUserId;
                  if (msg.message_type === 'call_event') {
                    return (
                      <div key={msg.id} className="flex justify-center">
                        <span className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-ink-muted">
                          {msg.body ?? 'Call update'} ·{' '}
                          {new Date(msg.created_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    );
                  }

                  const signedUrl = mediaLinks[msg.id];
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm sm:max-w-[70%] ${
                          isMine
                            ? 'bg-brand text-on-brand'
                            : 'border border-border bg-surface text-ink'
                        }`}
                      >
                        {msg.message_type === 'text' && (
                          <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                        )}

                        {msg.message_type === 'voice' && (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 text-xs font-medium">
                              <Mic className="h-4 w-4" aria-hidden="true" />
                              <span>
                                {p7.chat.recordVoice} ·{' '}
                                {formatVoiceDuration(msg.voice_duration_seconds)}
                              </span>
                            </div>
                            {signedUrl ? (
                              <audio controls src={signedUrl} className="h-9 max-w-[240px]" />
                            ) : (
                              <button
                                type="button"
                                onClick={() => onLoadMediaUrl(msg)}
                                className="text-xs font-semibold underline cursor-pointer"
                              >
                                {p7.chat.playVoice}
                              </button>
                            )}
                          </div>
                        )}

                        {msg.message_type === 'document' && (
                          <div className="space-y-1.5">
                            <p className="flex items-center gap-1.5 font-medium">
                              <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span className="truncate">{msg.attachment_name ?? 'Document'}</span>
                            </p>
                            {signedUrl ? (
                              <a
                                href={signedUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-semibold underline"
                              >
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                {p7.chat.openAttachment}
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onLoadMediaUrl(msg)}
                                className="text-xs font-semibold underline cursor-pointer"
                              >
                                {p7.chat.openAttachment}
                              </button>
                            )}
                          </div>
                        )}

                        <div
                          className={`mt-1 flex items-center justify-end gap-1 text-[11px] ${
                            isMine ? 'text-white/80' : 'text-ink-muted'
                          }`}
                        >
                          <span>
                            {new Date(msg.created_at).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {isMine &&
                            (msg.delivery_status === 'read' ? (
                              <CheckCheck className="h-3.5 w-3.5" aria-label={p7.chat.statusRead} />
                            ) : msg.delivery_status === 'delivered' ? (
                              <CheckCheck
                                className="h-3.5 w-3.5 opacity-60"
                                aria-label={p7.chat.statusDelivered}
                              />
                            ) : (
                              <Check className="h-3.5 w-3.5 opacity-70" aria-label={p7.chat.statusSent} />
                            ))}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {unreadBelowCount > 0 && (
              <button
                type="button"
                onClick={() => onScrollToBottom('smooth')}
                aria-label={p7.chat.scrollToBottom}
                className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-brand/30 bg-brand px-3.5 py-2 text-xs font-semibold text-on-brand shadow-lg hover:bg-brand-strong cursor-pointer cc-transition"
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {unreadBelowCount > 1
                    ? `${unreadBelowCount} ${p7.chat.newMessages}`
                    : p7.chat.newMessages}
                </span>
              </button>
            )}
          </div>

          {/* Composer Area */}
          <footer className="shrink-0 border-t border-border bg-surface p-3 sm:p-4">
            {showVoiceRecorder ? (
              <VoiceRecorder
                uploading={uploading}
                onSend={onSendVoice}
                onCancel={onCancelVoiceRecorder}
              />
            ) : (
              <form onSubmit={onSendText} className="flex items-end gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={onFileSelected}
                />
                <button
                  type="button"
                  disabled={uploading || schemaPending}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label={p7.chat.attachFile}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border text-ink-secondary hover:bg-surface-subtle hover:text-ink cursor-pointer"
                >
                  <Paperclip className="h-5 w-5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={uploading || schemaPending}
                  onClick={onOpenVoiceRecorder}
                  aria-label={p7.chat.recordVoice}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border text-ink-secondary hover:bg-surface-subtle hover:text-ink cursor-pointer"
                >
                  <Mic className="h-5 w-5" aria-hidden="true" />
                </button>
                <textarea
                  rows={1}
                  value={messageInput}
                  onChange={(e) => onInputChange(e.target.value)}
                  onBlur={onInputBlur}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      onSendText(e);
                    }
                  }}
                  placeholder={p7.chat.inputPlaceholder}
                  className="max-h-28 min-h-11 flex-1 resize-none rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <Button
                  type="submit"
                  disabled={sending || uploading || !messageInput.trim() || schemaPending}
                  aria-label={p7.chat.send}
                  className="h-11"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{p7.chat.send}</span>
                </Button>
              </form>
            )}
          </footer>
        </>
      )}
    </section>
  );
}
