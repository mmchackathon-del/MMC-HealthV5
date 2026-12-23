import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useAuth } from './AuthContext';
import { useApp } from './AppContext';
import {
  fetchAuthorizedPeerProfiles,
  fetchCallSignals,
  fetchTurnIceServers,
  removeRealtimeChannel,
  sendCallSignal,
  startCallSession,
  subscribeToCallSignals,
  subscribeToIncomingCalls,
  updateCallSessionStatus,
} from '../lib/chatService';
import { CareConnectWebRtcManager } from '../lib/webrtcManager';
import type {
  CallSessionRecord,
  CallSignalRecord,
  CallType,
  ConnectionQuality,
} from '../types/database';
import {
  buildPrivacySafeCallNotification,
  computeElapsedCallSeconds,
  detectMediaCapabilities,
  mapMediaErrorToFriendlyMessage,
  resolvePeerDisplayName,
  type CallDisplayState,
} from '../utils/chatUtils';
import {
  getBrowserNotificationPermission,
  isServiceWorkerSupported,
} from '../lib/notificationDelivery';

const RINGING_TIMEOUT_MS = 45_000;
const CONNECTING_TIMEOUT_MS = 25_000;
const RECONNECTING_TIMEOUT_MS = 15_000;

interface LastCallParams {
  conversationId: string;
  callType: CallType;
  peerLabel: string;
  peerAvatarUrl?: string | null;
  peerRole?: 'patient' | 'doctor' | null;
  appointmentId?: string | null;
}

interface CallContextValue {
  activeSession: CallSessionRecord | null;
  incomingSession: CallSessionRecord | null;
  callState: CallDisplayState;
  peerLabel: string;
  peerAvatarUrl: string | null;
  peerRole: 'patient' | 'doctor' | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  audioMuted: boolean;
  cameraEnabled: boolean;
  connectionQuality: ConnectionQuality;
  elapsedSeconds: number;
  connectedAtIso: string | null;
  mediaError: string | null;
  mediaErrorKind: 'permission' | 'connection' | 'signaling' | null;
  turnNotice: string | null;
  callBusy: boolean;
  canRetryLastCall: boolean;
  canSwitchCamera: boolean;
  canSelectSpeaker: boolean;
  startCall: (params: LastCallParams) => Promise<void>;
  retryLastCall: () => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  declineIncomingCall: () => Promise<void>;
  endActiveCall: () => Promise<void>;
  toggleMute: () => void;
  toggleCamera: () => void;
  switchCamera: () => Promise<void>;
  clearMediaError: () => void;
}

const CallContext = createContext<CallContextValue | null>(null);

