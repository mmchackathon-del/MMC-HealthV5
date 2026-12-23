import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useCall } from '../../context/CallContext';
import { formatCallDuration } from '../../utils/chatUtils';
import {
  computeAdaptivePipSize,
  computeFittedVideoBox,
  extractStreamTrackDimensions,
  hasLiveVideoTrack,
  type VideoDimensions,
  type VideoFitMode,
} from '../../utils/videoLayoutUtils';
import { AppLink, Button } from '../ui/Button';

function PeerAvatar({
  name,
  avatarUrl,
  sizeClass,
}: {
  name: string;
  avatarUrl: string | null;
  sizeClass: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const initial = (name || 'S').trim().slice(0, 1).toUpperCase();

  if (avatarUrl && avatarUrl.startsWith('https://') && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover border-2 border-white/20`}
      />
    );
  }
  return (
    <div
      className={`${sizeClass} flex items-center justify-center rounded-full bg-teal/20 font-bold text-teal`}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}

export function CallOverlay() {
  const { p7 } = useApp();
  const {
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
    mediaError,
    mediaErrorKind,
    turnNotice,
    callBusy,
    canRetryLastCall,
    canSwitchCamera,
    canSelectSpeaker,
    retryLastCall,
    acceptIncomingCall,
    declineIncomingCall,
    endActiveCall,
    toggleMute,
    toggleCamera,
    switchCamera,
    clearMediaError,
  } = useCall();

  const stageRef = useRef<HTMLDivElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [fitMode, setFitMode] = useState<VideoFitMode>('contain');
  const [remoteDims, setRemoteDims] = useState<VideoDimensions | null>(null);
  const [localDims, setLocalDims] = useState<VideoDimensions | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? Math.max(240, window.innerHeight - 160) : 560,
  });
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  });

  const isVideo = activeSession?.call_type === 'video';
  const activeCallId = activeSession?.id ?? null;

  useEffect(() => {
    setFitMode('contain');
  }, [activeCallId]);

  const readVideoElementDims = useCallback(
    (el: HTMLVideoElement | null, stream: MediaStream | null): VideoDimensions | null => {
      if (el && el.videoWidth > 0 && el.videoHeight > 0) {
        return { width: el.videoWidth, height: el.videoHeight };
      }
      return extractStreamTrackDimensions(stream);
    },
    []
  );

  // Measure video stage and viewport dimensions across resizes and device rotation
  useEffect(() => {
    if (typeof window === 'undefined' || !isVideo) return;

    const updateSizes = () => {
      const vw = window.visualViewport?.width ?? window.innerWidth;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      setViewportSize({ width: vw, height: vh });
      const stageEl = stageRef.current;
      if (stageEl) {
        const rect = stageEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setStageSize({ width: rect.width, height: rect.height });
        }
      }
    };

    updateSizes();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && stageRef.current) {
      observer = new ResizeObserver(updateSizes);
      observer.observe(stageRef.current);
    }

    window.addEventListener('resize', updateSizes);
    window.addEventListener('orientationchange', updateSizes);
    window.visualViewport?.addEventListener('resize', updateSizes);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateSizes);
      window.removeEventListener('orientationchange', updateSizes);
      window.visualViewport?.removeEventListener('resize', updateSizes);
    };
  }, [isVideo, activeCallId]);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!localStream || !hasLiveVideoTrack(localStream)) {
      if (el) el.srcObject = null;
      setLocalDims(null);
      return;
    }
    setLocalDims(readVideoElementDims(el, localStream));
    if (el) {
      el.srcObject = localStream;
      void el.play().catch(() => {
        // Local preview is muted; safe to ignore autoplay interruption
      });
    }
    const syncLocal = () => {
      setLocalDims(readVideoElementDims(localVideoRef.current, localStream));
    };
    localStream.addEventListener('addtrack', syncLocal);
    localStream.addEventListener('removetrack', syncLocal);
    return () => {
      localStream.removeEventListener('addtrack', syncLocal);
      localStream.removeEventListener('removetrack', syncLocal);
    };
  }, [localStream, isVideo, readVideoElementDims]);

  const tryPlayRemoteMedia = useCallback(async () => {
    const target = isVideo ? remoteVideoRef.current : remoteAudioRef.current;
    if (!target || !remoteStream) return;
    try {
      await target.play();
      setAudioPlaybackBlocked(false);
    } catch {
      setAudioPlaybackBlocked(true);
    }
  }, [isVideo, remoteStream]);

  useEffect(() => {
    if (!remoteStream) {
      setAudioPlaybackBlocked(false);
      setRemoteDims(null);
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
      return;
    }
    if (isVideo) {
      if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
      setRemoteDims(
        hasLiveVideoTrack(remoteStream)
          ? readVideoElementDims(remoteVideoRef.current, remoteStream)
          : null
      );
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
        void tryPlayRemoteMedia();
      }
      const syncRemote = () => {
        setRemoteDims(
          hasLiveVideoTrack(remoteStream)
            ? readVideoElementDims(remoteVideoRef.current, remoteStream)
            : null
        );
      };
      remoteStream.addEventListener('addtrack', syncRemote);
      remoteStream.addEventListener('removetrack', syncRemote);
      return () => {
        remoteStream.removeEventListener('addtrack', syncRemote);
        remoteStream.removeEventListener('removetrack', syncRemote);
      };
    } else {
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
        void tryPlayRemoteMedia();
      }
    }
  }, [remoteStream, isVideo, tryPlayRemoteMedia, readVideoElementDims]);

  const handleToggleSpeaker = () => {
    setSpeakerEnabled((prev) => {
      const next = !prev;
      const el = isVideo ? remoteVideoRef.current : remoteAudioRef.current;
      if (el) {
        el.volume = next ? 1 : 0.35;
      }
      return next;
    });
  };

  // Permission / signaling / connection error dialog when no active call
  if (mediaError && !activeSession && !incomingSession) {
    return (
      <div
        role="alertdialog"
        aria-modal="true"
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      >
        <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-xl">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-emergency">
              <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-ink">
                {mediaErrorKind === 'permission'
                  ? p7.call.permissionHelpTitle
                  : p7.call.failed}
              </h2>
            </div>
            <button
              type="button"
              onClick={clearMediaError}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-subtle cursor-pointer"
              aria-label={p7.call.dismiss}
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-ink-secondary">{mediaError}</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            {canRetryLastCall && mediaErrorKind !== 'permission' && (
              <Button variant="secondary" onClick={() => void retryLastCall()}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {p7.call.retryCall}
              </Button>
            )}
            <Button onClick={clearMediaError}>{p7.call.dismiss}</Button>
          </div>
        </div>
      </div>
    );
  }

  // Incoming Call Screen (actual caller name & avatar, large accessible controls)
  if (incomingSession && !activeSession) {
    const incomingVideo = incomingSession.call_type === 'video';
    const roleText =
      peerRole === 'doctor' ? 'Doctor' : peerRole === 'patient' ? 'Patient' : null;
    const displayCaller = peerLabel || roleText || 'SwasthyaSetu Member';

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={displayCaller}
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md"
      >
        <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-slate-900 p-8 text-center text-white shadow-2xl">
          <div className="mx-auto flex justify-center">
            <PeerAvatar
              name={displayCaller}
              avatarUrl={peerAvatarUrl}
              sizeClass="h-24 w-24 text-3xl"
            />
          </div>
          <p className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-teal-300">
            {incomingVideo ? (
              <Video className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {incomingVideo ? p7.call.incomingVideo : p7.call.incomingAudio}
          </p>
          <h2 className="mt-2 text-2xl font-bold leading-snug break-words">
            {displayCaller}
          </h2>
          {roleText && <p className="mt-1 text-xs text-slate-300">{roleText}</p>}
          <p className="mt-2 text-xs text-slate-400">{p7.call.privacySubtitle}</p>

          <div className="mt-8 grid grid-cols-2 gap-4">
            <button
              type="button"
              disabled={callBusy}
              onClick={() => void declineIncomingCall()}
              className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl bg-red-600 px-4 py-3 text-sm font-semibold text-white hover:bg-red-700 cursor-pointer disabled:opacity-60"
            >
              <PhoneOff className="h-6 w-6" aria-hidden="true" />
              <span>{p7.call.decline}</span>
            </button>
            <button
              type="button"
              disabled={callBusy}
              onClick={() => void acceptIncomingCall()}
              className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-60"
            >
              {incomingVideo ? (
                <Video className="h-6 w-6" aria-hidden="true" />
              ) : (
                <Phone className="h-6 w-6" aria-hidden="true" />
              )}
              <span>{p7.call.accept}</span>
            </button>
          </div>

          <div className="mt-6">
            <AppLink to="/emergency" className="text-xs text-red-300 underline hover:text-red-200">
              {p7.emergencyCta}
            </AppLink>
          </div>
        </div>
      </div>
    );
  }

  if (!activeSession) return null;

  const qualityText =
    connectionQuality === 'good'
      ? p7.call.qualityGood
      : connectionQuality === 'fair'
        ? p7.call.qualityFair
        : connectionQuality === 'poor'
          ? p7.call.qualityPoor
          : connectionQuality === 'reconnecting'
            ? p7.call.qualityReconnecting
            : p7.call.qualityUnknown;

  const statusText =
    callState === 'calling'
      ? isVideo
        ? p7.call.outgoingVideo
        : p7.call.outgoingAudio
      : callState === 'ringing'
        ? p7.call.ringing
        : callState === 'connecting'
          ? p7.call.connecting
          : callState === 'reconnecting'
            ? p7.call.reconnecting
            : callState === 'connected'
              ? p7.call.connected
              : callState === 'failed'
                ? p7.call.failed
                : callState === 'rejected'
                  ? p7.call.declined
                  : callState === 'missed'
                    ? p7.call.missed
                    : p7.call.ended;

  const displayPeer = peerLabel || 'Consultation';
  const showTimer = callState === 'connected' || callState === 'reconnecting';
  const remoteVideoActive =
    isVideo &&
    hasLiveVideoTrack(remoteStream) &&
    callState !== 'reconnecting' &&
    Boolean(remoteDims && remoteDims.width > 0 && remoteDims.height > 0);
  const remoteVideoBox =
    remoteDims && stageSize.width > 0 && stageSize.height > 0
      ? computeFittedVideoBox({
          streamWidth: remoteDims.width,
          streamHeight: remoteDims.height,
          stageWidth: stageSize.width,
          stageHeight: stageSize.height,
          fitMode,
        })
      : null;
  const localPipSize = computeAdaptivePipSize({
    streamWidth: localDims?.width,
    streamHeight: localDims?.height,
    stageWidth: stageSize.width,
    stageHeight: stageSize.height,
    viewportWidth: viewportSize.width,
    viewportHeight: viewportSize.height,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={displayPeer}
      className="fixed inset-0 z-50 flex h-[100dvh] w-full flex-col justify-between overflow-hidden bg-slate-950 text-white"
    >
      {/* Dedicated audio element ONLY for audio-only calls (prevents duplicate audio on video calls) */}
      {!isVideo && <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />}

      <span className="sr-only" aria-live="polite">
        {`${displayPeer}: ${statusText}${
          callState === 'connected' || callState === 'reconnecting' ? `, ${qualityText}` : ''
        }`}
      </span>

      {/* Top Bar */}
      <header className="relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 bg-gradient-to-b from-slate-950/90 to-transparent pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 sm:pt-4 [@media(max-height:500px)]:py-2">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <PeerAvatar
            name={displayPeer}
            avatarUrl={peerAvatarUrl}
            sizeClass="h-9 w-9 sm:h-10 sm:w-10 text-sm shrink-0"
          />
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold leading-tight sm:text-lg">
              {displayPeer}
            </h2>
            <p className="flex items-center gap-1.5 text-xs text-slate-300" aria-live="polite">
              {isVideo ? (
                <Video className="h-3.5 w-3.5 shrink-0 text-teal-300" aria-hidden="true" />
              ) : (
                <Phone className="h-3.5 w-3.5 shrink-0 text-teal-300" aria-hidden="true" />
              )}
              <span className="truncate">
                {statusText}
                {showTimer ? ` · ${formatCallDuration(elapsedSeconds)}` : ''}
                {callState === 'connected' || callState === 'reconnecting'
                  ? ` · ${qualityText}`
                  : ''}
              </span>
            </p>
          </div>
        </div>
        <AppLink
          to="/emergency"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-red-600/90 px-3 text-xs font-semibold text-white hover:bg-red-700"
        >
          <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
          {p7.emergencyCta}
        </AppLink>
      </header>

      {/* Autoplay Fallback Prompt */}
      {audioPlaybackBlocked && (
        <div className="relative z-20 mx-auto mt-1 flex shrink-0 justify-center px-4">
          <button
            type="button"
            onClick={() => void tryPlayRemoteMedia()}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-teal px-5 text-sm font-semibold text-white shadow-lg hover:bg-teal-dark cursor-pointer"
          >
            <Volume2 className="h-4 w-4" aria-hidden="true" />
            {p7.call.enableAudioBtn}
          </button>
        </div>
      )}

      {/* Optional Call Info Notice */}
      {turnNotice && (
        <div className="relative z-10 mx-4 shrink-0 rounded-xl border border-white/15 bg-slate-900/80 px-4 py-2 text-xs text-slate-200 sm:mx-auto sm:max-w-xl">
          {turnNotice}
        </div>
      )}

      {/* Center Media Stage */}
      <div
        ref={stageRef}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-slate-950 px-1 py-1 sm:px-2"
      >
        {isVideo ? (
          <>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              onLoadedMetadata={() =>
                setRemoteDims(readVideoElementDims(remoteVideoRef.current, remoteStream))
              }
              onLoadedData={() =>
                setRemoteDims(readVideoElementDims(remoteVideoRef.current, remoteStream))
              }
              onPlaying={() =>
                setRemoteDims(readVideoElementDims(remoteVideoRef.current, remoteStream))
              }
              onResize={() =>
                setRemoteDims(readVideoElementDims(remoteVideoRef.current, remoteStream))
              }
              style={
                fitMode === 'contain' && remoteVideoBox
                  ? {
                      width: `${remoteVideoBox.width}px`,
                      height: `${remoteVideoBox.height}px`,
                    }
                  : undefined
              }
              className={
                fitMode === 'cover'
                  ? 'h-full w-full object-cover'
                  : 'max-h-full max-w-full rounded-xl bg-slate-950 object-contain transition-[width,height] duration-150 motion-reduce:transition-none'
              }
            />
            {!remoteVideoActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/90 px-4 text-center text-slate-300">
                <PeerAvatar
                  name={displayPeer}
                  avatarUrl={peerAvatarUrl}
                  sizeClass="h-20 w-20 sm:h-24 sm:w-24 text-2xl sm:text-3xl"
                />
                <p className="text-sm font-medium text-white">{displayPeer}</p>
                <p className="text-xs text-slate-300" aria-live="polite">
                  {statusText}
                </p>
              </div>
            )}
            {/* Local camera preview — adapts dynamically to actual camera aspect ratio and viewport */}
            <div
              style={{
                width: `${localPipSize.width}px`,
                height: `${localPipSize.height}px`,
              }}
              className="absolute bottom-2 right-2 z-10 overflow-hidden rounded-2xl border border-white/25 bg-slate-900 shadow-lg transition-[width,height] duration-150 motion-reduce:transition-none sm:bottom-3 sm:right-3"
            >
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                onLoadedMetadata={() =>
                  setLocalDims(readVideoElementDims(localVideoRef.current, localStream))
                }
                onLoadedData={() =>
                  setLocalDims(readVideoElementDims(localVideoRef.current, localStream))
                }
                onPlaying={() =>
                  setLocalDims(readVideoElementDims(localVideoRef.current, localStream))
                }
                onResize={() =>
                  setLocalDims(readVideoElementDims(localVideoRef.current, localStream))
                }
                className={`h-full w-full bg-slate-950 object-contain ${
                  cameraEnabled ? '' : 'opacity-0'
                }`}
              />
              {!cameraEnabled && (
                <div className="absolute inset-0 flex items-center justify-center text-slate-400">
                  <VideoOff className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-4 p-6 text-center sm:p-8">
            <PeerAvatar
              name={displayPeer}
              avatarUrl={peerAvatarUrl}
              sizeClass="h-24 w-24 sm:h-28 sm:w-28 text-3xl sm:text-4xl"
            />
            <div>
              <p className="text-xl font-semibold">{displayPeer}</p>
              {peerRole && (
                <p className="mt-0.5 text-xs capitalize text-teal-300">{peerRole}</p>
              )}
              <p
                className="mt-2 font-mono text-2xl font-bold tabular-nums text-white"
                aria-live="polite"
              >
                {showTimer ? formatCallDuration(elapsedSeconds) : statusText}
              </p>
              <p className="mt-1 text-xs text-slate-400">{p7.call.privacySubtitle}</p>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Accessible Call Controls */}
      <footer className="relative z-10 shrink-0 bg-gradient-to-t from-slate-950/95 via-slate-950/85 to-transparent pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:pt-4 sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] [@media(max-height:500px)]:py-2">
        <div className="mx-auto flex max-w-xl flex-wrap items-center justify-center gap-2.5 sm:gap-4">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={audioMuted ? p7.call.unmuteMic : p7.call.muteMic}
            className={`flex min-h-11 min-w-11 sm:min-h-14 sm:min-w-14 flex-col items-center justify-center rounded-full px-3 text-xs font-medium cursor-pointer transition ${
              audioMuted
                ? 'bg-white text-slate-950'
                : 'bg-slate-800 text-white hover:bg-slate-700'
            }`}
          >
            {audioMuted ? (
              <MicOff className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Mic className="h-5 w-5" aria-hidden="true" />
            )}
          </button>

          {isVideo && (
            <button
              type="button"
              onClick={toggleCamera}
              aria-label={cameraEnabled ? p7.call.turnOffCam : p7.call.turnOnCam}
              className={`flex min-h-11 min-w-11 sm:min-h-14 sm:min-w-14 flex-col items-center justify-center rounded-full px-3 text-xs font-medium cursor-pointer transition ${
                !cameraEnabled
                  ? 'bg-white text-slate-950'
                  : 'bg-slate-800 text-white hover:bg-slate-700'
              }`}
            >
              {cameraEnabled ? (
                <Video className="h-5 w-5" aria-hidden="true" />
              ) : (
                <VideoOff className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          )}

          {isVideo && (
            <button
              type="button"
              onClick={() => setFitMode((prev) => (prev === 'contain' ? 'cover' : 'contain'))}
              aria-label={fitMode === 'contain' ? 'Fill video frame' : 'Show full video frame'}
              aria-pressed={fitMode === 'cover'}
              title={fitMode === 'contain' ? 'Fill frame' : 'Full frame'}
              className={`flex min-h-11 min-w-11 sm:min-h-14 sm:min-w-14 flex-col items-center justify-center rounded-full px-3 text-xs font-medium cursor-pointer transition ${
                fitMode === 'cover'
                  ? 'bg-white text-slate-950'
                  : 'bg-slate-800 text-white hover:bg-slate-700'
              }`}
            >
              {fitMode === 'contain' ? (
                <Maximize2 className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Minimize2 className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          )}

          {canSwitchCamera && (
            <button
              type="button"
              onClick={() => void switchCamera()}
              aria-label={p7.call.switchCamera}
              className="flex min-h-11 min-w-11 sm:min-h-14 sm:min-w-14 flex-col items-center justify-center rounded-full bg-slate-800 px-3 text-xs font-medium text-white hover:bg-slate-700 cursor-pointer"
            >
              <SwitchCamera className="h-5 w-5" aria-hidden="true" />
            </button>
          )}

          {canSelectSpeaker && (
            <button
              type="button"
              onClick={handleToggleSpeaker}
              aria-label={speakerEnabled ? p7.call.speakerOn : p7.call.speakerDefault}
              className={`flex min-h-11 min-w-11 sm:min-h-14 sm:min-w-14 flex-col items-center justify-center rounded-full px-3 text-xs font-medium cursor-pointer ${
                speakerEnabled
                  ? 'bg-slate-800 text-white hover:bg-slate-700'
                  : 'bg-white text-slate-950'
              }`}
            >
              <Volume2 className="h-5 w-5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={() => void endActiveCall()}
            aria-label={p7.call.endCall}
            className="flex min-h-11 sm:min-h-14 items-center gap-2 rounded-full bg-red-600 px-5 sm:px-6 text-sm font-semibold text-white hover:bg-red-700 cursor-pointer"
          >
            <PhoneOff className="h-5 w-5" aria-hidden="true" />
            <span>{p7.call.endCall}</span>
          </button>
        </div>
        <p className="mt-2 text-center text-[11px] text-slate-400 sm:mt-3 sm:text-xs [@media(max-height:500px)]:hidden">
          {p7.noRecordingNotice}
        </p>
      </footer>
    </div>
  );
}
