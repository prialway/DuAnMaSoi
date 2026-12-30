import { AnimatePresence, motion } from 'framer-motion';
import {
  AudioLines,
  Check,
  Crosshair,
  Eye,
  Gavel,
  Heart,
  HeartHandshake,
  Mic,
  MicOff,
  Moon,
  Music,
  Pause,
  Play,
  RotateCcw,
  ScrollText,
  Send,
  Shield,
  Skull,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ROLE_DEFINITIONS,
  getDeathCauseLabel,
  getNightStepLabel,
  getPhaseLabel,
} from '../../shared/roles.ts';
import type { ChatChannel, PlayerView, PlayerViewPlayer, VerdictChoice } from '../../shared/types.ts';
import { soundEngine } from '../lib/audio.ts';
import type { VoicePeerState } from '../lib/voiceChat.ts';
import {
  DISCUSSION_TABLE_IMG,
  GameMasterPortrait,
  PlayerAvatarBadge,
  RoleArt,
  VILLAGE_DAY_IMG,
  VILLAGE_NIGHT_IMG,
} from './RoleArt.tsx';

const CHAT_CHANNEL_LABELS: Record<ChatChannel, string> = {
  public: 'Công khai',
  wolf: 'Đàn Sói',
  dead: 'Linh hồn',
  jailer: 'Phòng giam',
  lovers: 'Tình nhân',
  narrator: 'Quản trò',
};

const CHAT_CHANNEL_HINTS: Record<ChatChannel, string> = {
  public: 'cả làng',
  wolf: 'riêng đàn Sói',
  dead: 'cõi linh hồn',
  jailer: 'riêng phòng giam',
  lovers: 'riêng hai người yêu nhau',
  narrator: 'quản trò',
};

function useCountdown(phaseEndsAt: number | null, pausedRemainingMs: number | null, paused: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const tick = () => {
      if (paused) {
        setSeconds(pausedRemainingMs ? Math.max(0, Math.ceil(pausedRemainingMs / 1000)) : 0);
        return;
      }
      if (!phaseEndsAt) {
        setSeconds(0);
        return;
      }
      setSeconds(Math.max(0, Math.ceil((phaseEndsAt - Date.now()) / 1000)));
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [phaseEndsAt, pausedRemainingMs, paused]);
  return seconds;
}

