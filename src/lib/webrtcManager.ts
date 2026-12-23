import type { CallSignalType, CallType, ConnectionQuality, IceServerConfig } from '../types/database';
import { getIceConnectionQuality, isValidCallSignalPayload } from '../utils/chatUtils';

const MAX_ICE_RESTARTS = 2;

export interface WebRtcCallbacks {
  onRemoteStream: (stream: MediaStream) => void;
  onLocalStream: (stream: MediaStream) => void;
  onIceCandidate: (candidate: RTCIceCandidateInit) => void;
  onRenegotiateOffer?: (offer: RTCSessionDescriptionInit) => void;
  onConnectedTimestamp?: (connectedAtIso: string) => void;
  onConnectionStateChange: (state: RTCPeerConnectionState, quality: ConnectionQuality) => void;
  onSignalError?: (message: string) => void;
}

/**
 * Real WebRTC peer connection wrapper with:
 * - Signal deduplication & payload validation
 * - ICE candidate buffering until remoteDescription is set
 * - Fresh MediaStream emission on every remote track so React always updates
 * - Real SDP ICE restart renegotiation (bounded to MAX_ICE_RESTARTS attempts)
 * - Polite/impolite glare guard for renegotiation
 * - Mute/unmute, camera toggle, facingMode switch, zero recording
 */
export class CareConnectWebRtcManager {
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private processedSignalIds = new Set<string>();
  private facingMode: 'user' | 'environment' = 'user';
  private statsTimer: number | null = null;
  private iceRestartAttempts = 0;
  private iceRestartInFlight = false;
  private iceRestartTimer: number | null = null;
  private failedNotified = false;
  private connectedEmitted = false;
  private disposed = false;
  private isPolitePeer: boolean;
  private callbacks: WebRtcCallbacks;
  private callType: CallType;

  constructor(callType: CallType, callbacks: WebRtcCallbacks, isPolitePeer = false) {
    this.callType = callType;
    this.callbacks = callbacks;
    this.isPolitePeer = isPolitePeer;
  }

