import type { Socket } from 'socket.io-client';

export interface VoicePeerState {
  micOn: boolean;
  speaking: boolean;
}

const STUN_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

function buildIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [...STUN_SERVERS];

  // Optional: cấu hình TURN riêng qua biến môi trường lúc build (Vite).
  // Ví dụ: VITE_TURN_URL="turn:turn.example.com:3478,turns:turn.example.com:5349"
  const turnUrls = (import.meta.env.VITE_TURN_URL as string | undefined)
    ?.split(',')
    .map((url) => url.trim())
    .filter(Boolean);
  if (turnUrls?.length) {
    servers.push({
      urls: turnUrls,
      username: import.meta.env.VITE_TURN_USERNAME as string | undefined,
      credential: import.meta.env.VITE_TURN_CREDENTIAL as string | undefined,
    });
  }

  // TURN relay công khai (miễn phí) làm phương án dự phòng. Bắt buộc phải có TURN
  // thì người chơi sau NAT đối xứng/CGNAT mới nghe được nhau, vì STUN đơn thuần
  // không thể thiết lập đường truyền P2P trực tiếp.
  servers.push({
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turn:openrelay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  });

  return servers;
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: buildIceServers(),
  iceCandidatePoolSize: 4,
};

class VoiceChatManager {
  private socket: Socket | null = null;
  private myPlayerId: string | null = null;
  private roomCode: string | null = null;
  private localStream: MediaStream | null = null;
  private micOn = false;
  private speaking = false;
  private muted = false;
  private volume = 0.85;
  private peers = new Map<string, RTCPeerConnection>();
  private remoteAudios = new Map<string, HTMLAudioElement>();
  private makingOffers = new WeakSet<RTCPeerConnection>();
  private peerVolumes = new Map<string, number>();
  private peerMuted = new Set<string>();
  private pendingCandidates = new Map<string, RTCIceCandidateInit[]>();
  private peerRestarts = new Map<string, number>();
  private micTestAudio: HTMLAudioElement | null = null;
  private micTestStream: MediaStream | null = null;
  private micTestCtx: AudioContext | null = null;
  private micTestTimer: number | null = null;
  private micTestGeneration = 0;
  private micTestStarting = false;
  private analyserCtx: AudioContext | null = null;
  private analyserTimer: number | null = null;
  private onMicChange?: (micOn: boolean) => void;
  private onMicTestChange?: (testing: boolean) => void;
  private onMicLevel?: (level: number) => void;
  private onError?: (msg: string) => void;
  private voiceChannel: 'public' | 'wolf' | 'jailer' | 'muted' = 'public';

  configure(socket: Socket, handlers: {
    onMicChange: (on: boolean) => void;
    onError: (msg: string) => void;
    onMicTestChange?: (testing: boolean) => void;
    onMicLevel?: (level: number) => void;
  }) {
    if (this.socket === socket) {
      this.onMicChange = handlers.onMicChange;
      this.onError = handlers.onError;
      this.onMicTestChange = handlers.onMicTestChange;
      this.onMicLevel = handlers.onMicLevel;
      return;
    }
    this.detachSocketListeners();
    this.socket = socket;
    this.onMicChange = handlers.onMicChange;
    this.onError = handlers.onError;
    this.onMicTestChange = handlers.onMicTestChange;
    this.onMicLevel = handlers.onMicLevel;

    socket.on('voice:peer_joined', this.handlePeerJoined);
    socket.on('voice:peer_left', this.handlePeerLeft);
    socket.on('voice:signal', this.handleSignal);
  }

  private detachSocketListeners() {
    if (!this.socket) return;
    this.socket.off('voice:peer_joined', this.handlePeerJoined);
    this.socket.off('voice:peer_left', this.handlePeerLeft);
    this.socket.off('voice:signal', this.handleSignal);
  }

  syncRoom(roomCode: string | null, myPlayerId: string | null) {
    if (roomCode === this.roomCode && myPlayerId === this.myPlayerId) return;
    this.leaveRoom();
    this.roomCode = roomCode;
    this.myPlayerId = myPlayerId;
    if (roomCode && myPlayerId && this.socket) {
      this.socket.emit('voice:join', { channel: this.voiceChannel });
    }
  }