export function GameTableView({
  view,
  micOn,
  voiceStates,
  micTestOn,
  micLevel,
  peerVolumes,
  peerMuted,
  onToggleMicTest,
  onPeerVolume,
  onPeerMute,
  narratorVoiceEnabled,
  narratorSpeaking,
  onToggleMic,
  onToggleNarratorVoice,
  seerBanner,
  onClearSeerBanner,
  onNightAction,
  onVote,
  onVerdictVote,
  onHunterShoot,
  onSendChat,
  onTogglePause,
  onSkipDiscussion,
  onReplayLobby,
  onStartRematch,
  onGoHome,
  onCreateNewRoom,
  muted,
  onToggleMute,
  volume,
  onVolumeChange,
  reducedMotion,
  onToggleMotion,
}: {
  view: PlayerView;
  micOn: boolean;
  voiceStates: Record<string, VoicePeerState>;
  micTestOn: boolean;
  micLevel: number;
  peerVolumes: Record<string, number>;
  peerMuted: Record<string, boolean>;
  onToggleMicTest: () => void;
  onPeerVolume: (peerId: string, level: number) => void;
  onPeerMute: (peerId: string) => void;
  narratorVoiceEnabled: boolean;
  narratorSpeaking: boolean;
  onToggleMic: () => void;
  onToggleNarratorVoice: () => void;
  seerBanner: { targetName: string; isWolf: boolean; title?: string } | null;
  onClearSeerBanner: () => void;
  onNightAction: (payload: Record<string, unknown>) => void;
  onVote: (targetId: string) => void;
  onVerdictVote: (choice: VerdictChoice) => void;
  onHunterShoot: (targetId: string) => void;
  onSendChat: (channel: ChatChannel, text: string) => void;
  onTogglePause: () => void;
  onSkipDiscussion: () => void;
  onReplayLobby: () => void;
  onStartRematch: () => void;
  onGoHome: () => void;
  onCreateNewRoom: () => void;
  muted: boolean;
  onToggleMute: () => void;
  volume: number;
  onVolumeChange: (v: number) => void;
  reducedMotion: boolean;
  onToggleMotion: () => void;
}) {
  const timeLeft = useCountdown(view.phaseEndsAt, view.pausedRemainingMs, view.paused);
  const [selectedTargets, setSelectedTargets] = useState<string[]>([]);
  const [witchSaveChoice, setWitchSaveChoice] = useState(false);
  const [witchPoisonTarget, setWitchPoisonTarget] = useState<string | null>(null);
  const [jailerShootChoice, setJailerShootChoice] = useState(false);
  const [chatChannel, setChatChannel] = useState<ChatChannel>('public');
  const [chatInput, setChatInput] = useState('');
  const [roleFlipped, setRoleFlipped] = useState(false);
  const [summaryTab, setSummaryTab] = useState<'players' | 'nights' | 'votes'>('players');
  const [gameOverSummaryOpen, setGameOverSummaryOpen] = useState(view.phase === 'GAME_OVER');
  const chatEndRef = useRef<HTMLDivElement>(null);

  const isHost = view.hostId === view.myPlayerId;
  const me = view.players.find((p) => p.id === view.myPlayerId);
  const myRoleDef = view.myRole ? ROLE_DEFINITIONS[view.myRole] : null;
  const isNight = view.phase === 'NIGHT' || view.phase === 'ROLE_REVEAL';
  const canSpeak =
    view.phase === 'GAME_OVER' ||
    (Boolean(me?.alive) &&
      (view.phase !== 'NIGHT' ||
        view.allowedChannels.includes('wolf') ||
        Boolean(view.myJailerTargetId)));

  useEffect(() => {
    soundEngine.setAmbientMode(isNight ? 'night' : 'day');
  }, [isNight]);

  // Reset local selections when phase or night step changes
  useEffect(() => {
    setSelectedTargets([]);
    setWitchSaveChoice(false);
    setWitchPoisonTarget(null);
    setJailerShootChoice(false);
  }, [view.phase, view.nightStep, view.dayNumber]);

  // Flip role card automatically after brief suspense on ROLE_REVEAL
  useEffect(() => {
    if (view.phase === 'ROLE_REVEAL') {
      setRoleFlipped(false);
      const t = setTimeout(() => {
        setRoleFlipped(true);
        soundEngine.playCardFlip();
      }, 650);
      return () => clearTimeout(t);
    }
    setRoleFlipped(true);
  }, [view.phase]);

  useEffect(() => {
    setGameOverSummaryOpen(view.phase === 'GAME_OVER');
  }, [view.phase]);

  // Switch chat channel gracefully if current channel becomes disallowed
  useEffect(() => {
    if (!view.allowedChannels.includes(chatChannel)) {
      setChatChannel(view.allowedChannels[0] ?? 'public');
    }
  }, [view.allowedChannels, chatChannel]);

  const visibleMessages = useMemo(
    () => view.chat.filter((m) => m.channel === chatChannel),
    [view.chat, chatChannel]
  );

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleMessages.length, chatChannel]);

  const canSendInCurrentChannel = useMemo(() => {
    if (!me) return false;
    if (chatChannel === 'narrator') return false;
    if (view.phase === 'GAME_OVER') return chatChannel === 'public';
    if (chatChannel === 'dead') return !me.alive;
    if (chatChannel === 'wolf') {
      return me.alive && view.phase === 'NIGHT' && view.allowedChannels.includes('wolf');
    }
    if (chatChannel === 'jailer') {
      return view.phase === 'NIGHT' && view.allowedChannels.includes('jailer');
    }
    if (chatChannel === 'lovers') {
      return view.allowedChannels.includes('lovers');
    }
    if (view.phase === 'DEFENSE') {
      return me.alive && view.verdict?.nomineeId === view.myPlayerId;
    }
    return me.alive && (view.phase === 'DISCUSSION' || view.phase === 'VOTING');
  }, [me, chatChannel, view.phase, view.allowedChannels, view.verdict]);

  const handleSeatClick = (target: PlayerViewPlayer) => {
    const isMediumStep = Boolean(
      view.nightPrompt && !view.nightPrompt.submitted && view.nightPrompt.step === 'MEDIUM'
    );
    if (!target.alive && !isMediumStep) return;

    // Voting phase click
    if (view.canVote) {
      if (!target.alive) return;
      if (!view.config.allowSelfVote && target.id === view.myPlayerId) return;
      if (view.revoteCandidates && !view.revoteCandidates.includes(target.id)) return;
      soundEngine.playVoteLock();
      onVote(target.id);
      return;
    }

    // Hunter revenge shot
    if (view.isHunterResolving && target.alive && target.id !== view.myPlayerId) {
      soundEngine.playClick();
      onHunterShoot(target.id);
      return;
    }

    // Active Night Action targeting
    if (view.nightPrompt && !view.nightPrompt.submitted) {
      const step = view.nightPrompt.step;
      if (!view.nightPrompt.eligibleTargetIds.includes(target.id)) return;
      soundEngine.playClick();

      if (step === 'CUPID' || step === 'DETECTIVE' || step === 'PIPER') {
        setSelectedTargets((prev) => {
          if (prev.includes(target.id)) return prev.filter((id) => id !== target.id);
          if (prev.length >= 2) return [prev[1], target.id];
          return [...prev, target.id];
        });
      } else if (step === 'WEREWOLF' && view.nightPrompt.wolfDoubleKill) {
        setSelectedTargets((prev) => {
          if (prev.includes(target.id)) return prev.filter((id) => id !== target.id);
          if (prev.length >= 2) return [prev[1], target.id];
          return [...prev, target.id];
        });
      } else if (step === 'WITCH') {
        if (!view.nightPrompt.witchPoisonAvailable) return;
        setWitchPoisonTarget((prev) => (prev === target.id ? null : target.id));
        if (!view.config.witchCanUseBothSameNight) setWitchSaveChoice(false);
      } else {
        setSelectedTargets([target.id]);
      }
    }
  };

  const confirmNightAction = () => {
    if (!view.nightPrompt || view.nightPrompt.submitted) return;
    const step = view.nightPrompt.step;
    soundEngine.playVoteLock();

    if (step === 'CUPID') {
      if (selectedTargets.length === 2) {
        onNightAction({ action: 'cupid', pairIds: [selectedTargets[0], selectedTargets[1]] });
      }
    } else if (step === 'WILD_CHILD') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'wild_child', targetId: selectedTargets[0] });
      }
    } else if (step === 'DOPPELGANGER') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'doppelganger', targetId: selectedTargets[0] });
      }
    } else if (step === 'WEREWOLF') {
      if (selectedTargets[0]) {
        onNightAction({
          action: 'wolf_bite',
          targetId: selectedTargets[0],
          secondaryTargetId: selectedTargets[1] ?? undefined,
        });
      }
    } else if (step === 'BIG_BAD_WOLF') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'big_bad_wolf', targetId: selectedTargets[0] });
      }
    } else if (step === 'WHITE_WOLF') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'white_wolf', targetId: selectedTargets[0] });
      }
    } else if (step === 'SERIAL_KILLER') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'serial_killer', targetId: selectedTargets[0] });
      }
    } else if (step === 'PIPER') {
      if (selectedTargets.length >= 1) {
        onNightAction({ action: 'piper', pairIds: selectedTargets.slice(0, 2) });
      }
    } else if (step === 'GUARD') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'guard', targetId: selectedTargets[0] });
      }
    } else if (step === 'DEFENDER') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'defender', targetId: selectedTargets[0] });
      }
    } else if (step === 'PRIEST') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'priest', targetId: selectedTargets[0] });
      }
    } else if (step === 'SEER') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'seer', targetId: selectedTargets[0] });
      }
    } else if (step === 'MEDIUM') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'medium', targetId: selectedTargets[0] });
      }
    } else if (step === 'DETECTIVE') {
      if (selectedTargets.length === 2) {
        onNightAction({ action: 'detective', pairIds: [selectedTargets[0], selectedTargets[1]] });
      }
    } else if (step === 'MOON_MAIDEN') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'moon_maiden', targetId: selectedTargets[0] });
      }
    } else if (step === 'JAILER') {
      if (selectedTargets[0]) {
        onNightAction({ action: 'jailer', targetId: selectedTargets[0], shoot: jailerShootChoice });
      }
    } else if (step === 'WITCH') {
      onNightAction({
        action: 'witch',
        save: witchSaveChoice,
        poisonTargetId: witchPoisonTarget,
      });
    }
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !canSendInCurrentChannel) return;
    onSendChat(chatChannel, text);
    setChatInput('');
  };

  const seatHighlight = (p: PlayerViewPlayer): string => {
    const isEligibleNight = Boolean(
      view.nightPrompt &&
        !view.nightPrompt.submitted &&
        view.nightPrompt.eligibleTargetIds.includes(p.id)
    );
    if (selectedTargets.includes(p.id) || witchPoisonTarget === p.id) {
      return 'border-[#D9B66F] bg-[#D9B66F]/18 ring-2 ring-[#D9B66F]/60 cursor-pointer';
    }
    if (!p.alive) {
      if (isEligibleNight && view.nightPrompt?.step === 'MEDIUM') {
        return 'border-[#7564D8]/80 bg-[#1B1730]/90 hover:border-[#D9B66F] cursor-pointer';
      }
      return 'border-[#B83D4B]/30 bg-[#0D0F16]/75 opacity-62';
    }
    if (
      (view.phase === 'DEFENSE' || view.phase === 'VERDICT_VOTE') &&
      view.verdict?.nomineeId === p.id
    ) {
      return 'border-[#B83D4B] bg-[#3A141E]/92 ring-2 ring-[#D9B66F] shadow-[0_0_26px_rgba(184,61,75,0.65)] animate-pulse';
    }
    if (view.canVote && view.myVoteTarget === p.id) {
      return 'border-[#B83D4B] bg-[#B83D4B]/20 ring-2 ring-[#B83D4B]/55';
    }
    if (isEligibleNight) {
      return 'border-[#7564D8]/60 bg-[#151A2B]/90 hover:border-[#D9B66F] cursor-pointer';
    }
    if (
      view.canVote &&
      (view.config.allowSelfVote || p.id !== view.myPlayerId) &&
      (!view.revoteCandidates || view.revoteCandidates.includes(p.id))
    ) {
      return 'border-[#D9B66F]/40 bg-[#171C2C]/90 hover:border-[#B83D4B] cursor-pointer';
    }
    if (view.isHunterResolving && p.id !== view.myPlayerId) {
      return 'border-[#B83D4B]/65 bg-[#1C1420]/90 hover:border-[#D9B66F] cursor-pointer';
    }
    if (p.id === view.myPlayerId) {
      return 'border-[#7564D8]/65 bg-[#191E30]/90';
    }
    return 'border-[#F1EBDD]/15 bg-[#141824]/88';
  };

  // Circle coordinates around the center village tableau for desktop
  const getSeatPositionStyle = (index: number, total: number) => {
    const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
    const rx = 43;
    const ry = 40;
    const x = 50 + Math.cos(angle) * rx;
    const y = 50 + Math.sin(angle) * ry;
    return {
      left: `${x}%`,
      top: `${y}%`,
      transform: 'translate(-50%, -50%)',
    };
  };

  return (
    <div className="relative z-10 mx-auto flex min-h-[calc(100vh-73px)] w-full max-w-[1440px] flex-col gap-4 px-4 py-4 lg:px-6">
      {/* Top Match Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#D9B66F]/25 bg-[#10131C]/82 px-4 py-2.5 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="flex items-center gap-1.5 font-display font-bold tracking-wider text-[#F1EBDD]">
            {isNight ? (
              <Moon className="h-4 w-4 text-[#7564D8]" />
            ) : (
              <Sun className="h-4 w-4 text-[#D9B66F]" />
            )}
            {getPhaseLabel(view.phase)}
          </span>
          <span className="text-[#F1EBDD]/35">·</span>
          <span className="font-mono text-xs tabular-nums text-[#D9B66F]">
            {view.dayNumber > 0 ? `Ngày ${view.dayNumber}` : 'Khởi đầu'}
          </span>
          {view.phase === 'NIGHT' && view.nightStep && (
            <>
              <span className="text-[#F1EBDD]/35">·</span>
              <span className="text-xs font-medium text-[#B9ACF5]">
                {getNightStepLabel(view.nightStep)}
              </span>
            </>
          )}
          <span className="text-[#F1EBDD]/35">·</span>
          <span className="font-mono text-xs tabular-nums text-[#F1EBDD]/70">
            Phòng {view.roomCode}
          </span>
          {view.villagePowersDisabled && (
            <>
              <span className="text-[#F1EBDD]/35">·</span>
              <span className="text-xs font-semibold text-[#F4B4BC]">Năng lực Dân bị phong ấn</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {view.phase !== 'GAME_OVER' && (
            <div className="flex items-center gap-1.5 rounded-sm border border-[#D9B66F]/35 bg-[#161B29] px-3 py-1 font-mono text-sm font-semibold tabular-nums text-[#D9B66F]">
              <span>{view.paused ? 'TẠM DỪNG' : `${timeLeft}s`}</span>
            </div>
          )}
          {isHost && view.phase === 'DISCUSSION' && (
            <button
              type="button"
              onClick={onSkipDiscussion}
              className="cursor-pointer rounded-sm border border-[#D9B66F]/45 bg-[#191E2F] px-3 py-1 text-xs font-medium text-[#F1EBDD] hover:border-[#D9B66F]"
            >
              Chuyển bỏ phiếu
            </button>
          )}
          {isHost && view.phase !== 'GAME_OVER' && view.phase !== 'LOBBY' && (
            <button
              type="button"
              onClick={onTogglePause}
              title={view.paused ? 'Tiếp tục trận đấu' : 'Tạm dừng trận đấu'}
              className="flex cursor-pointer items-center gap-1 rounded-sm border border-[#F1EBDD]/20 bg-[#191E2F] px-2.5 py-1 text-xs text-[#F1EBDD] hover:border-[#D9B66F]"
            >
              {view.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMic}
            disabled={!canSpeak}
            title={
              !canSpeak
                ? 'Bạn chưa thể bật micro trong giai đoạn hiện tại'
                : micOn
                  ? 'Tắt micro của bạn'
                  : 'Bật micro nói chuyện trong trận'
            }
            className={`flex cursor-pointer items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
              micOn
                ? 'border-[#D9B66F] bg-[#D9B66F]/22 text-[#F1EBDD]'
                : 'border-[#F1EBDD]/20 bg-[#191E2F] text-[#F1EBDD]/82 hover:border-[#D9B66F]/65'
            }`}
          >
            {micOn ? <Mic className="h-3.5 w-3.5 text-[#D9B66F]" /> : <MicOff className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{micOn ? 'Mic Bật' : 'Mic Tắt'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleMicTest}
            className="flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#F1EBDD]/20 bg-[#191E2F] px-2.5 py-1 text-xs font-semibold text-[#F1EBDD]/82"
          >
            <AudioLines className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{micTestOn ? 'Dừng Test' : 'Test Mic'}</span>
          </button>
          {micTestOn && (
            <div className="flex h-7 w-20 items-center gap-1 rounded-sm border border-[#7564D8]/35 bg-[#0E1119] px-2">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#252A3A]">
                <div
                  className="h-full rounded-full bg-[#D9B66F]"
                  style={{ width: `${Math.round(micLevel * 100)}%` }}
                />
              </div>
              <span className="text-[10px] tabular-nums text-[#D9B66F]">{Math.round(micLevel * 100)}%</span>
            </div>
          )}
          <button
            type="button"
            onClick={onToggleNarratorVoice}
            title={narratorVoiceEnabled ? 'Tắt giọng đọc quản trò nữ' : 'Bật giọng đọc quản trò nữ'}
            className={`flex cursor-pointer items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors ${
              narratorVoiceEnabled
                ? 'border-[#7564D8]/80 bg-[#7564D8]/24 text-[#F1EBDD]'
                : 'border-[#F1EBDD]/20 bg-[#191E2F] text-[#F1EBDD]/60 hover:border-[#7564D8]/60'
            }`}
          >
            <AudioLines className={`h-3.5 w-3.5 ${narratorSpeaking ? 'text-[#D9B66F] animate-pulse' : ''}`} />
            <span className="hidden md:inline">
              {narratorVoiceEnabled ? 'Giọng nữ' : 'Tắt giọng'}
            </span>
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
              className="cursor-pointer rounded-sm border border-[#F1EBDD]/15 bg-[#191E2F] p-1.5 text-[#F1EBDD]/80 hover:border-[#D9B66F]"
            >
              {muted || volume <= 0.01 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="Âm lượng"
              className="hidden h-1 w-16 cursor-pointer accent-[#D9B66F] sm:block"
            />
          </div>
          <button
            type="button"
            onClick={onToggleMotion}
            className="hidden cursor-pointer rounded-sm border border-[#F1EBDD]/15 bg-[#191E2F] px-2.5 py-1 text-xs text-[#F1EBDD]/75 hover:border-[#D9B66F] sm:inline-block"
          >
            {reducedMotion ? 'Giảm hiệu ứng' : 'Hiệu ứng bật'}
          </button>
        </div>
      </div>

      {/* Main Arena + Right Side Role & Intel Rail */}
      <div className="grid flex-1 gap-4 xl:grid-cols-[1fr_360px]">
        {/* Left: Village Game Table + Bottom Chat & Log */}
        <div className="flex flex-col gap-4">
          {/* Ornate Painted Discussion Table Arena (Desktop) */}
          <div className="relative hidden min-h-[540px] w-full overflow-hidden rounded-md border border-[#D9B66F]/45 bg-[#0C0F18] shadow-[0_24px_80px_rgba(0,0,0,0.68)] md:block lg:min-h-[600px]">
            {/* Full-bleed painted gothic council table */}
            <img
              src={DISCUSSION_TABLE_IMG}
              alt="Bàn thảo luận Ma Sói"
              referrerPolicy="no-referrer"
              className={`absolute inset-0 h-full w-full object-cover transition-all duration-1000 ${
                isNight ? 'brightness-[0.68] saturate-[1.05]' : 'brightness-[0.95] saturate-[1.12]'
              }`}
            />
            {/* Ambient candle & phase lighting overlays */}
            <div
              className={`pointer-events-none absolute inset-0 transition-colors duration-1000 ${
                isNight
                  ? 'bg-[radial-gradient(circle_at_50%_48%,rgba(16,19,28,0.28)_0%,rgba(12,15,28,0.62)_58%,rgba(8,10,16,0.92)_100%)]'
                  : 'bg-[radial-gradient(circle_at_50%_48%,rgba(44,30,16,0.16)_0%,rgba(18,16,24,0.48)_62%,rgba(10,12,18,0.86)_100%)]'
              }`}
            />
            <div className="pointer-events-none absolute inset-0 anim-lantern bg-[radial-gradient(circle_at_50%_50%,rgba(217,182,111,0.14)_0%,transparent_54%)]" />
            {/* Decorative inlaid gold halo around center council zone */}
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-[60%] w-[48%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#D9B66F]/35 shadow-[0_0_60px_rgba(217,182,111,0.18),inset_0_0_50px_rgba(8,10,16,0.65)]" />

            {/* Central Game Master & Narration Medallion */}
            <div className="absolute left-1/2 top-1/2 flex w-[43%] max-w-[460px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-2xl border border-[#D9B66F]/40 bg-[#0D101B]/72 px-6 py-5 text-center shadow-[0_12px_48px_rgba(0,0,0,0.65)] backdrop-blur-[6px]">
              <div className="mb-2.5 shrink-0">
                <GameMasterPortrait size={84} speaking={narratorSpeaking} />
              </div>
              <p className="font-display text-sm font-bold uppercase tracking-[0.2em] text-[#F0D89E] lg:text-base">
                {view.phase === 'NIGHT' && view.nightStep
                  ? getNightStepLabel(view.nightStep)
                  : getPhaseLabel(view.phase)}
              </p>
              <p className="font-lore mt-2 max-w-[96%] text-xl font-semibold leading-snug text-[#FBF7EE] drop-shadow lg:text-2xl">
                {view.narrationText}
              </p>
              {view.wolfDoubleKillActive && view.phase === 'NIGHT' && (
                <p className="mt-2 text-sm font-semibold text-[#F4B4BC]">
                  Cơn thịnh nộ Sói con: 2 mục tiêu đêm nay
                </p>
              )}
              {view.lastVoteResult && view.phase === 'VOTE_RESULT' && (
                <p className="mt-2 text-sm font-semibold text-[#D9B66F]">
                  {view.lastVoteResult.message}
                </p>
              )}
              {view.phase === 'DAY_ANNOUNCEMENT' && view.lastNightDeaths.length > 0 && (
                <div className="mt-2 text-sm font-medium text-[#F4B4BC]">
                  {view.lastNightDeaths.map((d) => (
                    <p key={d.playerId}>
                      {d.playerName} · {getDeathCauseLabel(d.cause)}
                      {d.roleRevealed ? ` (${ROLE_DEFINITIONS[d.roleRevealed].name})` : ''}
                    </p>
                  ))}
                </div>
              )}
            </div>

            {/* Orbiting Seats */}
            {view.players.map((p, idx) => {
              const vState = voiceStates[p.id];
              const isSpeaking = Boolean(vState?.speaking && p.alive);
              const isMicLive = Boolean(vState?.micOn && !p.isBot && p.alive);
              return (
              <motion.button
                key={p.id}
                type="button"
                layout
                onClick={() => handleSeatClick(p)}
                style={getSeatPositionStyle(idx, view.players.length)}
                className={`absolute flex w-[150px] flex-col items-center rounded-md border px-2.5 py-2.5 text-center shadow-[0_10px_28px_rgba(0,0,0,0.55)] transition-all backdrop-blur-md ${seatHighlight(
                  p
                )}`}
              >
                <div className="relative">
                  <PlayerAvatarBadge
                    avatarId={p.avatarId}
                    size={54}
                    dead={!p.alive}
                    speaking={isSpeaking}
                  />
                  {isMicLive && (
                    <span
                      title={isSpeaking ? 'Đang nói' : 'Mic đang bật'}
                      className={`absolute -left-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full border border-[#10131C] ${
                        isSpeaking ? 'bg-[#D9B66F] text-[#10131C]' : 'bg-[#7564D8] text-[#F1EBDD]'
                      }`}
                    >
                      <Mic className="h-3 w-3" />
                    </span>
                  )}
                  {!p.alive && (
                    <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#B83D4B] text-[#F1EBDD]">
                      <Skull className="h-3.5 w-3.5" />
                    </span>
                  )}
                  {p.isLoverWithMe && (
                    <span className="absolute -left-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#B83D4B] text-[#F1EBDD]">
                      <Heart className="h-3.5 w-3.5 fill-current" />
                    </span>
                  )}
                  {p.enchantedByMe && (
                    <span
                      title="Đã bị thôi miên"
                      className="absolute -bottom-1 -left-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#D9B66F] text-[#10131C]"
                    >
                      <Music className="h-3 w-3" />
                    </span>
                  )}
                  {p.voteCount > 0 &&
                    (view.phase === 'VOTE_RESULT' ||
                      (view.phase === 'VOTING' && !view.config.secretVoting)) && (
                      <span className="absolute -bottom-1 -right-2 rounded-sm bg-[#B83D4B] px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-[#F1EBDD]">
                        {p.voteCount}
                      </span>
                    )}
                  {view.phase === 'VOTING' && view.config.secretVoting && p.hasVoted && (
                    <span
                      title="Đã bỏ phiếu"
                      className="absolute -bottom-1 -right-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#7564D8] text-[#F1EBDD]"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>
                <p className="mt-1.5 max-w-full truncate text-sm font-bold text-[#FBF7EE]">
                  {p.name}
                  {p.id === view.myPlayerId ? ' (bạn)' : ''}
                </p>
                <p className="max-w-full truncate text-xs font-medium text-[#E5CA8D]">
                  {p.role
                    ? `${ROLE_DEFINITIONS[p.role].name}${p.roleTag === 'WOLF_ALLY' ? ' · Bầy' : ''}`
                    : p.alive
                      ? 'Còn sống'
                      : 'Đã chết'}
                </p>
              </motion.button>
              );
            })}
          </div>

          {/* Mobile/Tablet Responsive Seat Grid */}
          <div className="space-y-3 md:hidden">
            <div className="relative overflow-hidden rounded-md border border-[#D9B66F]/45 p-5 text-center shadow-xl">
              <img
                src={DISCUSSION_TABLE_IMG || (isNight ? VILLAGE_NIGHT_IMG : VILLAGE_DAY_IMG)}
                alt="Bàn thảo luận Ma Sói"
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-cover opacity-55"
              />
              <div className="absolute inset-0 bg-[#0D101B]/60" />
              <div className="relative flex flex-col items-center">
                <GameMasterPortrait size={66} speaking={narratorSpeaking} />
                <p className="mt-2 font-display text-sm font-bold uppercase tracking-widest text-[#F0D89E]">
                  {view.phase === 'NIGHT' && view.nightStep
                    ? getNightStepLabel(view.nightStep)
                    : getPhaseLabel(view.phase)}
                </p>
                <p className="font-lore mt-1.5 text-xl font-semibold text-[#FBF7EE]">
                  {view.narrationText}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {view.players.map((p) => {
                const vState = voiceStates[p.id];
                const isSpeaking = Boolean(vState?.speaking && p.alive);
                const isMicLive = Boolean(vState?.micOn && !p.isBot && p.alive);
                return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSeatClick(p)}
                  className={`flex items-center gap-2.5 rounded-sm border p-2.5 text-left ${seatHighlight(p)}`}
                >
                  <div className="relative shrink-0">
                    <PlayerAvatarBadge
                      avatarId={p.avatarId}
                      size={38}
                      dead={!p.alive}
                      speaking={isSpeaking}
                    />
                    {isMicLive && (
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-[#10131C] ${
                          isSpeaking ? 'bg-[#D9B66F] text-[#10131C]' : 'bg-[#7564D8] text-[#F1EBDD]'
                        }`}
                      >
                        <Mic className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[#F1EBDD]">{p.name}</p>
                    <p className="truncate text-[10px] text-[#D9B66F]">
                      {p.role ? ROLE_DEFINITIONS[p.role].name : p.alive ? 'Còn sống' : 'Đã chết'}
                    </p>
                    {p.voteCount > 0 &&
                      (view.phase === 'VOTE_RESULT' || !view.config.secretVoting) && (
                        <p className="font-mono text-[10px] text-[#F4B4BC]">{p.voteCount} phiếu</p>
                      )}
                    {view.phase === 'VOTING' && view.config.secretVoting && p.hasVoted && (
                      <p className="text-[10px] text-[#B9ACF5]">Đã bỏ phiếu</p>
                    )}
                    {p.enchantedByMe && (
                      <p className="text-[10px] text-[#D9B66F]">Đã thôi miên</p>
                    )}
                  </div>
                </button>
                );
              })}
            </div>
          </div>

          {view.players.some((player) => player.id !== view.myPlayerId && !player.isBot && voiceStates[player.id]?.micOn) && (
            <div className="flex flex-wrap items-center gap-3 rounded-sm border border-[#D9B66F]/20 bg-[#121622]/85 px-3 py-2">
              <span className="text-xs font-semibold text-[#D9B66F]">Âm lượng người chơi:</span>
              {view.players
                .filter((player) => player.id !== view.myPlayerId && !player.isBot && voiceStates[player.id]?.micOn)
                .map((player) => (
                  <div key={player.id} className="flex items-center gap-1.5">
                    <span className="max-w-24 truncate text-xs text-[#F1EBDD]/75">{player.name}</span>
                    <button
                      type="button"
                      onClick={() => onPeerMute(player.id)}
                      aria-label={peerMuted[player.id] ? `Bật tiếng ${player.name}` : `Tắt tiếng ${player.name}`}
                      className="cursor-pointer text-[#F1EBDD]/65 hover:text-[#D9B66F]"
                    >
                      {peerMuted[player.id] ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={peerMuted[player.id] ? 0 : (peerVolumes[player.id] ?? 1)}
                      onChange={(event) => onPeerVolume(player.id, Number(event.target.value))}
                      aria-label={`Âm lượng mic của ${player.name}`}
                      className="h-1 w-16 cursor-pointer accent-[#D9B66F]"
                    />
                  </div>
                ))}
            </div>
          )}

          {/* Active Action Banners (Night / Voting / Hunter) */}
          <AnimatePresence mode="wait">
            {view.nightPrompt && !view.nightPrompt.submitted && (
              <motion.section
                key={`night-${view.nightPrompt.step}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="rounded-sm border border-[#D9B66F]/55 bg-[#151828]/94 p-4 shadow-lg backdrop-blur-md"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display flex items-center gap-2 text-base font-bold text-[#D9B66F]">
                      <Sparkles className="h-4 w-4" />
                      {view.nightPrompt.title}
                    </h3>
                    <p className="mt-1 text-sm text-[#F1EBDD]/85">{view.nightPrompt.instruction}</p>
                  </div>

                  {/* Special controls per step */}
                  {view.nightPrompt.step === 'LITTLE_GIRL' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onNightAction({ action: 'little_girl', peek: false })}
                        className="cursor-pointer rounded-sm border border-[#F1EBDD]/25 bg-[#0E111A] px-4 py-2 text-xs font-semibold text-[#F1EBDD] hover:border-[#D9B66F]"
                      >
                        Ngủ yên
                      </button>
                      <button
                        type="button"
                        onClick={() => onNightAction({ action: 'little_girl', peek: true })}
                        className="flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#D9B66F] bg-[#7564D8] px-4 py-2 text-xs font-semibold text-[#F1EBDD] hover:bg-[#8776E8]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Hé mắt nhìn trộm
                      </button>
                    </div>
                  )}
                  {view.nightPrompt.step === 'ALPHA_WOLF' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onNightAction({ action: 'skip' })}
                        className="cursor-pointer rounded-sm border border-[#F1EBDD]/25 bg-[#0E111A] px-4 py-2 text-xs font-semibold text-[#F1EBDD] hover:border-[#D9B66F]"
                      >
                        Không lây nhiễm
                      </button>
                      {view.nightPrompt.alphaInfectAvailable && view.nightPrompt.wolfVictimPreview && (
                        <button
                          type="button"
                          onClick={() => onNightAction({ action: 'alpha_infect', infect: true })}
                          className="cursor-pointer rounded-sm border border-[#B83D4B] bg-[#B83D4B] px-4 py-2 text-xs font-semibold text-[#F1EBDD] hover:bg-[#C94B5A]"
                        >
                          Lây nhiễm {view.nightPrompt.wolfVictimPreview.name}
                        </button>
                      )}
                    </div>
                  )}
                  {view.nightPrompt.step === 'JAILER' && (
                    <button
                      type="button"
                      disabled={!view.nightPrompt.jailerShotAvailable}
                      onClick={() => setJailerShootChoice((choice) => !choice)}
                      className={`cursor-pointer rounded-sm border px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45 ${
                        jailerShootChoice
                          ? 'border-[#B83D4B] bg-[#B83D4B]/25 text-[#F4B4BC]'
                          : 'border-[#F1EBDD]/25 bg-[#0E111A] text-[#F1EBDD]'
                      }`}
                    >
                      {jailerShootChoice ? 'Bắn mục tiêu đêm nay' : 'Cầm tù, không bắn'}
                    </button>
                  )}
                </div>

                {view.nightPrompt.step === 'WITCH' && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    {view.nightPrompt.witchSaveAvailable ? (
                      view.nightPrompt.wolfVictimPreview ? (
                        <button
                          type="button"
                          disabled={
                            !view.nightPrompt.witchCanSelfSave &&
                            view.nightPrompt.wolfVictimPreview.id === view.myPlayerId
                          }
                          onClick={() => {
                            setWitchSaveChoice((v) => !v);
                            if (!view.config.witchCanUseBothSameNight) setWitchPoisonTarget(null);
                          }}
                          className={`cursor-pointer rounded-sm border px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-45 ${
                            witchSaveChoice
                              ? 'border-[#D9B66F] bg-[#D9B66F]/25 text-[#F1EBDD]'
                              : 'border-[#D9B66F]/45 bg-[#0E111A] text-[#D9B66F]'
                          }`}
                        >
                          {witchSaveChoice ? '✓ Đã chọn cứu ' : 'Dùng bình cứu: '}
                          {view.nightPrompt.wolfVictimPreview.name}
                        </button>
                      ) : (
                        <span className="text-xs text-[#F1EBDD]/65">
                          Đêm nay chưa có nạn nhân Sói để cứu.
                        </span>
                      )
                    ) : (
                      <span className="text-xs text-[#F1EBDD]/45">Bình cứu đã hết</span>
                    )}

                    <span className="text-xs text-[#F1EBDD]/75">
                      {view.nightPrompt.witchPoisonAvailable
                        ? witchPoisonTarget
                          ? `Sẽ đầu độc: ${
                              view.players.find((p) => p.id === witchPoisonTarget)?.name ?? ''
                            }`
                          : 'Nhấn vào 1 người trên bàn để chọn đầu độc (tùy chọn)'
                        : 'Bình độc đã hết'}
                    </span>

                    <button
                      type="button"
                      onClick={confirmNightAction}
                      className="ml-auto cursor-pointer rounded-sm border border-[#D9B66F] bg-[#7564D8] px-5 py-2 text-xs font-semibold text-[#F1EBDD] hover:bg-[#8776E8]"
                    >
                      Xác nhận & Kết thúc lượt
                    </button>
                  </div>
                )}

                {view.nightPrompt.step !== 'LITTLE_GIRL' &&
                  view.nightPrompt.step !== 'WITCH' &&
                  view.nightPrompt.step !== 'ALPHA_WOLF' && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-[#D9B66F]">
                        {selectedTargets.length > 0
                          ? `Đang chọn: ${selectedTargets
                              .map((id) => view.players.find((p) => p.id === id)?.name)
                              .filter(Boolean)
                              .join(', ')}`
                          : view.nightPrompt.step === 'MEDIUM'
                            ? 'Hãy nhấn vào một người ĐÃ CHẾT trên bàn chơi để gọi hồn.'
                            : 'Hãy nhấn trực tiếp vào avatar trên bàn chơi để chọn mục tiêu.'}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onNightAction({ action: 'skip' })}
                          className="cursor-pointer rounded-sm border border-[#F1EBDD]/20 bg-[#0E111A] px-3.5 py-2 text-xs text-[#F1EBDD]/78 hover:border-[#F1EBDD]/50"
                        >
                          Bỏ qua
                        </button>
                        <button
                          type="button"
                          disabled={
                            view.nightPrompt.step === 'CUPID' || view.nightPrompt.step === 'DETECTIVE'
                              ? selectedTargets.length !== 2
                              : selectedTargets.length < 1
                          }
                          onClick={confirmNightAction}
                          className="cursor-pointer rounded-sm border border-[#D9B66F] bg-[#7564D8] px-5 py-2 text-xs font-semibold text-[#F1EBDD] hover:bg-[#8776E8] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Xác nhận
                        </button>
                      </div>
                    </div>
                  )}
              </motion.section>
            )}

            {view.nightPrompt && view.nightPrompt.submitted && (
              <div className="rounded-sm border border-[#7564D8]/40 bg-[#151A28]/88 px-4 py-3 text-sm text-[#B9ACF5]">
                Hành động của bạn đã được ghi nhận bí mật. Đang chờ các vai trò khác...
              </div>
            )}

            {view.canVote && (
              <motion.div
                key="voting-bar"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#B83D4B]/55 bg-[#1C141A]/90 px-4 py-3"
              >
                <div className="text-sm text-[#F1EBDD]">
                  <p>
                    {view.isRevote
                      ? 'Lượt bỏ phiếu lại: Chọn một người trong nhóm hòa phiếu hoặc bỏ phiếu trắng.'
                      : 'Nhấn vào avatar người chơi để bỏ phiếu treo cổ.'}
                    {view.myVoteTarget && (
                      <span className="ml-2 font-semibold text-[#D9B66F]">
                        (Đã chọn:{' '}
                        {view.myVoteTarget === 'skip'
                          ? 'Bỏ phiếu trắng'
                          : view.players.find((p) => p.id === view.myVoteTarget)?.name}
                        )
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 font-mono text-xs tabular-nums text-[#B9ACF5]">
                    Tiến độ bỏ phiếu: {view.voteProgress.voted}/{view.voteProgress.total}
                    {view.config.secretVoting ? ' · Chế độ phiếu kín' : ' · Phiếu công khai'}
                    {!view.config.allowSelfVote ? ' · Không tự bỏ phiếu' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playVoteLock();
                    onVote('skip');
                  }}
                  className="cursor-pointer rounded-sm border border-[#F1EBDD]/25 bg-[#0E111A] px-4 py-1.5 text-xs font-medium text-[#F1EBDD] hover:border-[#D9B66F]"
                >
                  Bỏ phiếu trắng
                </button>
              </motion.div>
            )}

            {view.phase === 'DEFENSE' && view.verdict && (
              <motion.section
                key="defense-bar"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-wrap items-center justify-between gap-4 rounded-sm border border-[#D9B66F] bg-[#24181F]/95 px-5 py-4 shadow-[0_0_32px_rgba(217,182,111,0.22)]"
              >
                <div className="flex items-center gap-3.5">
                  <PlayerAvatarBadge avatarId={view.verdict.nomineeAvatarId} size={50} speaking />
                  <div>
                    <p className="font-display text-sm font-bold uppercase tracking-wider text-[#D9B66F]">
                      10 giây phản biện cuối
                    </p>
                    <p className="mt-0.5 text-base font-semibold text-[#FBF7EE]">
                      {view.verdict.nomineeId === view.myPlayerId
                        ? 'Lượt bạn biện minh! Hãy chat hoặc bật mic thuyết phục cả làng tha mạng!'
                        : `Nhường 10 giây phản biện cho ${view.verdict.nomineeName}. Chuẩn bị chọn Sống hoặc Chết!`}
                    </p>
                  </div>
                </div>
                <div className="rounded-sm border border-[#D9B66F]/60 bg-[#10131C] px-4 py-2 font-mono text-2xl font-bold tabular-nums text-[#D9B66F]">
                  {view.paused ? 'DỪNG' : `${timeLeft}s`}
                </div>
              </motion.section>
            )}

            {view.phase === 'VERDICT_VOTE' && view.verdict && (() => {
              const v = view.verdict;
              const totalCast = v.executeCount + v.spareCount;
              const sparePct = totalCast > 0 ? Math.round((v.spareCount / totalCast) * 100) : 50;
              const execPct = totalCast > 0 ? 100 - sparePct : 50;
              return (
                <motion.section
                  key="verdict-bar"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="space-y-3 rounded-sm border border-[#B83D4B] bg-[#1F1218]/96 px-5 py-4 shadow-[0_0_36px_rgba(184,61,75,0.28)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <PlayerAvatarBadge avatarId={v.nomineeAvatarId} size={46} />
                      <div>
                        <p className="font-display text-sm font-bold uppercase tracking-wider text-[#F4B4BC]">
                          Phán quyết Sống / Chết · {v.nomineeName}
                        </p>
                        <p className="mt-0.5 text-sm text-[#F1EBDD]/85">
                          {v.canVote
                            ? 'Hòa hoặc đa số Sống sẽ tha mạng. Đa số Chết sẽ treo cổ ngay!'
                            : v.nomineeId === view.myPlayerId
                              ? 'Cả làng đang quyết định số phận của bạn...'
                              : 'Đang theo dõi phán quyết cuối cùng của cả làng.'}
                        </p>
                      </div>
                    </div>
                    <div className="font-mono text-xs tabular-nums text-[#D9B66F]">
                      {v.votedCount}/{v.totalVoters} đã chọn · {view.paused ? 'DỪNG' : `${timeLeft}s`}
                    </div>
                  </div>

                  {/* Live tally bar */}
                  <div className="space-y-1">
                    <div className="flex justify-between font-mono text-xs font-bold tabular-nums">
                      <span className="text-[#8CE0B0]">Sống (Tha): {v.spareCount}</span>
                      <span className="text-[#F49AA5]">Chết (Treo cổ): {v.executeCount}</span>
                    </div>
                    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#0D1018]">
                      <div
                        className="bg-[#2D9B68] transition-all duration-300"
                        style={{ width: `${sparePct}%` }}
                      />
                      <div
                        className="bg-[#B83D4B] transition-all duration-300"
                        style={{ width: `${execPct}%` }}
                      />
                    </div>
                  </div>

                  {v.canVote && (
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.playVoteLock();
                          onVerdictVote('spare');
                        }}
                        className={`flex cursor-pointer items-center justify-center gap-2 rounded-sm border-2 px-4 py-3 text-sm font-bold tracking-wide transition-all ${
                          v.myChoice === 'spare'
                            ? 'border-[#8CE0B0] bg-[#2D9B68] text-[#FBF7EE] shadow-[0_0_20px_rgba(45,155,104,0.45)]'
                            : 'border-[#2D9B68]/75 bg-[#12261E] text-[#9BE8BC] hover:bg-[#1C3D30]'
                        }`}
                      >
                        <HeartHandshake className="h-4 w-4" />
                        <span>THA MẠNG (SỐNG)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.playVoteLock();
                          onVerdictVote('execute');
                        }}
                        className={`flex cursor-pointer items-center justify-center gap-2 rounded-sm border-2 px-4 py-3 text-sm font-bold tracking-wide transition-all ${
                          v.myChoice === 'execute'
                            ? 'border-[#F4B4BC] bg-[#B83D4B] text-[#FBF7EE] shadow-[0_0_20px_rgba(184,61,75,0.5)]'
                            : 'border-[#B83D4B]/75 bg-[#2A1319] text-[#F4B4BC] hover:bg-[#3F1B24]'
                        }`}
                      >
                        <Gavel className="h-4 w-4" />
                        <span>TỬ HÌNH (CHẾT)</span>
                      </button>
                    </div>
                  )}
                </motion.section>
              );
            })()}

            {view.isHunterResolving && (
              <motion.div
                key="hunter-bar"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#B83D4B] bg-[#291319]/95 px-4 py-3"
              >
                <p className="flex items-center gap-2 text-sm font-semibold text-[#F1EBDD]">
                  <Crosshair className="h-4 w-4 text-[#B83D4B]" />
                  Bạn là Thợ săn! Nhấn vào một người còn sống để nổ phát súng cuối cùng.
                </p>
                <button
                  type="button"
                  onClick={() => onHunterShoot('skip')}
                  className="cursor-pointer rounded-sm border border-[#F1EBDD]/25 px-4 py-1.5 text-xs text-[#F1EBDD]/85"
                >
                  Buông súng
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom Multi-Channel Chat + Event Log */}
          <section className="flex h-[265px] flex-col rounded-sm border border-[#D9B66F]/25 bg-[#10131C]/88 backdrop-blur-md">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9B66F]/15 px-3 py-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ['public', CHAT_CHANNEL_LABELS.public],
                    ['wolf', CHAT_CHANNEL_LABELS.wolf],
                    ['dead', CHAT_CHANNEL_LABELS.dead],
                    ['jailer', CHAT_CHANNEL_LABELS.jailer],
                    ['lovers', CHAT_CHANNEL_LABELS.lovers],
                    ['narrator', CHAT_CHANNEL_LABELS.narrator],
                  ] as Array<[ChatChannel, string]>
                )
                  .filter(([ch]) => view.allowedChannels.includes(ch))
                  .map(([ch, label]) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setChatChannel(ch)}
                      className={`cursor-pointer rounded-sm px-3 py-1 text-xs font-semibold transition-colors ${
                        chatChannel === ch
                          ? ch === 'wolf'
                            ? 'bg-[#B83D4B] text-[#F1EBDD]'
                            : ch === 'dead'
                              ? 'bg-[#3D4258] text-[#F1EBDD]'
                              : ch === 'jailer'
                                ? 'bg-[#A87936] text-[#F1EBDD]'
                                : ch === 'lovers'
                                  ? 'bg-[#A84569] text-[#F1EBDD]'
                                  : 'bg-[#7564D8] text-[#F1EBDD]'
                          : 'text-[#F1EBDD]/62 hover:text-[#F1EBDD]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
              </div>
              <span className="text-[11px] text-[#F1EBDD]/50">
                {canSendInCurrentChannel
                  ? view.phase === 'DEFENSE'
                    ? 'Đang trong 10s phản biện của bạn!'
                    : 'Có thể gửi tin nhắn'
                  : chatChannel === 'narrator'
                    ? 'Chỉ đọc'
                    : !me?.alive && chatChannel === 'public'
                      ? 'Người chết chỉ dùng kênh Linh hồn'
                      : view.phase === 'DEFENSE' && view.verdict
                        ? `Nhường 10s phản biện cho ${view.verdict.nomineeName}`
                        : 'Kênh tạm khóa trong pha này'}
              </span>
            </div>

            <div className="gothic-scroll flex-1 space-y-2.5 overflow-y-auto px-4 py-3 text-base">
              {visibleMessages.length === 0 && (
                <p className="py-6 text-center text-sm text-[#F1EBDD]/45">
                  Chưa có tin nhắn nào trong kênh này.
                </p>
              )}
              {visibleMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={
                    msg.channel === 'narrator'
                      ? 'font-lore text-lg italic text-[#F0D89E]'
                      : msg.channel === 'wolf'
                        ? 'text-[#F6BCC3]'
                        : msg.channel === 'dead'
                          ? 'text-[#B5BCCF]'
                          : msg.channel === 'jailer'
                            ? 'text-[#E5CA8D]'
                            : msg.channel === 'lovers'
                              ? 'text-[#F0B7CE]'
                              : 'text-[#F1EBDD]/95'
                  }
                >
                  {msg.channel !== 'narrator' && (
                    <span className="mr-1.5 font-bold text-[#D9B66F]">{msg.senderName}:</span>
                  )}
                  <span>{msg.text}</span>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <form onSubmit={handleChatSubmit} className="flex gap-2 border-t border-[#D9B66F]/15 p-2.5">
              <input
                type="text"
                disabled={!canSendInCurrentChannel}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={
                  canSendInCurrentChannel
                    ? `Nhập tin nhắn (${CHAT_CHANNEL_HINTS[chatChannel]})...`
                    : 'Không thể gửi tin nhắn lúc này'
                }
                className="flex-1 rounded-sm border border-[#F1EBDD]/15 bg-[#0B0E15] px-3.5 py-2.5 text-base text-[#F1EBDD] placeholder:text-[#F1EBDD]/35 focus:border-[#7564D8] focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!canSendInCurrentChannel}
                aria-label="Gửi"
                className="flex cursor-pointer items-center justify-center rounded-sm bg-[#7564D8] px-4 text-[#F1EBDD] hover:bg-[#8776E8] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </section>
        </div>

        {/* Right Rail: My Secret Role Card + Clues + Public Event Log */}
        <aside className="flex flex-col gap-4">
          {/* Personal Role Card */}
          <div className="rounded-sm border border-[#D9B66F]/35 bg-[#121622]/90 p-4 backdrop-blur-md">
            <div className="flex items-start gap-3.5">
              <div className="w-28 shrink-0 overflow-hidden rounded-sm border border-[#D9B66F]/55">
                <div className="aspect-[3/4]">
                  {view.myRole ? (
                    <RoleArt roleId={view.myRole} className="h-full w-full" />
                  ) : (
                    <div className="h-full w-full bg-[#191D2C]" />
                  )}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold tracking-wider text-[#D9B66F]">
                  Vai trò bí mật của bạn
                </p>
                <h2 className="font-sans mt-0.5 text-2xl font-bold text-[#F1EBDD]">
                  {myRoleDef?.name ?? 'Chưa chia'}
                </h2>
                <p className="text-sm text-[#F1EBDD]/72">{myRoleDef?.factionLabel}</p>
                <p className="mt-2 text-sm leading-relaxed text-[#F1EBDD]/88">
                  {myRoleDef?.shortDesc}
                </p>
              </div>
            </div>

            {/* Personal private status info */}
            {(view.myLoverName ||
              view.myRole === 'elder' ||
              view.myRole === 'witch' ||
              view.myRole === 'alpha_wolf' ||
              view.myRole === 'priest' ||
              view.myRole === 'piper' ||
              view.myPrivateIntel.length > 0) && (
              <div className="mt-4 space-y-2 border-t border-[#D9B66F]/15 pt-3 text-xs">
                {view.myLoverName && (
                  <p className="flex items-center gap-1.5 text-[#F4B4BC]">
                    <Heart className="h-3.5 w-3.5 fill-current" />
                    Người yêu định mệnh: <strong>{view.myLoverName}</strong>
                  </p>
                )}
                {view.myRole === 'elder' && (
                  <p className="flex items-center gap-1.5 text-[#D9B66F]">
                    <Shield className="h-3.5 w-3.5" />
                    Lá chắn sinh mệnh Sói: <strong>{Math.max(0, view.myElderLives - 1)}</strong>
                  </p>
                )}
                {view.myRole === 'witch' && (
                  <p className="text-[#F1EBDD]/80">
                    Bình cứu: <strong>{view.myWitchSaveUsed ? 'Đã dùng' : 'Còn 1'}</strong> · Bình
                    độc: <strong>{view.myWitchPoisonUsed ? 'Đã dùng' : 'Còn 1'}</strong>
                  </p>
                )}
                {view.myRole === 'alpha_wolf' && (
                  <p className="text-[#F4B4BC]">
                    Lây nhiễm: <strong>{view.myAlphaInfectUsed ? 'Đã dùng' : 'Còn 1 lần'}</strong>
                  </p>
                )}
                {view.myRole === 'priest' && (
                  <p className="text-[#D9B66F]">
                    Nước thánh: <strong>{view.myPriestWaterUsed ? 'Đã dùng' : 'Còn 1 lần'}</strong>
                  </p>
                )}
                {view.myRole === 'piper' && (
                  <p className="flex items-center gap-1.5 text-[#D9B66F]">
                    <Music className="h-3.5 w-3.5" />
                    Đã thôi miên: <strong>{view.myEnchantedCount}</strong> người sống
                  </p>
                )}
                {view.myPrivateIntel.length > 0 && (
                  <div className="gothic-scroll max-h-36 space-y-1 overflow-y-auto pt-1">
                    <p className="font-semibold text-[#B9ACF5]">Thông tin bí mật của bạn:</p>
                    {[...view.myPrivateIntel].reverse().map((c, i) => (
                      <p
                        key={i}
                        className={`leading-snug ${
                          c.highlight ? 'font-medium text-[#F4B4BC]' : 'text-[#F1EBDD]/82'
                        }`}
                      >
                        Đêm {c.night}: {c.text}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Public Event Log */}
          <div className="flex max-h-[390px] flex-1 flex-col rounded-sm border border-[#D9B66F]/25 bg-[#121622]/85 backdrop-blur-md">
            <div className="flex items-center gap-2 border-b border-[#D9B66F]/15 px-4 py-3">
              <ScrollText className="h-4 w-4 text-[#D9B66F]" />
              <h3 className="font-display text-sm font-bold tracking-wider text-[#F1EBDD]">
                Nhật ký sự kiện
              </h3>
            </div>
            <div className="gothic-scroll flex-1 space-y-2.5 overflow-y-auto px-4 py-3 text-sm leading-relaxed">
              {[...view.log].reverse().map((entry) => (
                <div key={entry.id} className="border-b border-[#F1EBDD]/8 pb-2 last:border-b-0">
                  <p className="font-mono text-xs text-[#D9B66F]/80">
                    {entry.day > 0 ? `Ngày ${entry.day}` : 'Phòng'} · {getPhaseLabel(entry.phase)}
                  </p>
                  <p
                    className={
                      entry.kind === 'death'
                        ? 'mt-0.5 text-[#F4B4BC]'
                        : entry.kind === 'win'
                          ? 'mt-0.5 font-semibold text-[#D9B66F]'
                          : 'mt-0.5 text-[#F1EBDD]/88'
                    }
                  >
                    {entry.text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Role Reveal Dramatic Flip Overlay */}
      <AnimatePresence>
        {view.phase === 'ROLE_REVEAL' && view.myRole && myRoleDef && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#080A11]/88 p-6 backdrop-blur-md"
          >
            <p className="text-xs font-medium tracking-[0.26em] text-[#D9B66F]">
              Định mệnh đã gọi tên bạn
            </p>
            <div className="mt-6 h-[340px] w-[240px] [perspective:1000px]">
              <motion.div
                animate={{ rotateY: roleFlipped ? 0 : 180 }}
                transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
                className="preserve-3d relative h-full w-full"
              >
                {/* Front Face */}
                <div className="backface-hidden absolute inset-0 overflow-hidden rounded-sm border-2 border-[#D9B66F] bg-[#141824] shadow-[0_0_55px_rgba(217,182,111,0.3)]">
                  <RoleArt roleId={view.myRole} className="h-full w-full" />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0C0E16] via-[#0C0E16]/25 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 p-4 text-center">
                    <p className="text-[11px] tracking-widest text-[#D9B66F]">
                      {myRoleDef.factionLabel}
                    </p>
                    <h2 className="font-display mt-0.5 text-2xl font-bold text-[#F1EBDD]">
                      {myRoleDef.name}
                    </h2>
                  </div>
                </div>
                {/* Card Back */}
                <div className="backface-hidden rotate-y-180 absolute inset-0 flex items-center justify-center rounded-sm border-2 border-[#D9B66F]/65 bg-gradient-to-b from-[#1D1A32] to-[#10131C]">
                  <div className="text-center">
                    <Moon className="mx-auto h-10 w-10 text-[#D9B66F]" />
                    <p className="font-display mt-3 text-sm tracking-[0.25em] text-[#D9B66F]">
                      THE LAST NIGHT
                    </p>
                  </div>
                </div>
              </motion.div>
            </div>
            <p className="font-lore mt-6 max-w-md text-center text-lg text-[#F1EBDD]/88">
              {myRoleDef.shortDesc}
            </p>
            <p className="mt-3 font-mono text-xs tabular-nums text-[#D9B66F]/80">
              Đêm đầu tiên bắt đầu sau {timeLeft}s
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Seer Secret Inspection Result Overlay */}
      <AnimatePresence>
        {seerBanner && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.92 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#080A11]/75 p-4 backdrop-blur-sm"
            onClick={onClearSeerBanner}
          >
            <div className="max-w-sm rounded-sm border border-[#D9B66F] bg-[#141726] p-7 text-center shadow-[0_0_60px_rgba(117,100,216,0.4)]">
              <Eye className="mx-auto h-9 w-9 text-[#7564D8]" />
              <p className="mt-3 text-xs tracking-[0.2em] text-[#D9B66F]">
                {seerBanner.title || 'Thị kiến Tiên tri'}
              </p>
              <h3 className="font-display mt-1 text-2xl font-bold text-[#F1EBDD]">
                {seerBanner.targetName}
              </h3>
              <p
                className={`mt-3 font-display text-lg font-bold tracking-wider ${
                  seerBanner.isWolf ? 'text-[#B83D4B]' : 'text-[#57C785]'
                }`}
              >
                {seerBanner.title?.includes('Thám tử')
                  ? seerBanner.isWolf
                    ? 'KHÁC PHE'
                    : 'CÙNG PHE'
                  : seerBanner.isWolf
                    ? 'PHE KHÁC · ĐỎ'
                    : 'PHE DÂN · XANH'}
              </p>
              <button
                type="button"
                onClick={onClearSeerBanner}
                className="mt-5 cursor-pointer rounded-sm border border-[#D9B66F]/55 bg-[#7564D8] px-6 py-2 text-xs font-semibold text-[#F1EBDD]"
              >
                Đã rõ
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* GAME OVER Full Summary Overlay */}
      <AnimatePresence>
        {view.phase === 'GAME_OVER' && view.winner && gameOverSummaryOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#080A10]/88 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.94, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              className="gothic-scroll max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-sm border border-[#D9B66F]/55 bg-[#121622] p-6 shadow-2xl sm:p-8"
            >
              <div className="text-center">
                <p className="text-xs font-medium tracking-[0.26em] text-[#D9B66F]">
                  Trận đấu kết thúc · {view.dayNumber} ngày đêm
                </p>
                <h2 className="font-display mt-2 text-3xl font-bold tracking-wider text-[#F1EBDD] sm:text-4xl">
                  {view.winner.title}
                </h2>
                <p className="font-lore mx-auto mt-2 max-w-xl text-lg text-[#F1EBDD]/85">
                  {view.winner.reason}
                </p>
              </div>

              {/* Stats strip */}
              <div className="mt-6 grid grid-cols-2 gap-3 border-y border-[#D9B66F]/20 py-4 text-center sm:grid-cols-4">
                <div>
                  <p className="font-mono text-2xl font-bold tabular-nums text-[#B83D4B]">
                    {view.stats.bittenIds.length}
                  </p>
                  <p className="text-xs text-[#F1EBDD]/68">Bị Sói cắn</p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-bold tabular-nums text-[#D9B66F]">
                    {view.stats.lynchedIds.length}
                  </p>
                  <p className="text-xs text-[#F1EBDD]/68">Bị treo cổ</p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-bold tabular-nums text-[#B9ACF5]">
                    {view.stats.savedIds.length}
                  </p>
                  <p className="text-xs text-[#F1EBDD]/68">Được cứu sống</p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-bold tabular-nums text-[#E66B78]">
                    {view.stats.poisonedIds.length}
                  </p>
                  <p className="text-xs text-[#F1EBDD]/68">Trúng độc</p>
                </div>
              </div>

              {/* Summary Tabs */}
              <div className="mt-6 flex justify-center gap-2 border-b border-[#D9B66F]/15 pb-3">
                {(
                  [
                    ['players', 'Lộ diện vai trò'],
                    ['nights', `Diễn biến đêm (${view.nightHistory.length})`],
                    ['votes', `Lịch sử phiếu (${view.voteHistory.length})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSummaryTab(id)}
                    className={`cursor-pointer rounded-sm px-4 py-1.5 text-xs font-semibold transition-colors ${
                      summaryTab === id
                        ? 'bg-[#7564D8] text-[#F1EBDD]'
                        : 'bg-[#0C0F17] text-[#F1EBDD]/68 hover:text-[#F1EBDD]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {summaryTab === 'players' && (
                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {view.players.map((p) => {
                    const won = view.winner!.winnerIds.includes(p.id);
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center gap-3 rounded-sm border p-3 ${
                          won
                            ? 'border-[#D9B66F]/60 bg-[#D9B66F]/10'
                            : 'border-[#F1EBDD]/12 bg-[#0C0F17]'
                        }`}
                      >
                        <div className="h-16 w-12 shrink-0 overflow-hidden rounded-sm border border-[#D9B66F]/35">
                          {p.role && <RoleArt roleId={p.role} className="h-full w-full" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[#F1EBDD]">
                            {p.name}
                            <span
                              className={
                                won ? 'ml-1.5 text-xs text-[#D9B66F]' : 'ml-1.5 text-xs text-[#F1EBDD]/45'
                              }
                            >
                              {won ? '· Thắng' : '· Thua'}
                            </span>
                          </p>
                          <p className="text-xs text-[#B9ACF5]">
                            {p.role ? ROLE_DEFINITIONS[p.role].name : 'Không rõ'}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#F1EBDD]/62">
                            {p.alive ? 'Sống sót' : getDeathCauseLabel(p.deathCause)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {summaryTab === 'nights' && (
                <div className="mt-5 space-y-2.5 text-xs">
                  {view.nightHistory.length === 0 && (
                    <p className="py-6 text-center text-[#F1EBDD]/55">Chưa có dữ liệu đêm.</p>
                  )}
                  {view.nightHistory.map((n) => (
                    <div
                      key={n.night}
                      className="rounded-sm border border-[#D9B66F]/20 bg-[#0C0F17] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-display text-sm font-bold text-[#D9B66F]">
                          Đêm {n.night}
                        </span>
                        <span className="font-mono text-[#F1EBDD]/60">
                          {n.actionsCount} hành động · {n.savedCount} được cứu
                        </span>
                      </div>
                      <p className="mt-1.5 text-[#F1EBDD]/75">
                        Thứ tự gọi: {n.stepsOrder.map((s) => getNightStepLabel(s)).join(' → ')}
                      </p>
                      <p className="mt-1 text-[#F4B4BC]">
                        {n.deaths.length > 0
                          ? `Tử vong: ${n.deaths.map((d) => `${d.name} (${getDeathCauseLabel(d.cause)})`).join(', ')}`
                          : 'Đêm yên bình, không ai thiệt mạng.'}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {summaryTab === 'votes' && (
                <div className="mt-5 space-y-2.5 text-xs">
                  {view.voteHistory.length === 0 && (
                    <p className="py-6 text-center text-[#F1EBDD]/55">Chưa có lượt bỏ phiếu nào.</p>
                  )}
                  {view.voteHistory.map((v, idx) => (
                    <div
                      key={`${v.day}-${idx}`}
                      className="rounded-sm border border-[#D9B66F]/20 bg-[#0C0F17] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-display text-sm font-bold text-[#D9B66F]">
                          Ngày {v.day}
                          {v.isRevote ? ' (Bỏ phiếu lại)' : ''}
                        </span>
                        <span className="text-[#F4B4BC]">
                          {v.lynchedName ? `Treo cổ: ${v.lynchedName}` : 'Không treo cổ ai'} · Trắng:{' '}
                          {v.skipCount}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[#F1EBDD]/78">
                        {v.votes.length > 0
                          ? v.votes.map((vt) => `${vt.voterName} → ${vt.targetName}`).join(' · ')
                          : 'Không có phiếu bầu.'}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Actions */}
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setGameOverSummaryOpen(false)}
                  className="cursor-pointer rounded-sm border border-[#D9B66F] bg-[#191E2D] px-5 py-2.5 text-sm font-medium text-[#F1EBDD] hover:bg-[#242B3D]"
                >
                  Quay lại phòng chơi
                </button>
                {isHost && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playWolfHowl();
                        onStartRematch();
                      }}
                      className="flex cursor-pointer items-center gap-2 rounded-sm border border-[#D9B66F] bg-[#7564D8] px-6 py-2.5 text-sm font-semibold text-[#F1EBDD] hover:bg-[#8776E8]"
                    >
                      <RotateCcw className="h-4 w-4" />
                      Chơi lại ngay
                    </button>
                    <button
                      type="button"
                      onClick={onReplayLobby}
                      className="cursor-pointer rounded-sm border border-[#D9B66F]/45 bg-[#191E2D] px-5 py-2.5 text-sm font-medium text-[#F1EBDD] hover:border-[#D9B66F]"
                    >
                      Mở lại phòng chờ
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={onCreateNewRoom}
                  className="cursor-pointer rounded-sm border border-[#F1EBDD]/20 bg-[#191E2D] px-5 py-2.5 text-sm font-medium text-[#F1EBDD] hover:border-[#D9B66F]"
                >
                  Tạo phòng mới
                </button>
                <button
                  type="button"
                  onClick={onGoHome}
                  className="cursor-pointer rounded-sm border border-[#F1EBDD]/20 px-5 py-2.5 text-sm font-medium text-[#F1EBDD]/80 hover:bg-[#191E2D]"
                >
                  Về trang chủ
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