async function pushCallBrowserNotice(
  session: CallSessionRecord,
  event: 'incoming' | 'missed' | 'ended',
  callerName?: string
) {
  if (getBrowserNotificationPermission() !== 'granted') return;
  const payload = buildPrivacySafeCallNotification({
    callType: session.call_type,
    event,
    callSessionId: session.id,
  });
  const title =
    event === 'incoming' && callerName
      ? `${callerName} — ${payload.title}`
      : payload.title;
  try {
    if (isServiceWorkerSupported()) {
      const reg = await navigator.serviceWorker.getRegistration('/');
      if (reg?.active) {
        reg.active.postMessage({ type: 'SHOW_CALL', payload: { ...payload, title } });
        return;
      }
    }
    new Notification(title, { body: payload.body, tag: payload.tag });
  } catch {
    // Non-blocking notification error
  }
}

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { user, session, configured } = useAuth();
  const { pushToast, p7 } = useApp();
  const userId = user?.id ?? null;

  const [activeSession, setActiveSession] = useState<CallSessionRecord | null>(null);
  const [incomingSession, setIncomingSession] = useState<CallSessionRecord | null>(null);
  const [callState, setCallState] = useState<CallDisplayState>('idle');
  const [peerLabel, setPeerLabel] = useState<string>('');
  const [peerAvatarUrl, setPeerAvatarUrl] = useState<string | null>(null);
  const [peerRole, setPeerRole] = useState<'patient' | 'doctor' | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [audioMuted, setAudioMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [connectionQuality, setConnectionQuality] = useState<ConnectionQuality>('unknown');
  const [connectedAtIso, setConnectedAtIso] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaErrorKind, setMediaErrorKind] = useState<'permission' | 'connection' | 'signaling' | null>(null);
  const [turnNotice, setTurnNotice] = useState<string | null>(null);
  const [callBusy, setCallBusy] = useState(false);
  const [lastCallParams, setLastCallParams] = useState<LastCallParams | null>(null);

  const rtcRef = useRef<CareConnectWebRtcManager | null>(null);
  const signalChanRef = useRef<RealtimeChannel | null>(null);
  const timerRef = useRef<number | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);
  const activeSessionRef = useRef<CallSessionRecord | null>(null);
  const callStateRef = useRef<CallDisplayState>('idle');
  const offerSentForCallIdRef = useRef<string | null>(null);
  const setupInFlightForCallIdRef = useRef<string | null>(null);
  const userIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    userIdRef.current = user?.id ?? null;
  }, [user?.id]);

  const capabilities = useMemo(() => detectMediaCapabilities(), []);

  const clearTimers = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (connectTimeoutRef.current !== null) {
      window.clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
    if (reconnectTimeoutRef.current !== null) {
      window.clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
  }, []);

  const cleanupCallMedia = useCallback(() => {
    clearTimers();
    removeRealtimeChannel(signalChanRef.current);
    signalChanRef.current = null;
    if (rtcRef.current) {
      rtcRef.current.dispose();
      rtcRef.current = null;
    }
    offerSentForCallIdRef.current = null;
    setupInFlightForCallIdRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setAudioMuted(false);
    setCameraEnabled(true);
    setConnectionQuality('unknown');
    setConnectedAtIso(null);
    setElapsedSeconds(0);
    setTurnNotice(null);
  }, [clearTimers]);

  // Authoritative timestamp-driven timer (never increments blindly while connecting)
  useEffect(() => {
    if (!connectedAtIso || (callState !== 'connected' && callState !== 'reconnecting')) {
      if (timerRef.current !== null && typeof window !== 'undefined') {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    setElapsedSeconds(computeElapsedCallSeconds(connectedAtIso));
    const id = window.setInterval(() => {
      setElapsedSeconds(computeElapsedCallSeconds(connectedAtIso));
    }, 500);
    timerRef.current = id;
    return () => {
      window.clearInterval(id);
      if (timerRef.current === id) timerRef.current = null;
    };
  }, [connectedAtIso, callState]);

  const failActiveCall = useCallback(
    (kind: 'connection' | 'signaling' | 'permission', message: string, endReason: string) => {
      const cur = activeSessionRef.current;
      cleanupCallMedia();
      setActiveSession(null);
      setCallState('failed');
      setMediaErrorKind(kind);
      setMediaError(message);
      if (cur) {
        void updateCallSessionStatus({
          callSessionId: cur.id,
          newStatus: 'failed',
          endReason,
        });
      }
    },
    [cleanupCallMedia]
  );

  const armConnectingTimeout = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (connectTimeoutRef.current !== null) {
      window.clearTimeout(connectTimeoutRef.current);
    }
    connectTimeoutRef.current = window.setTimeout(() => {
      connectTimeoutRef.current = null;
      const cur = activeSessionRef.current;
      if (cur && callStateRef.current !== 'connected') {
        failActiveCall(
          'signaling',
          p7.call.signalingTimeoutBody,
          'signaling_or_ice_timeout'
        );
      }
    }, CONNECTING_TIMEOUT_MS);
  }, [failActiveCall, p7.call.signalingTimeoutBody]);

  const armReconnectingTimeout = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (reconnectTimeoutRef.current !== null) return;
    reconnectTimeoutRef.current = window.setTimeout(() => {
      reconnectTimeoutRef.current = null;
      const cur = activeSessionRef.current;
      if (cur && callStateRef.current === 'reconnecting') {
        failActiveCall(
          'connection',
          p7.call.connectionFailedBody,
          'reconnection_timeout'
        );
      }
    }, RECONNECTING_TIMEOUT_MS);
  }, [failActiveCall, p7.call.connectionFailedBody]);

  const resolveAndSetPeerIdentity = useCallback(
    async (
      peerId: string,
      fallbackLabel?: string | null,
      fallbackRole?: 'patient' | 'doctor' | null,
      fallbackAvatar?: string | null
    ) => {
      const hasSpecificFallback =
        Boolean(fallbackLabel) &&
        fallbackLabel !== 'Doctor' &&
        fallbackLabel !== 'Patient' &&
        fallbackLabel !== 'SwasthyaSetu Member' &&
        fallbackLabel !== p7.call.incomingAudio &&
        fallbackLabel !== p7.call.incomingVideo;

      if (hasSpecificFallback) {
        setPeerLabel(fallbackLabel!.trim());
      }
      if (fallbackRole) setPeerRole(fallbackRole);
      if (fallbackAvatar) setPeerAvatarUrl(fallbackAvatar);

      const map = await fetchAuthorizedPeerProfiles([peerId]);
      const resolved = map.get(peerId);
      if (resolved) {
        setPeerLabel(resolvePeerDisplayName(resolved.display_name, resolved.role));
        setPeerAvatarUrl(resolved.avatar_url ?? fallbackAvatar ?? null);
        setPeerRole(
          resolved.role === 'doctor' ? 'doctor' : resolved.role === 'patient' ? 'patient' : fallbackRole ?? null
        );
      } else if (!hasSpecificFallback) {
        setPeerLabel(resolvePeerDisplayName(fallbackLabel, fallbackRole));
      }
    },
    [p7.call.incomingAudio, p7.call.incomingVideo]
  );

  const sendOfferOnce = useCallback(
    async (callSession: CallSessionRecord, manager: CareConnectWebRtcManager) => {
      if (!user) return;
      if (offerSentForCallIdRef.current === callSession.id) return;
      offerSentForCallIdRef.current = callSession.id;
      try {
        const offer = await manager.createOffer();
        const res = await sendCallSignal({
          callSessionId: callSession.id,
          senderId: user.id,
          recipientId: callSession.recipient_id,
          signalType: 'offer',
          payload: { type: offer.type, sdp: offer.sdp },
        });
        if (!res.ok) {
          offerSentForCallIdRef.current = null;
          failActiveCall(
            'signaling',
            res.error ?? p7.call.signalingTimeoutBody,
            'offer_send_failed'
          );
        }
      } catch (err) {
        offerSentForCallIdRef.current = null;
        failActiveCall(
          'connection',
          mapMediaErrorToFriendlyMessage(err),
          'offer_creation_failed'
        );
      }
    },
    [user, failActiveCall, p7.call.signalingTimeoutBody]
  );

  const processIncomingSignal = useCallback(
    async (
      callSession: CallSessionRecord,
      manager: CareConnectWebRtcManager,
      sig: CallSignalRecord
    ) => {
      if (!userIdRef.current) return;
      if (sig.signal_type === 'hangup') {
        cleanupCallMedia();
        setActiveSession(null);
        setCallState('ended');
        pushToast({ title: p7.call.ended, tone: 'info' });
        return;
      }
      try {
        const responseSdp = await manager.handleSignal(sig.signal_type, sig.payload, sig.id);
        if (responseSdp) {
          await sendCallSignal({
            callSessionId: callSession.id,
            senderId: userIdRef.current,
            recipientId: sig.sender_id,
            signalType: 'answer',
            payload: { type: responseSdp.type, sdp: responseSdp.sdp },
          });
        }
      } catch (err) {
        setMediaError(mapMediaErrorToFriendlyMessage(err));
      }
    },
    [cleanupCallMedia, pushToast, p7.call.ended]
  );

  const setupPeerConnection = useCallback(
    async (callSession: CallSessionRecord, isInitiator: boolean) => {
      if (!user) return;
      if (setupInFlightForCallIdRef.current === callSession.id) return;
      if (!capabilities.hasWebRTC || !capabilities.hasGetUserMedia) {
        failActiveCall(
          'permission',
          'This browser does not support audio or video calling.',
          'browser_unsupported'
        );
        return;
      }

      setupInFlightForCallIdRef.current = callSession.id;

      const turn = await fetchTurnIceServers(session?.access_token);
      setTurnNotice(null);

      // Guard if call was cancelled/ended while fetching ICE servers
      if (activeSessionRef.current?.id !== callSession.id) {
        setupInFlightForCallIdRef.current = null;
        return;
      }

      const otherUserId =
        callSession.initiated_by === user.id
          ? callSession.recipient_id
          : callSession.initiated_by;

      // Recipient acts as polite peer during simultaneous renegotiation glare
      const manager = new CareConnectWebRtcManager(
        callSession.call_type,
        {
          onLocalStream: (stream) => setLocalStream(stream),
          onRemoteStream: (stream) => setRemoteStream(stream),
          onIceCandidate: (candidate) => {
            void sendCallSignal({
              callSessionId: callSession.id,
              senderId: user.id,
              recipientId: otherUserId,
              signalType: 'ice_candidate',
              payload: candidate as Record<string, unknown>,
            });
          },
          onRenegotiateOffer: (offer) => {
            void sendCallSignal({
              callSessionId: callSession.id,
              senderId: user.id,
              recipientId: otherUserId,
              signalType: 'renegotiate',
              payload: { type: offer.type, sdp: offer.sdp },
            });
          },
          onConnectedTimestamp: (iso) => {
            setConnectedAtIso((prev) => prev ?? activeSessionRef.current?.connected_at ?? iso);
          },
          onConnectionStateChange: (state, quality) => {
            setConnectionQuality(quality);
            if (state === 'connected') {
              if (connectTimeoutRef.current !== null) {
                window.clearTimeout(connectTimeoutRef.current);
                connectTimeoutRef.current = null;
              }
              if (reconnectTimeoutRef.current !== null) {
                window.clearTimeout(reconnectTimeoutRef.current);
                reconnectTimeoutRef.current = null;
              }
              if (ringTimeoutRef.current !== null) {
                window.clearTimeout(ringTimeoutRef.current);
                ringTimeoutRef.current = null;
              }
              setCallState('connected');
              const current = activeSessionRef.current;
              if (current && current.status !== 'connected') {
                const nowIso = current.connected_at ?? new Date().toISOString();
                setConnectedAtIso((prev) => prev ?? nowIso);
                void updateCallSessionStatus({
                  callSessionId: current.id,
                  newStatus: 'connected',
                  connectionQuality: quality,
                }).then((res) => {
                  if (res.data?.connected_at) {
                    setConnectedAtIso(res.data.connected_at);
                  }
                });
                setActiveSession((prev) =>
                  prev ? { ...prev, status: 'connected', connected_at: prev.connected_at ?? nowIso } : prev
                );
              }
            } else if (state === 'disconnected') {
              if (callStateRef.current === 'connected' || callStateRef.current === 'reconnecting') {
                setCallState('reconnecting');
                armReconnectingTimeout();
              }
            } else if (state === 'failed') {
              failActiveCall(
                'connection',
                p7.call.connectionFailedBody,
                'ice_connection_failed'
              );
            }
          },
        },
        !isInitiator
      );
      rtcRef.current = manager;

      try {
        await manager.initialize(turn.iceServers);
      } catch (err) {
        setupInFlightForCallIdRef.current = null;
        failActiveCall(
          'permission',
          mapMediaErrorToFriendlyMessage(err),
          'media_permission_error'
        );
        return;
      }

      if (activeSessionRef.current?.id !== callSession.id) {
        manager.dispose();
        rtcRef.current = null;
        setupInFlightForCallIdRef.current = null;
        return;
      }

      // Subscribe to live call signals FIRST, then replay any signals persisted
      // before subscription opened (fixes missed offer/ICE hangs).
      signalChanRef.current = subscribeToCallSignals(
        callSession.id,
        user.id,
        (sig) => {
          void processIncomingSignal(callSession, manager, sig);
        },
        (status) => {
          if (status === 'SUBSCRIBED') {
            void fetchCallSignals(callSession.id, user.id).then((res) => {
              if (res.ok && res.data) {
                for (const sig of res.data) {
                  void processIncomingSignal(callSession, manager, sig);
                }
              }
            });
          }
        }
      );

      // Immediate replay as well (doesn't wait for channel status callback)
      const initialReplay = await fetchCallSignals(callSession.id, user.id);
      if (initialReplay.ok && initialReplay.data) {
        for (const sig of initialReplay.data) {
          await processIncomingSignal(callSession, manager, sig);
        }
      }

      // Initiator waits for recipient to Accept before sending SDP offer so the
      // recipient is guaranteed to have media + peer connection ready.
      if (isInitiator) {
        const curStatus = activeSessionRef.current?.status;
        if (curStatus === 'accepted' || curStatus === 'connected') {
          setCallState('connecting');
          armConnectingTimeout();
          await sendOfferOnce(callSession, manager);
        } else {
          // Arm ringing timeout (45s) while waiting for answer
          if (ringTimeoutRef.current !== null) {
            window.clearTimeout(ringTimeoutRef.current);
          }
          ringTimeoutRef.current = window.setTimeout(() => {
            ringTimeoutRef.current = null;
            const cur = activeSessionRef.current;
            if (cur && cur.status === 'ringing') {
              cleanupCallMedia();
              setActiveSession(null);
              setCallState('missed');
              pushToast({ title: p7.call.missed, tone: 'info' });
              void updateCallSessionStatus({
                callSessionId: cur.id,
                newStatus: 'missed',
                endReason: 'ring_timeout',
              });
            }
          }, RINGING_TIMEOUT_MS);
        }
      } else {
        setCallState('connecting');
        armConnectingTimeout();
      }
    },
    [
      user,
      session?.access_token,
      capabilities,
      failActiveCall,
      armConnectingTimeout,
      armReconnectingTimeout,
      processIncomingSignal,
      sendOfferOnce,
      cleanupCallMedia,
      pushToast,
      p7.call.connectionFailedBody,
      p7.call.missed,
    ]
  );

  // Global incoming call & status listener (strictly authenticated).
  // Keyed on userId so JWT token refreshes never tear down Realtime.
  useEffect(() => {
    if (!userId || !configured) return;
    const channel = subscribeToIncomingCalls(userId, {
      onIncomingCall: (incoming) => {
        if (incoming.status === 'ringing' && !activeSessionRef.current) {
          setIncomingSession(incoming);
          setCallState('ringing');
          setPeerLabel(
            incoming.call_type === 'video' ? p7.call.incomingVideo : p7.call.incomingAudio
          );
          setPeerAvatarUrl(null);
          setPeerRole(null);
          void resolveAndSetPeerIdentity(incoming.initiated_by).then(() => {
            // Read resolved name inside notice safely via fetch result
            void fetchAuthorizedPeerProfiles([incoming.initiated_by]).then((m) => {
              const p = m.get(incoming.initiated_by);
              void pushCallBrowserNotice(incoming, 'incoming', p?.display_name);
            });
          });
        }
      },
      onCallUpdate: (updated) => {
        setIncomingSession((prev) => {
          if (prev && prev.id === updated.id && updated.status !== 'ringing') {
            if (!activeSessionRef.current) setCallState('idle');
            return null;
          }
          return prev;
        });

        const cur = activeSessionRef.current;
        if (!cur || cur.id !== updated.id) return;

        setActiveSession(updated);
        if (updated.connected_at) {
          setConnectedAtIso(updated.connected_at);
        }

        // Initiator: once recipient accepts, clear ringing timer and send SDP offer
        if (
          updated.status === 'accepted' &&
          updated.initiated_by === userId &&
          rtcRef.current &&
          offerSentForCallIdRef.current !== updated.id
        ) {
          if (ringTimeoutRef.current !== null) {
            window.clearTimeout(ringTimeoutRef.current);
            ringTimeoutRef.current = null;
          }
          setCallState('connecting');
          armConnectingTimeout();
          void sendOfferOnce(updated, rtcRef.current);
          return;
        }

        if (['declined', 'missed', 'ended', 'failed'].includes(updated.status)) {
          cleanupCallMedia();
          setActiveSession(null);
          setCallState(
            updated.status === 'declined'
              ? 'rejected'
              : updated.status === 'missed'
                ? 'missed'
                : updated.status === 'failed'
                  ? 'failed'
                  : 'ended'
          );
          if (updated.status === 'failed') {
            setMediaErrorKind('connection');
            setMediaError(p7.call.connectionFailedBody);
          } else {
            pushToast({
              title:
                updated.status === 'declined'
                  ? p7.call.declined
                  : updated.status === 'missed'
                    ? p7.call.missed
                    : p7.call.ended,
              tone: 'info',
            });
          }
        }
      },
    });
    return () => removeRealtimeChannel(channel);
  }, [
    userId,
    configured,
    cleanupCallMedia,
    pushToast,
    p7.call,
    resolveAndSetPeerIdentity,
    armConnectingTimeout,
    sendOfferOnce,
  ]);

  // Clear call state on sign-out / account switch
  useEffect(() => {
    if (!userId) {
      cleanupCallMedia();
      setActiveSession(null);
      setIncomingSession(null);
      setCallState('idle');
      setPeerLabel('');
      setPeerAvatarUrl(null);
      setPeerRole(null);
      setLastCallParams(null);
    }
  }, [userId, cleanupCallMedia]);

  // Best-effort hangup on tab close
  useEffect(() => {
    const onBeforeUnload = () => {
      const cur = activeSessionRef.current;
      const uid = userIdRef.current;
      if (cur && uid) {
        const otherId = cur.initiated_by === uid ? cur.recipient_id : cur.initiated_by;
        void sendCallSignal({
          callSessionId: cur.id,
          senderId: uid,
          recipientId: otherId,
          signalType: 'hangup',
          payload: {},
        });
        void updateCallSessionStatus({
          callSessionId: cur.id,
          newStatus: 'ended',
          endReason: 'page_unload',
        });
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(() => () => cleanupCallMedia(), [cleanupCallMedia]);

  const startCall = useCallback<CallContextValue['startCall']>(
    async (params) => {
      if (!user) return;
      const { conversationId, callType, peerLabel: label, peerAvatarUrl: avatar, peerRole: role, appointmentId } = params;
      setLastCallParams(params);
      setCallBusy(true);
      setMediaError(null);
      setMediaErrorKind(null);
      setCallState('calling');
      const res = await startCallSession({ conversationId, callType, appointmentId });
      setCallBusy(false);
      if (!res.ok || !res.data) {
        setCallState('failed');
        setMediaErrorKind('signaling');
        setMediaError(res.error ?? p7.call.failed);
        pushToast({ title: res.error ?? p7.call.failed, tone: 'error' });
        return;
      }
      setActiveSession(res.data);
      activeSessionRef.current = res.data;
      setCameraEnabled(callType === 'video');
      setConnectedAtIso(null);
      setElapsedSeconds(0);
      void resolveAndSetPeerIdentity(res.data.recipient_id, label, role ?? null, avatar ?? null);
      await setupPeerConnection(res.data, true);
    },
    [user, pushToast, p7.call.failed, setupPeerConnection, resolveAndSetPeerIdentity]
  );

  const retryLastCall = useCallback(async () => {
    if (!lastCallParams) return;
    setMediaError(null);
    setMediaErrorKind(null);
    await startCall(lastCallParams);
  }, [lastCallParams, startCall]);

  const acceptIncomingCall = useCallback(async () => {
    if (!user || !incomingSession || activeSessionRef.current) return;
    setCallBusy(true);
    setMediaError(null);
    setMediaErrorKind(null);
    const pending = incomingSession;
    const res = await updateCallSessionStatus({
      callSessionId: pending.id,
      newStatus: 'accepted',
    });
    setCallBusy(false);
    if (!res.ok && res.code !== 'schema_pending') {
      setIncomingSession(null);
      setCallState('idle');
      pushToast({ title: res.error ?? p7.call.failed, tone: 'error' });
      return;
    }
    const accepted = res.data ?? { ...pending, status: 'accepted' as const };
    setIncomingSession(null);
    setActiveSession(accepted);
    activeSessionRef.current = accepted;
    setCallState('connecting');
    setCameraEnabled(accepted.call_type === 'video');
    setConnectedAtIso(accepted.connected_at ?? null);
    setElapsedSeconds(0);
    void resolveAndSetPeerIdentity(accepted.initiated_by, peerLabel, peerRole, peerAvatarUrl);
    await setupPeerConnection(accepted, false);
  }, [
    user,
    incomingSession,
    peerLabel,
    peerRole,
    peerAvatarUrl,
    pushToast,
    p7.call.failed,
    resolveAndSetPeerIdentity,
    setupPeerConnection,
  ]);

  const declineIncomingCall = useCallback(async () => {
    if (!incomingSession) return;
    const id = incomingSession.id;
    setIncomingSession(null);
    setCallState('idle');
    await updateCallSessionStatus({
      callSessionId: id,
      newStatus: 'declined',
      endReason: 'recipient_declined',
    });
  }, [incomingSession]);

  const endActiveCall = useCallback(async () => {
    const cur = activeSessionRef.current;
    if (!cur || !user) {
      cleanupCallMedia();
      setActiveSession(null);
      setCallState('idle');
      return;
    }
    const otherId = cur.initiated_by === user.id ? cur.recipient_id : cur.initiated_by;
    const finalStatus = cur.status === 'ringing' && cur.initiated_by === user.id ? 'ended' : 'ended';
    await sendCallSignal({
      callSessionId: cur.id,
      senderId: user.id,
      recipientId: otherId,
      signalType: 'hangup',
      payload: {},
    });
    await updateCallSessionStatus({
      callSessionId: cur.id,
      newStatus: finalStatus,
      connectionQuality,
      endReason: 'participant_hangup',
    });
    cleanupCallMedia();
    setActiveSession(null);
    setCallState('ended');
  }, [user, connectionQuality, cleanupCallMedia]);

  const toggleMute = useCallback(() => {
    setAudioMuted((prev) => {
      const next = !prev;
      rtcRef.current?.setAudioMuted(next);
      return next;
    });
  }, []);

  const toggleCamera = useCallback(() => {
    setCameraEnabled((prev) => {
      const next = !prev;
      rtcRef.current?.setCameraEnabled(next);
      return next;
    });
  }, []);

  const switchCamera = useCallback(async () => {
    await rtcRef.current?.switchCamera();
  }, []);

  const value = useMemo<CallContextValue>(
    () => ({
      activeSession,
      incomingSession,
      callState,
      peerLabel,
      peerAvatarUrl,
      peerRole,
      localStream,
      remoteStream,
      audioMuted,
      cameraEnabled,
      connectionQuality,
      elapsedSeconds,
      connectedAtIso,
      mediaError,
      mediaErrorKind,
      turnNotice,
      callBusy,
      canRetryLastCall: Boolean(lastCallParams),
      canSwitchCamera: activeSession?.call_type === 'video' && capabilities.hasGetUserMedia,
      canSelectSpeaker: capabilities.hasSetSinkId,
      startCall,
      retryLastCall,
      acceptIncomingCall,
      declineIncomingCall,
      endActiveCall,
      toggleMute,
      toggleCamera,
      switchCamera,
      clearMediaError: () => {
        setMediaError(null);
        setMediaErrorKind(null);
        if (!activeSessionRef.current && !incomingSession) {
          setCallState('idle');
        }
      },
    }),
    [
      activeSession,
      incomingSession,
      callState,
      peerLabel,
      peerAvatarUrl,
      peerRole,
      localStream,
      remoteStream,
      audioMuted,
      cameraEnabled,
      connectionQuality,
      elapsedSeconds,
      connectedAtIso,
      mediaError,
      mediaErrorKind,
      turnNotice,
      callBusy,
      lastCallParams,
      capabilities.hasGetUserMedia,
      capabilities.hasSetSinkId,
      startCall,
      retryLastCall,
      acceptIncomingCall,
      declineIncomingCall,
      endActiveCall,
      toggleMute,
      toggleCamera,
      switchCamera,
    ]
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useCall() {
  const ctx = useContext(CallContext);
  if (!ctx) {
    throw new Error('useCall must be used inside CallProvider');
  }
  return ctx;
}