  async initialize(iceServers: IceServerConfig[]): Promise<MediaStream> {
    this.localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: this.callType === 'video' ? { facingMode: this.facingMode } : false,
    });

    if (this.disposed) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
      throw new Error('Call was ended before media initialized.');
    }

    this.callbacks.onLocalStream(this.localStream);

    this.pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 4 });
    this.remoteStream = new MediaStream();

    for (const track of this.localStream.getTracks()) {
      this.pc.addTrack(track, this.localStream);
    }

    this.pc.ontrack = (event) => {
      if (this.disposed || !this.remoteStream) return;
      const incomingTracks = event.streams[0]?.getTracks() ?? [event.track];
      let added = false;
      for (const track of incomingTracks) {
        if (!this.remoteStream.getTracks().some((t) => t.id === track.id)) {
          this.remoteStream.addTrack(track);
          added = true;
          track.addEventListener('ended', () => {
            if (this.disposed || !this.remoteStream) return;
            this.callbacks.onRemoteStream(new MediaStream(this.remoteStream.getTracks()));
          });
        }
      }
      if (added || this.remoteStream.getTracks().length > 0) {
        // Emit a fresh MediaStream wrapper so React effects always fire when
        // subsequent tracks arrive (e.g. audio track first, then video track).
        this.callbacks.onRemoteStream(new MediaStream(this.remoteStream.getTracks()));
      }
    };

    this.pc.onicecandidate = (event) => {
      if (this.disposed) return;
      if (event.candidate) {
        this.callbacks.onIceCandidate(event.candidate.toJSON());
      }
    };

    this.pc.onconnectionstatechange = () => {
      if (!this.pc || this.disposed) return;
      this.handlePeerStateUpdate(this.pc.connectionState, this.pc.iceConnectionState);
    };

    this.pc.oniceconnectionstatechange = () => {
      if (!this.pc || this.disposed) return;
      this.handlePeerStateUpdate(this.pc.connectionState, this.pc.iceConnectionState);
    };

    this.startStatsMonitor();
    return this.localStream;
  }

  private handlePeerStateUpdate(
    pcState: RTCPeerConnectionState,
    iceState: RTCIceConnectionState
  ): void {
    const quality = getIceConnectionQuality(iceState);
    const isConnected =
      pcState === 'connected' || iceState === 'connected' || iceState === 'completed';

    if (isConnected) {
      this.iceRestartAttempts = 0;
      this.iceRestartInFlight = false;
      this.failedNotified = false;
      this.clearIceRestartTimer();
      if (!this.connectedEmitted) {
        this.connectedEmitted = true;
        this.callbacks.onConnectedTimestamp?.(new Date().toISOString());
      }
      this.callbacks.onConnectionStateChange('connected', quality === 'unknown' ? 'good' : quality);
      return;
    }

    if (pcState === 'disconnected' || iceState === 'disconnected') {
      this.callbacks.onConnectionStateChange('disconnected', 'reconnecting');
      this.scheduleIceRestart();
      return;
    }

    if (pcState === 'failed' || iceState === 'failed') {
      if (this.iceRestartAttempts < MAX_ICE_RESTARTS) {
        this.callbacks.onConnectionStateChange('disconnected', 'reconnecting');
        void this.performIceRestart();
        return;
      }
      if (!this.failedNotified) {
        this.failedNotified = true;
        this.clearIceRestartTimer();
        this.callbacks.onConnectionStateChange('failed', 'poor');
      }
      return;
    }

    if (pcState === 'closed' || iceState === 'closed') {
      this.clearIceRestartTimer();
      this.callbacks.onConnectionStateChange('closed', 'poor');
      return;
    }

    this.callbacks.onConnectionStateChange(pcState, quality);
  }

  private clearIceRestartTimer(): void {
    if (this.iceRestartTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.iceRestartTimer);
      this.iceRestartTimer = null;
    }
  }

  private scheduleIceRestart(): void {
    if (this.disposed || this.iceRestartInFlight || this.iceRestartTimer !== null) return;
    if (this.iceRestartAttempts >= MAX_ICE_RESTARTS) return;
    if (typeof window === 'undefined') return;
    // Allow brief transient hiccups to recover naturally before renegotiating
    this.iceRestartTimer = window.setTimeout(() => {
      this.iceRestartTimer = null;
      if (
        this.pc &&
        !this.disposed &&
        (this.pc.connectionState === 'disconnected' ||
          this.pc.iceConnectionState === 'disconnected')
      ) {
        void this.performIceRestart();
      }
    }, 2200);
  }

  private async performIceRestart(): Promise<void> {
    if (!this.pc || this.disposed || this.iceRestartInFlight) return;
    if (this.pc.connectionState === 'closed' || this.pc.signalingState === 'closed') return;
    if (this.iceRestartAttempts >= MAX_ICE_RESTARTS) return;

    this.iceRestartInFlight = true;
    this.iceRestartAttempts += 1;
    try {
      if (typeof this.pc.restartIce === 'function') {
        this.pc.restartIce();
      }
      // Only create & emit an ICE restart offer if signaling is stable and a
      // handler is wired (otherwise remote peer would never receive the new ICE ufrag/pwd).
      if (this.pc.signalingState === 'stable' && this.callbacks.onRenegotiateOffer) {
        const offer = await this.pc.createOffer({
          iceRestart: true,
          offerToReceiveAudio: true,
          offerToReceiveVideo: this.callType === 'video',
        });
        if (!this.disposed && this.pc) {
          await this.pc.setLocalDescription(offer);
          this.callbacks.onRenegotiateOffer(offer);
        }
      }
    } catch {
      // If restart fails during state transition, allow timeout/failed handler to conclude cleanly
    } finally {
      this.iceRestartInFlight = false;
    }
  }

  private startStatsMonitor(): void {
    if (typeof window === 'undefined') return;
    this.statsTimer = window.setInterval(async () => {
      if (!this.pc || this.disposed || this.pc.connectionState !== 'connected') return;
      try {
        const stats = await this.pc.getStats();
        let rttMs: number | null = null;
        stats.forEach((report) => {
          if (
            report.type === 'candidate-pair' &&
            report.state === 'succeeded' &&
            typeof report.currentRoundTripTime === 'number'
          ) {
            rttMs = report.currentRoundTripTime * 1000;
          }
        });
        if (this.pc && !this.disposed) {
          this.callbacks.onConnectionStateChange(
            this.pc.connectionState,
            getIceConnectionQuality(this.pc.iceConnectionState, rttMs)
          );
        }
      } catch {
        // Ignore transient stats errors
      }
    }, 4000);
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    if (!this.pc || this.disposed) throw new Error('Peer connection not initialized.');
    const offer = await this.pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: this.callType === 'video',
    });
    await this.pc.setLocalDescription(offer);
    return offer;
  }

  async handleSignal(
    type: CallSignalType,
    payload: Record<string, unknown>,
    signalId?: string
  ): Promise<RTCSessionDescriptionInit | null> {
    if (!this.pc || this.disposed) return null;

    if (signalId) {
      if (this.processedSignalIds.has(signalId)) {
        return null;
      }
      this.processedSignalIds.add(signalId);
    }

    if (!isValidCallSignalPayload(type, payload)) {
      this.callbacks.onSignalError?.(`Ignored invalid ${type} signaling payload.`);
      return null;
    }

    if ((type === 'offer' || type === 'renegotiate') && typeof payload.sdp === 'string') {
      const sdpDesc = new RTCSessionDescription({ type: 'offer', sdp: payload.sdp });

      // Handle simultaneous offer glare
      if (this.pc.signalingState !== 'stable') {
        if (!this.isPolitePeer) {
          return null;
        }
        await this.pc.setLocalDescription({ type: 'rollback' });
      }

      await this.pc.setRemoteDescription(sdpDesc);
      await this.flushCandidates();
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      return answer;
    }

    if (type === 'answer' && typeof payload.sdp === 'string') {
      if (this.pc.signalingState === 'have-local-offer') {
        await this.pc.setRemoteDescription(
          new RTCSessionDescription({ type: 'answer', sdp: payload.sdp })
        );
        await this.flushCandidates();
      }
      return null;
    }

    if (type === 'ice_candidate' && typeof payload.candidate === 'string') {
      const candidate: RTCIceCandidateInit = {
        candidate: payload.candidate,
        sdpMid: typeof payload.sdpMid === 'string' ? payload.sdpMid : null,
        sdpMLineIndex:
          typeof payload.sdpMLineIndex === 'number' ? payload.sdpMLineIndex : null,
        usernameFragment:
          typeof payload.usernameFragment === 'string' ? payload.usernameFragment : null,
      };
      if (this.pc.remoteDescription && this.pc.remoteDescription.type) {
        try {
          await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // Ignore stale/duplicate ICE candidate
        }
      } else {
        this.pendingCandidates.push(candidate);
      }
    }

    return null;
  }

  private async flushCandidates(): Promise<void> {
    if (!this.pc || this.disposed) return;
    while (this.pendingCandidates.length > 0) {
      const next = this.pendingCandidates.shift();
      if (next) {
        try {
          await this.pc.addIceCandidate(new RTCIceCandidate(next));
        } catch {
          // Ignore stale ICE candidate
        }
      }
    }
  }

  getRemoteTracksSummary(): { audio: number; video: number } {
    if (!this.remoteStream) return { audio: 0, video: 0 };
    return {
      audio: this.remoteStream.getAudioTracks().length,
      video: this.remoteStream.getVideoTracks().length,
    };
  }

  setAudioMuted(muted: boolean): void {
    this.localStream?.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
  }

  setCameraEnabled(enabled: boolean): void {
    this.localStream?.getVideoTracks().forEach((track) => {
      track.enabled = enabled;
    });
  }

  async switchCamera(): Promise<boolean> {
    if (this.callType !== 'video' || !this.pc || !this.localStream) return false;
    const nextFacing = this.facingMode === 'user' ? 'environment' : 'user';
    try {
      let nextStream: MediaStream;
      try {
        nextStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: nextFacing } },
        });
      } catch {
        nextStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: nextFacing },
        });
      }
      const newTrack = nextStream.getVideoTracks()[0];
      if (!newTrack) return false;
      const sender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newTrack);
      }
      this.localStream.getVideoTracks().forEach((t) => {
        t.stop();
        this.localStream?.removeTrack(t);
      });
      this.localStream.addTrack(newTrack);
      this.facingMode = nextFacing;
      this.callbacks.onLocalStream(new MediaStream(this.localStream.getTracks()));
      return true;
    } catch {
      return false;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearIceRestartTimer();
    if (this.statsTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.remoteStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.remoteStream = null;
    this.pendingCandidates = [];
    this.processedSignalIds.clear();
    this.iceRestartAttempts = 0;
    this.iceRestartInFlight = false;
    this.failedNotified = false;
    this.connectedEmitted = false;
    if (this.pc) {
      this.pc.ontrack = null;
      this.pc.onicecandidate = null;
      this.pc.onconnectionstatechange = null;
      this.pc.oniceconnectionstatechange = null;
      this.pc.close();
      this.pc = null;
    }
  }
}