  syncChannel(channel: 'public' | 'wolf' | 'jailer' | 'muted') {
    if (this.voiceChannel === channel) return;
    this.voiceChannel = channel;
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
    if (channel === 'muted') {
      this.forceMute();
    }
    if (this.socket && this.roomCode) {
      this.socket.emit('voice:join', { channel });
    }
  }

  setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    this.applyRemoteVolume();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.applyRemoteVolume();
  }

  setPeerVolume(peerId: string, vol: number) {
    this.peerVolumes.set(peerId, Math.max(0, Math.min(1, vol)));
    this.applyRemoteVolume();
  }

  setPeerMuted(peerId: string, muted: boolean) {
    if (muted) this.peerMuted.add(peerId);
    else this.peerMuted.delete(peerId);
    this.applyRemoteVolume();
  }

  private applyRemoteVolume() {
    for (const [peerId, audio] of this.remoteAudios.entries()) {
      const peerMuted = this.peerMuted.has(peerId);
      audio.volume = this.muted || peerMuted ? 0 : this.volume * (this.peerVolumes.get(peerId) ?? 1);
      audio.muted = this.muted || peerMuted;
    }
  }

  isMicOn(): boolean {
    return this.micOn;
  }

  private emitVoiceState() {
    if (!this.socket || !this.roomCode) return;
    this.socket.emit('voice:state', { micOn: this.micOn, speaking: this.speaking });
  }

  async toggleMic(canSpeak = true): Promise<boolean> {
    if (!canSpeak) {
      this.forceMute();
      this.onError?.('Bạn chưa thể bật micro trong giai đoạn hiện tại.');
      return false;
    }
    if (this.micOn) {
      this.micOn = false;
      this.speaking = false;
      this.localStream?.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
      this.onMicChange?.(false);
      this.emitVoiceState();
      return false;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      this.onError?.('Trình duyệt này không hỗ trợ micro trực tuyến.');
      return false;
    }

    try {
      if (!this.localStream) {
        this.localStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        this.attachLocalTracksToPeers();
        this.startSpeakingDetector();
      }
      this.localStream.getAudioTracks().forEach((t) => {
        t.enabled = true;
      });
      this.micOn = true;
      this.onMicChange?.(true);
      this.emitVoiceState();
      return true;
    } catch {
      this.onError?.('Không thể truy cập micro. Hãy cấp quyền mic trên trình duyệt rồi thử lại.');
      this.micOn = false;
      this.onMicChange?.(false);
      return false;
    }
  }

  forceMute() {
    if (!this.micOn && !this.speaking) return;
    this.micOn = false;
    this.speaking = false;
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = false;
    });
    this.onMicChange?.(false);
    this.emitVoiceState();
  }

  async startMicTest(): Promise<boolean> {
    if (this.micTestAudio) return true;
    if (this.micTestStarting) return false;
    const generation = ++this.micTestGeneration;
    this.micTestStarting = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        this.onError?.('Trình duyệt này không hỗ trợ kiểm tra micro.');
        return false;
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        this.onError?.('Trình duyệt không hỗ trợ kiểm tra âm thanh.');
        return false;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });
      if (generation !== this.micTestGeneration) {
        stream.getTracks().forEach((track) => track.stop());
        return false;
      }
      this.micTestStream = stream;
      const ctx = new AudioCtx();
      this.micTestCtx = ctx;
      await ctx.resume();
      if (generation !== this.micTestGeneration) return false;
      const source = ctx.createMediaStreamSource(stream);
      const destination = ctx.createMediaStreamDestination();
      const gain = ctx.createGain();
      gain.gain.value = 0.75;
      source.connect(gain);
      gain.connect(destination);

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const audio = new Audio();
      this.micTestAudio = audio;
      audio.srcObject = destination.stream;
      audio.autoplay = true;
      await audio.play();
      this.onMicTestChange?.(true);
      this.micTestTimer = window.setInterval(() => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i];
        this.onMicLevel?.(Math.min(1, (sum / data.length) / 64));
      }, 100);
      return true;
    } catch {
      if (generation === this.micTestGeneration) {
        this.stopMicTest();
        this.onError?.('Không thể kiểm tra micro. Hãy cấp quyền mic và chọn thiết bị mic trong trình duyệt.');
      }
      return false;
    } finally {
      if (generation === this.micTestGeneration) this.micTestStarting = false;
    }
  }

  stopMicTest() {
    this.micTestGeneration += 1;
    this.micTestStarting = false;
    if (this.micTestTimer !== null) {
      window.clearInterval(this.micTestTimer);
      this.micTestTimer = null;
    }
    if (this.micTestAudio) {
      this.micTestAudio.pause();
      this.micTestAudio.srcObject = null;
      this.micTestAudio = null;
    }
    if (this.micTestCtx) {
      void this.micTestCtx.close().catch(() => {});
      this.micTestCtx = null;
    }
    if (this.micTestStream) {
      this.micTestStream.getTracks().forEach((track) => track.stop());
      this.micTestStream = null;
    }
    this.onMicLevel?.(0);
    this.onMicTestChange?.(false);
  }

  private attachLocalTracksToPeers() {
    if (!this.localStream) return;
    const [track] = this.localStream.getAudioTracks();
    if (!track) return;
    for (const pc of this.peers.values()) {
      const audioSender = pc.getTransceivers().find((transceiver) => transceiver.receiver.track.kind === 'audio')?.sender;
      if (audioSender) {
        void audioSender.replaceTrack(track).catch(() => {
          this.onError?.('Không thể gửi âm thanh từ micro. Hãy tắt rồi bật lại micro.');
        });
      }
    }
  }

  private startSpeakingDetector() {
    if (!this.localStream || typeof window === 'undefined') return;
    this.stopSpeakingDetector();
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(this.localStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      this.analyserCtx = ctx;

      this.analyserTimer = window.setInterval(() => {
        if (!this.micOn) {
          if (this.speaking) {
            this.speaking = false;
            this.emitVoiceState();
          }
          return;
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i];
        const avg = sum / data.length;
        const nowSpeaking = avg > 16;
        if (nowSpeaking !== this.speaking) {
          this.speaking = nowSpeaking;
          this.emitVoiceState();
        }
      }, 150);
    } catch {
      // Speaking ring is optional enhancement
    }
  }

  private stopSpeakingDetector() {
    if (this.analyserTimer !== null) {
      window.clearInterval(this.analyserTimer);
      this.analyserTimer = null;
    }
    if (this.analyserCtx) {
      void this.analyserCtx.close().catch(() => {});
      this.analyserCtx = null;
    }
  }

  private getOrCreatePeer(peerId: string): RTCPeerConnection {
    const existing = this.peers.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(ICE_CONFIG);
    this.peers.set(peerId, pc);
    const audioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });

    if (this.localStream) {
      const [track] = this.localStream.getAudioTracks();
      if (track) {
        void audioTransceiver.sender.replaceTrack(track).catch(() => {
          this.onError?.('Không thể gửi âm thanh từ micro. Hãy tắt rồi bật lại micro.');
        });
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.socket) {
        this.socket.emit('voice:signal', {
          toPlayerId: peerId,
          signal: { type: 'candidate', candidate: ev.candidate },
        });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      let audio = this.remoteAudios.get(peerId);
      if (!audio) {
        audio = new Audio();
        audio.autoplay = true;
        this.remoteAudios.set(peerId, audio);
      }
      audio.srcObject = stream;
      this.applyRemoteVolume();
      void audio.play().catch(() => {});
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        this.peerRestarts.delete(peerId);
      } else if (pc.connectionState === 'failed') {
        // Rớt ICE (thường do NAT chặn đường P2P): thử khởi động lại ICE để dùng
        // lại TURN relay trước khi bỏ kết nối.
        this.restartPeer(peerId, pc);
      } else if (pc.connectionState === 'closed') {
        this.closePeer(peerId);
      }
    };

    return pc;
  }

  private restartPeer(peerId: string, pc: RTCPeerConnection) {
    if (this.peers.get(peerId) !== pc || pc.signalingState !== 'stable' || this.makingOffers.has(pc)) {
      return;
    }
    const attempts = this.peerRestarts.get(peerId) ?? 0;
    if (attempts >= 2) {
      this.closePeer(peerId);
      return;
    }
    this.peerRestarts.set(peerId, attempts + 1);
    void this.createAndSendOffer(peerId, pc, true);
  }

  private async createAndSendOffer(peerId: string, pc: RTCPeerConnection, iceRestart = false) {
    if (!this.socket || this.peers.get(peerId) !== pc || pc.signalingState !== 'stable' || this.makingOffers.has(pc)) {
      return;
    }
    this.makingOffers.add(pc);
    try {
      const offer = await pc.createOffer(
        iceRestart ? { iceRestart: true } : { offerToReceiveAudio: true }
      );
      if (this.peers.get(peerId) !== pc || pc.signalingState !== 'stable') return;
      await pc.setLocalDescription(offer);
      this.socket?.emit('voice:signal', {
        toPlayerId: peerId,
        signal: { type: 'offer', sdp: offer.sdp },
      });
    } catch {
      this.onError?.(
        iceRestart
          ? 'Không thể khôi phục kết nối micro với người chơi khác.'
          : 'Không thể khởi tạo kết nối micro với người chơi khác.'
      );
    } finally {
      this.makingOffers.delete(pc);
    }
  }

  private handlePeerJoined = ({ playerId }: { playerId: string }) => {
    if (!playerId || !this.myPlayerId || playerId === this.myPlayerId) return;
    if (typeof RTCPeerConnection === 'undefined') return;
    const pc = this.getOrCreatePeer(playerId);
    // Deterministic tie-breaker to avoid WebRTC glare
    if (this.myPlayerId > playerId) {
      void this.createAndSendOffer(playerId, pc);
    }
  };

  private handlePeerLeft = ({ playerId }: { playerId: string }) => {
    this.closePeer(playerId);
  };

  private handleSignal = async ({
    fromPlayerId,
    signal,
  }: {
    fromPlayerId: string;
    signal: { type?: string; sdp?: string; candidate?: RTCIceCandidateInit };
  }) => {
    if (!fromPlayerId || !signal || typeof RTCPeerConnection === 'undefined') return;
    const pc = this.getOrCreatePeer(fromPlayerId);
    try {
      if (signal.type === 'offer' && signal.sdp) {
        await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await this.flushPendingCandidates(fromPlayerId, pc);
        this.socket?.emit('voice:signal', {
          toPlayerId: fromPlayerId,
          signal: { type: 'answer', sdp: answer.sdp },
        });
      } else if (signal.type === 'answer' && signal.sdp) {
        await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
        await this.flushPendingCandidates(fromPlayerId, pc);
      } else if (signal.type === 'candidate' && signal.candidate) {
        if (pc.remoteDescription) {
          await pc.addIceCandidate(signal.candidate);
        } else {
          const pending = this.pendingCandidates.get(fromPlayerId) ?? [];
          pending.push(signal.candidate);
          this.pendingCandidates.set(fromPlayerId, pending);
        }
      }
    } catch {
      // Ignore stale ICE / SDP errors
    }
  };

  private async flushPendingCandidates(peerId: string, pc: RTCPeerConnection) {
    const pending = this.pendingCandidates.get(peerId);
    if (!pending?.length) return;
    this.pendingCandidates.delete(peerId);
    for (const candidate of pending) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        // Ignore candidates invalidated by a newer negotiation.
      }
    }
  }

  private closePeer(peerId: string) {
    this.pendingCandidates.delete(peerId);
    this.peerRestarts.delete(peerId);
    const pc = this.peers.get(peerId);
    if (pc) {
      pc.close();
      this.peers.delete(peerId);
    }
    const audio = this.remoteAudios.get(peerId);
    if (audio) {
      audio.pause();
      audio.srcObject = null;
      this.remoteAudios.delete(peerId);
    }
  }

  leaveRoom() {
    this.stopMicTest();
    this.stopSpeakingDetector();
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
    this.micOn = false;
    this.speaking = false;
    this.voiceChannel = 'public';
    this.roomCode = null;
    this.myPlayerId = null;
    this.onMicChange?.(false);
  }
}

export const voiceChat = new VoiceChatManager();
