import type { MultiplayerClient } from './multiplayerClient';
import type { ServerMessage, VoiceRosterMember } from './protocol';

export interface VoiceStatusSnapshot {
  joined: boolean;
  muted: boolean;
  deafened: boolean;
  localSpeaking: boolean;
  error: string | null;
  members: Array<VoiceRosterMember & { speaking: boolean }>;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export class VoiceChatManager {
  private client: MultiplayerClient;
  private localPlayerId: string | null = null;
  private localStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private remoteAudio = new Map<string, HTMLAudioElement>();
  private remoteAnalysers = new Map<string, { analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> }>();
  private localAnalyser: { analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> } | null = null;
  private audioCtx: AudioContext | null = null;
  private meterTimer: number | null = null;
  private unsubClient: (() => void) | null = null;

  private joined = false;
  private muted = false;
  private deafened = false;
  private localSpeaking = false;
  private error: string | null = null;
  private roster: VoiceRosterMember[] = [];
  private speakingMap = new Map<string, boolean>();

  private onChange: (snapshot: VoiceStatusSnapshot) => void;

  constructor(
    client: MultiplayerClient,
    onChange: (snapshot: VoiceStatusSnapshot) => void,
  ) {
    this.client = client;
    this.onChange = onChange;

    this.unsubClient = this.client.onMessage((msg) => this.handleServerMessage(msg));
  }

  public setLocalPlayerId(playerId: string | null): void {
    this.localPlayerId = playerId;
  }

  public setInitialRoster(members: VoiceRosterMember[]): void {
    this.roster = members;
    this.emit();
  }

  public async joinVoice(): Promise<void> {
    if (this.joined) return;
    this.error = null;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.error = 'Tu navegador no permite acceso al micrófono en este contexto.';
      this.emit();
      return;
    }

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      this.joined = true;
      this.muted = false;
      this.setupLocalAnalyser(this.localStream);
      this.startSpeakingMonitor();
      this.client.send({ type: 'rtc:join', muted: false });
      this.emit();
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.error = 'Permiso de micrófono denegado. Habilítalo en tu navegador.';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.error = 'No se detectó ningún micrófono conectado.';
      } else {
        this.error = 'No se pudo activar el chat de voz.';
      }
      this.joined = false;
      this.emit();
    }
  }

  public leaveVoice(): void {
    if (this.joined) {
      this.client.send({ type: 'rtc:leave' });
    }
    this.joined = false;
    this.muted = false;
    this.localSpeaking = false;
    this.stopSpeakingMonitor();

    for (const pc of this.peers.values()) {
      pc.close();
    }
    this.peers.clear();

    for (const el of this.remoteAudio.values()) {
      el.pause();
      el.srcObject = null;
    }
    this.remoteAudio.clear();
    this.remoteAnalysers.clear();

    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    this.localAnalyser = null;
    this.emit();
  }

  public toggleMute(): void {
    if (!this.joined || !this.localStream) return;
    this.muted = !this.muted;
    this.localStream.getAudioTracks().forEach((t) => {
      t.enabled = !this.muted;
    });
    this.client.send({ type: 'rtc:mute', muted: this.muted });
    this.emit();
  }

  public toggleDeafen(): void {
    this.deafened = !this.deafened;
    for (const audio of this.remoteAudio.values()) {
      audio.muted = this.deafened;
    }
    this.emit();
  }

  public dispose(): void {
    this.leaveVoice();
    this.unsubClient?.();
    this.unsubClient = null;
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (Ctx) this.audioCtx = new Ctx();
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private setupLocalAnalyser(stream: MediaStream): void {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    try {
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      this.localAnalyser = {
        analyser,
        data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
      };
    } catch {
      // Optional metering
    }
  }

  private setupRemoteAnalyser(peerId: string, stream: MediaStream): void {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    try {
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      this.remoteAnalysers.set(peerId, {
        analyser,
        data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
      });
    } catch {
      // Optional metering
    }
  }

  private startSpeakingMonitor(): void {
    this.stopSpeakingMonitor();
    this.meterTimer = window.setInterval(() => {
      let changed = false;

      if (this.localAnalyser && !this.muted) {
        this.localAnalyser.analyser.getByteFrequencyData(this.localAnalyser.data);
        const avg =
          this.localAnalyser.data.reduce((a, b) => a + b, 0) /
          this.localAnalyser.data.length;
        const speaking = avg > 16;
        if (speaking !== this.localSpeaking) {
          this.localSpeaking = speaking;
          changed = true;
        }
      } else if (this.localSpeaking) {
        this.localSpeaking = false;
        changed = true;
      }

      for (const [peerId, entry] of this.remoteAnalysers.entries()) {
        entry.analyser.getByteFrequencyData(entry.data);
        const avg =
          entry.data.reduce((a, b) => a + b, 0) / entry.data.length;
        const speaking = avg > 14 && !this.deafened;
        if (this.speakingMap.get(peerId) !== speaking) {
          this.speakingMap.set(peerId, speaking);
          changed = true;
        }
      }

      if (changed) this.emit();
    }, 180);
  }

  private stopSpeakingMonitor(): void {
    if (this.meterTimer !== null) {
      clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
  }

  private handleServerMessage(msg: ServerMessage): void {
    if (msg.type === 'rtc:roster') {
      this.roster = msg.members;
      this.reconcilePeers();
      this.emit();
      return;
    }

    if (!this.joined || !this.localPlayerId) return;

    if (msg.type === 'rtc:offer') {
      this.handleOffer(msg.fromPlayerId, msg.sdp).catch(() => {});
    } else if (msg.type === 'rtc:answer') {
      const pc = this.peers.get(msg.fromPlayerId);
      if (pc) {
        pc.setRemoteDescription(new RTCSessionDescription(msg.sdp)).catch(() => {});
      }
    } else if (msg.type === 'rtc:ice') {
      const pc = this.peers.get(msg.fromPlayerId);
      if (pc && msg.candidate) {
        pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      }
    }
  }

  private reconcilePeers(): void {
    if (!this.joined || !this.localPlayerId) return;

    const activeIds = new Set(this.roster.map((m) => m.playerId));

    // Close connections to departed voice members
    for (const [peerId, pc] of this.peers.entries()) {
      if (!activeIds.has(peerId)) {
        pc.close();
        this.peers.delete(peerId);
        const audio = this.remoteAudio.get(peerId);
        if (audio) {
          audio.pause();
          audio.srcObject = null;
          this.remoteAudio.delete(peerId);
        }
        this.remoteAnalysers.delete(peerId);
        this.speakingMap.delete(peerId);
      }
    }

    // Deterministic initiator rule: lexicographically smaller playerId sends the offer
    for (const member of this.roster) {
      if (member.playerId === this.localPlayerId) continue;
      if (this.peers.has(member.playerId)) continue;
      if (this.localPlayerId < member.playerId) {
        this.initiatePeer(member.playerId).catch(() => {});
      }
    }
  }

  private createPeerConnection(peerId: string): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.peers.set(peerId, pc);

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.client.send({
          type: 'rtc:ice',
          toPlayerId: peerId,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0];
      if (!stream) return;
      let audio = this.remoteAudio.get(peerId);
      if (!audio) {
        audio = new Audio();
        audio.autoplay = true;
        audio.muted = this.deafened;
        this.remoteAudio.set(peerId, audio);
      }
      audio.srcObject = stream;
      audio.play().catch(() => {});
      this.setupRemoteAnalyser(peerId, stream);
    };

    return pc;
  }

  private async initiatePeer(peerId: string): Promise<void> {
    const pc = this.createPeerConnection(peerId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.client.send({
      type: 'rtc:offer',
      toPlayerId: peerId,
      sdp: offer,
    });
  }

  private async handleOffer(
    fromPeerId: string,
    sdp: RTCSessionDescriptionInit,
  ): Promise<void> {
    let pc = this.peers.get(fromPeerId);
    if (!pc) {
      pc = this.createPeerConnection(fromPeerId);
    }
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    this.client.send({
      type: 'rtc:answer',
      toPlayerId: fromPeerId,
      sdp: answer,
    });
  }

  private emit(): void {
    this.onChange({
      joined: this.joined,
      muted: this.muted,
      deafened: this.deafened,
      localSpeaking: this.localSpeaking,
      error: this.error,
      members: this.roster.map((m) => ({
        ...m,
        speaking:
          m.playerId === this.localPlayerId
            ? this.localSpeaking
            : Boolean(this.speakingMap.get(m.playerId)),
      })),
    });
  }
}
