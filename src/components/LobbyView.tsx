import { motion } from 'framer-motion';
import {
  AudioLines,
  Bot,
  Check,
  Copy,
  Link2,
  LogOut,
  Minus,
  Play,
  Plus,
  Send,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  ROLE_DEFINITIONS,
  ROLE_IDS,
  ROLE_PRESETS,
  applyPreset,
  countConfiguredRoles,
} from '../../shared/roles.ts';
import type { PlayerView, RoleId, RuleConfig, TieRule } from '../../shared/types.ts';
import { soundEngine } from '../lib/audio.ts';
import { PlayerAvatarBadge, RoleArt } from './RoleArt.tsx';

export function LobbyView({
  view,
  narratorVoiceEnabled,
  onToggleNarratorVoice,
  onToggleReady,
  onUpdateConfig,
  onAddBots,
  onRemoveBot,
  onStartGame,
  onLeave,
  onSendChat,
}: {
  view: PlayerView;
  narratorVoiceEnabled: boolean;
  onToggleNarratorVoice: () => void;
  onToggleReady: (ready: boolean) => void;
  onUpdateConfig: (partial: Partial<RuleConfig>) => void;
  onAddBots: (count: number) => void;
  onRemoveBot: (botId?: string) => void;
  onStartGame: () => void;
  onLeave: () => void;
  onSendChat: (text: string) => void;
}) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [chatText, setChatText] = useState('');
  const [tab, setTab] = useState<'roles' | 'rules'>('roles');
  const chatEndRef = useRef<HTMLDivElement>(null);

  const me = view.players.find((p) => p.id === view.myPlayerId);
  const isHost = view.hostId === view.myPlayerId;
  const totalRoles = countConfiguredRoles(view.config.roles);
  const wolfCount = ROLE_IDS.reduce((sum, id) => {
    return sum + (ROLE_DEFINITIONS[id].countsAsWolfForWin ? view.config.roles[id] || 0 : 0);
  }, 0);
  const unreadyCount = view.players.filter((p) => !p.isHost && !p.isReady).length;

  const canStart =
    view.players.length >= 4 &&
    totalRoles === view.players.length &&
    wolfCount >= 1 &&
    wolfCount < view.players.length - wolfCount &&
    unreadyCount === 0;

  let startReason = '';
  if (view.players.length < 4) {
    startReason = `Cần tối thiểu 4 người chơi (hiện có ${view.players.length}/4).`;
  } else if (totalRoles !== view.players.length) {
    startReason = `Số vai trò (${totalRoles}) phải bằng số người chơi (${view.players.length}).`;
  } else if (wolfCount < 1) {
    startReason = 'Cần ít nhất 1 vai trò thuộc phe Ma sói có thể cắn đêm.';
  } else if (wolfCount >= view.players.length - wolfCount) {
    startReason = 'Số Ma sói phải ít hơn phe còn lại.';
  } else if (unreadyCount > 0) {
    startReason = `Còn ${unreadyCount} người chơi chưa nhấn Sẵn sàng.`;
  }

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [view.chat.length]);

  const copyRoomCode = () => {
    navigator.clipboard?.writeText(view.roomCode).catch(() => {});
    setCopiedCode(true);
    soundEngine.playClick();
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const copyInviteLink = () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${view.roomCode}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    soundEngine.playClick();
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const adjustRole = (roleId: RoleId, delta: number) => {
    if (!isHost) return;
    soundEngine.playClick();
    const max = ROLE_DEFINITIONS[roleId].maxCount;
    const current = view.config.roles[roleId] || 0;
    const nextCount = Math.max(0, Math.min(max, current + delta));
    onUpdateConfig({ roles: { ...view.config.roles, [roleId]: nextCount } });
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const t = chatText.trim();
    if (!t) return;
    onSendChat(t);
    setChatText('');
  };

  return (
    <div className="relative z-10 mx-auto flex min-h-[calc(100vh-73px)] w-full max-w-7xl flex-col gap-6 px-4 py-6 lg:px-8">
      {/* Top Room Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#D9B66F]/25 pb-5">
        <div>
          <p className="text-xs font-medium tracking-[0.2em] text-[#D9B66F]">
            {view.config.roomName || 'Phòng chờ ngôi làng'} · {view.config.isPublic ? 'Công khai' : 'Riêng tư'} · {view.players.length}/{view.config.maxPlayers || 16} người chơi
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl font-bold tracking-[0.16em] text-[#F1EBDD]">
              {view.roomCode}
            </h1>
            <button
              type="button"
              onClick={copyRoomCode}
              className="flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#D9B66F]/40 bg-[#151A28] px-3 py-1.5 text-xs font-medium text-[#F1EBDD] transition-colors hover:border-[#D9B66F]"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-[#D9B66F]" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedCode ? 'Đã chép mã' : 'Sao chép mã'}
            </button>
            <button
              type="button"
              onClick={copyInviteLink}
              className="flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#7564D8]/50 bg-[#151A28] px-3 py-1.5 text-xs font-medium text-[#F1EBDD] transition-colors hover:border-[#7564D8]"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-[#D9B66F]" /> : <Link2 className="h-3.5 w-3.5" />}
              {copiedLink ? 'Đã chép link' : 'Mời bằng link'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleNarratorVoice}
            title={narratorVoiceEnabled ? 'Tắt giọng đọc quản trò nữ' : 'Bật giọng đọc quản trò nữ'}
            className={`flex cursor-pointer items-center gap-1.5 rounded-sm border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
              narratorVoiceEnabled
                ? 'border-[#7564D8]/80 bg-[#7564D8]/22 text-[#F1EBDD]'
                : 'border-[#F1EBDD]/20 bg-[#151A28] text-[#F1EBDD]/65 hover:border-[#7564D8]/60'
            }`}
          >
            <AudioLines className={`h-4 w-4 ${narratorVoiceEnabled ? 'text-[#B9ACF5]' : ''}`} />
            {narratorVoiceEnabled ? 'Giọng quản trò: Bật' : 'Giọng quản trò: Tắt'}
          </button>
          {!isHost && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onToggleReady(!me?.isReady);
              }}
              className={`cursor-pointer rounded-sm border px-5 py-2.5 text-sm font-semibold transition-colors ${
                me?.isReady
                  ? 'border-[#D9B66F] bg-[#D9B66F]/20 text-[#D9B66F]'
                  : 'border-[#7564D8] bg-[#7564D8] text-[#F1EBDD] hover:bg-[#8776E8]'
              }`}
            >
              {me?.isReady ? 'Đã sẵn sàng (Hủy)' : 'Sẵn sàng'}
            </button>
          )}
          {isHost && (
            <motion.button
              type="button"
              whileHover={canStart ? { scale: 1.03 } : undefined}
              whileTap={canStart ? { scale: 0.97 } : undefined}
              disabled={!canStart}
              onClick={() => {
                soundEngine.playWolfHowl();
                onStartGame();
              }}
              className={`flex items-center gap-2 rounded-sm border px-6 py-2.5 font-display text-sm font-bold tracking-wider transition-colors ${
                canStart
                  ? 'cursor-pointer border-[#D9B66F] bg-[#7564D8] text-[#F1EBDD] shadow-[0_0_24px_rgba(117,100,216,0.4)] hover:bg-[#8776E8]'
                  : 'cursor-not-allowed border-[#F1EBDD]/15 bg-[#1B2030] text-[#F1EBDD]/40'
              }`}
            >
              <Play className="h-4 w-4 fill-current" />
              Bắt đầu trận
            </motion.button>
          )}
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onLeave();
            }}
            className="flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#B83D4B]/45 bg-[#151A28] px-4 py-2.5 text-sm text-[#F4B4BC] transition-colors hover:bg-[#B83D4B]/20"
          >
            <LogOut className="h-4 w-4" />
            Rời phòng
          </button>
        </div>
      </div>

      {isHost && !canStart && startReason && (
        <p className="rounded-sm border border-[#D9B66F]/35 bg-[#D9B66F]/10 px-4 py-2.5 text-sm text-[#EBD6A0]">
          {startReason}
        </p>
      )}

      {/* Main Grid */}
      <div className="grid flex-1 gap-6 lg:grid-cols-[1.05fr_1.45fr]">
        {/* Left: Players & Lobby Chat */}
        <div className="flex flex-col gap-5">
          <section className="rounded-sm border border-[#D9B66F]/25 bg-[#121622]/85 p-5 backdrop-blur-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold tracking-wider text-[#F1EBDD]">
                Người chơi trong làng
              </h2>
              <span className="font-mono text-xs tabular-nums text-[#D9B66F]">
                {view.players.length}/{view.config.maxPlayers || 16} · Vai trò: {totalRoles}
              </span>
            </div>

            {isHost && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-[#D9B66F]/15 pb-3">
                <button
                  type="button"
                  disabled={view.players.length >= (view.config.maxPlayers || 16)}
                  onClick={() => {
                    soundEngine.playClick();
                    onAddBots(1);
                  }}
                  className="flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#7564D8]/60 bg-[#7564D8]/16 px-3 py-1.5 text-xs font-semibold text-[#F1EBDD] transition-colors hover:border-[#D9B66F] hover:bg-[#7564D8]/30 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Bot className="h-3.5 w-3.5 text-[#D9B66F]" />
                  + Thêm 1 Bot
                </button>
                {view.players.length < Math.max(4, totalRoles) && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      const targetCount = Math.min(
                        view.config.maxPlayers || 16,
                        Math.max(4, totalRoles)
                      );
                      onAddBots(targetCount - view.players.length);
                    }}
                    className="flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#D9B66F]/50 bg-[#D9B66F]/14 px-3 py-1.5 text-xs font-semibold text-[#EBD6A0] transition-colors hover:bg-[#D9B66F]/25"
                  >
                    Điền đủ Bot ({Math.max(4, totalRoles) - view.players.length})
                  </button>
                )}
                {view.players.some((p) => p.isBot) && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      onRemoveBot();
                    }}
                    className="ml-auto flex cursor-pointer items-center gap-1 rounded-sm border border-[#B83D4B]/40 px-2.5 py-1.5 text-xs text-[#F4B4BC] transition-colors hover:bg-[#B83D4B]/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Xóa hết Bot
                  </button>
                )}
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {view.players.map((p) => {
                return (
                <div
                  key={p.id}
                  className={`flex items-center gap-3 rounded-sm border px-3 py-2.5 transition-colors ${
                    p.id === view.myPlayerId
                      ? 'border-[#7564D8]/65 bg-[#7564D8]/12'
                      : 'border-[#F1EBDD]/10 bg-[#0E1119]/80'
                  }`}
                >
                  <div className="relative">
                    <PlayerAvatarBadge avatarId={p.avatarId} size={42} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[#F1EBDD]">
                      {p.name}
                      {p.id === view.myPlayerId ? ' (bạn)' : ''}
                    </p>
                    <p className="text-xs text-[#F1EBDD]/62">
                      {p.isHost
                        ? 'Chủ phòng'
                        : p.isBot
                          ? 'Bot thử nghiệm · Sẵn sàng'
                          : p.isReady
                            ? 'Đã sẵn sàng'
                            : 'Đang chờ...'}
                      {!p.connected && !p.isBot ? ' · Mất kết nối' : ''}
                    </p>
                  </div>
                  {isHost && p.isBot && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        onRemoveBot(p.id);
                      }}
                      aria-label={`Xóa ${p.name}`}
                      className="cursor-pointer rounded-sm p-1 text-[#F1EBDD]/45 transition-colors hover:bg-[#B83D4B]/25 hover:text-[#F4B4BC]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                );
              })}
            </div>
          </section>

          {/* Lobby Chat */}
          <section className="flex min-h-[250px] flex-1 flex-col rounded-sm border border-[#D9B66F]/25 bg-[#121622]/85 backdrop-blur-sm">
            <div className="border-b border-[#D9B66F]/15 px-5 py-3">
              <h2 className="font-display text-sm font-bold tracking-wider text-[#F1EBDD]">
                Trò chuyện phòng chờ
              </h2>
            </div>
            <div className="gothic-scroll flex-1 space-y-2.5 overflow-y-auto px-5 py-3 text-sm max-h-[280px]">
              {view.chat.map((msg) => (
                <div
                  key={msg.id}
                  className={msg.channel === 'narrator' ? 'italic text-[#D9B66F]/90' : 'text-[#F1EBDD]/88'}
                >
                  {msg.channel !== 'narrator' && (
                    <span className="mr-1.5 font-semibold text-[#B9ACF5]">{msg.senderName}:</span>
                  )}
                  <span>{msg.text}</span>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
            <form onSubmit={handleSend} className="flex gap-2 border-t border-[#D9B66F]/15 p-3">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Nhắn tin với mọi người trong phòng..."
                className="flex-1 rounded-sm border border-[#F1EBDD]/15 bg-[#0D1018] px-3 py-2 text-sm text-[#F1EBDD] placeholder:text-[#F1EBDD]/35 focus:border-[#7564D8] focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Gửi tin nhắn"
                className="flex cursor-pointer items-center justify-center rounded-sm bg-[#7564D8] px-4 text-[#F1EBDD] hover:bg-[#8776E8]"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </section>
        </div>

        {/* Right: Roles & Rule Config */}
        <section className="flex flex-col rounded-sm border border-[#D9B66F]/25 bg-[#121622]/85 backdrop-blur-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D9B66F]/15 px-5 py-3.5">
            <div className="flex items-center gap-1 rounded-sm bg-[#0C0F17] p-1">
              <button
                type="button"
                onClick={() => setTab('roles')}
                className={`cursor-pointer rounded-sm px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  tab === 'roles' ? 'bg-[#7564D8] text-[#F1EBDD]' : 'text-[#F1EBDD]/65 hover:text-[#F1EBDD]'
                }`}
              >
                Vai trò ({totalRoles}/{view.players.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('rules')}
                className={`flex cursor-pointer items-center gap-1.5 rounded-sm px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  tab === 'rules' ? 'bg-[#7564D8] text-[#F1EBDD]' : 'text-[#F1EBDD]/65 hover:text-[#F1EBDD]'
                }`}
              >
                <Settings2 className="h-3.5 w-3.5" />
                Luật chơi & Thời gian
              </button>
            </div>
            {!isHost && (
              <span className="text-xs text-[#F1EBDD]/55">Chủ phòng cấu hình vai trò</span>
            )}
          </div>

          {tab === 'roles' ? (
            <div className="gothic-scroll flex-1 overflow-y-auto p-5">
              {/* Quick presets */}
              {isHost && (
                <div className="mb-4">
                  <p className="mb-2 text-xs font-medium text-[#D9B66F]">Bộ vai trò gợi ý</p>
                  <div className="flex flex-wrap gap-2">
                    {ROLE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          soundEngine.playClick();
                          onUpdateConfig({ roles: applyPreset(preset.id) });
                        }}
                        className="cursor-pointer rounded-sm border border-[#D9B66F]/30 bg-[#0E111A] px-3 py-1.5 text-xs text-[#F1EBDD]/88 transition-colors hover:border-[#D9B66F] hover:bg-[#1B2030]"
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {ROLE_IDS.map((roleId) => {
                  const def = ROLE_DEFINITIONS[roleId];
                  const count = view.config.roles[roleId] || 0;
                  return (
                    <div
                      key={roleId}
                      className={`flex items-center gap-3 rounded-sm border p-2.5 transition-colors ${
                        count > 0
                          ? def.faction === 'WOLF'
                            ? 'border-[#B83D4B]/55 bg-[#B83D4B]/10'
                            : def.faction === 'SOLO'
                              ? 'border-[#D9B66F]/55 bg-[#D9B66F]/10'
                              : 'border-[#7564D8]/50 bg-[#7564D8]/10'
                          : 'border-[#F1EBDD]/10 bg-[#0D1018]/65 opacity-75'
                      }`}
                    >
                      <div className="h-14 w-11 shrink-0 overflow-hidden rounded-sm border border-[#D9B66F]/30">
                        <RoleArt roleId={roleId} className="h-full w-full" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-sans text-sm font-bold text-[#F1EBDD]">
                          {def.name}
                        </p>
                        <p className="truncate text-[11px] text-[#F1EBDD]/62">{def.factionLabel}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {isHost ? (
                          <>
                            <button
                              type="button"
                              aria-label={`Giảm ${def.name}`}
                              onClick={() => adjustRole(roleId, -1)}
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm border border-[#F1EBDD]/20 bg-[#151A28] text-[#F1EBDD] hover:border-[#D9B66F]"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-6 text-center font-mono text-sm font-semibold tabular-nums text-[#F1EBDD]">
                              {count}
                            </span>
                            <button
                              type="button"
                              aria-label={`Tăng ${def.name}`}
                              onClick={() => adjustRole(roleId, 1)}
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm border border-[#F1EBDD]/20 bg-[#151A28] text-[#F1EBDD] hover:border-[#D9B66F]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <span className="px-2 font-mono text-sm font-semibold tabular-nums text-[#D9B66F]">
                            ×{count}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="gothic-scroll flex-1 space-y-5 overflow-y-auto p-5 text-sm">
              {/* Room Info */}
              <div>
                <h3 className="font-display text-sm font-bold tracking-wider text-[#D9B66F]">
                  Thiết lập phòng
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1.5fr_1fr]">
                  <label className="block rounded-sm bg-[#0D1018] p-3">
                    <span className="text-xs text-[#F1EBDD]/68">Tên phòng</span>
                    <input
                      type="text"
                      disabled={!isHost}
                      value={view.config.roomName}
                      onChange={(e) => onUpdateConfig({ roomName: e.target.value.slice(0, 36) })}
                      className="mt-1.5 w-full rounded-sm border border-[#F1EBDD]/15 bg-[#151A28] px-2.5 py-1.5 text-sm text-[#F1EBDD] disabled:opacity-60"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-sm bg-[#0D1018] p-3 text-xs text-[#F1EBDD]/85">
                    <span>Hiển thị trong danh sách Công khai</span>
                    <input
                      type="checkbox"
                      disabled={!isHost}
                      checked={Boolean(view.config.isPublic)}
                      onChange={(e) => onUpdateConfig({ isPublic: e.target.checked })}
                      className="h-4 w-4 accent-[#7564D8]"
                    />
                  </label>
                </div>
              </div>

              {/* Timers */}
              <div>
                <h3 className="font-display text-sm font-bold tracking-wider text-[#D9B66F]">
                  Thời lượng các giai đoạn (giây)
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {(
                    [
                      ['nightStepDuration', 'Mỗi lượt đêm', 10, 90],
                      ['discussionDuration', 'Thảo luận ngày', 20, 240],
                      ['votingDuration', 'Bỏ phiếu', 15, 150],
                    ] as Array<[keyof RuleConfig, string, number, number]>
                  ).map(([key, label, min, max]) => (
                    <label key={key} className="block rounded-sm bg-[#0D1018] p-3">
                      <span className="text-xs text-[#F1EBDD]/68">{label}</span>
                      <input
                        type="number"
                        disabled={!isHost}
                        min={min}
                        max={max}
                        value={Number(view.config[key])}
                        onChange={(e) => onUpdateConfig({ [key]: Number(e.target.value) })}
                        className="mt-1.5 w-full rounded-sm border border-[#F1EBDD]/15 bg-[#151A28] px-2.5 py-1.5 font-mono text-sm tabular-nums text-[#F1EBDD] disabled:opacity-60"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Tie rule */}
              <div>
                <h3 className="font-display text-sm font-bold tracking-wider text-[#D9B66F]">
                  Xử lý khi hòa phiếu ban ngày
                </h3>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {(
                    [
                      ['no_lynch', 'Không ai bị treo cổ'],
                      ['revote', 'Bỏ phiếu lại 1 lượt'],
                      ['random', 'Chọn ngẫu nhiên'],
                    ] as Array<[TieRule, string]>
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateConfig({ tieRule: val })}
                      className={`cursor-pointer rounded-sm border px-3.5 py-2 text-xs font-medium transition-colors disabled:cursor-default ${
                        view.config.tieRule === val
                          ? 'border-[#D9B66F] bg-[#7564D8]/25 text-[#F1EBDD]'
                          : 'border-[#F1EBDD]/15 bg-[#0D1018] text-[#F1EBDD]/68'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Rule Toggles */}
              <div>
                <h3 className="font-display text-sm font-bold tracking-wider text-[#D9B66F]">
                  Biến thể luật chơi
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {(
                    [
                      ['secretVoting', 'Bỏ phiếu kín (ẩn số phiếu đến hết giờ)'],
                      ['allowSelfVote', 'Cho phép tự bỏ phiếu cho bản thân'],
                      ['noConsecutiveGuard', 'Bảo vệ không lặp 2 đêm liên tiếp'],
                      ['guardCanSelfProtect', 'Bảo vệ được tự che chở'],
                      ['witchCanSelfSave', 'Phù thủy được tự cứu'],
                      ['witchCanUseBothSameNight', 'Phù thủy dùng 2 bình cùng đêm'],
                      ['revealRoleOnDeath', 'Lộ vai trò khi có người chết'],
                      ['allowVoteChange', 'Cho phép đổi phiếu trước khi hết giờ'],
                      ['elderLynchDisablesPowers', 'Treo cổ Già làng mất năng lực Dân'],
                      ['wolfCubTriggersDoubleKill', 'Sói con chết kích hoạt cắn 2'],
                      ['aiNarrationEnabled', 'Lời dẫn không khí AI cho Quản trò'],
                    ] as Array<[keyof RuleConfig, string]>
                  ).map(([key, label]) => {
                    const checked = Boolean(view.config[key]);
                    return (
                      <label
                        key={key}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-sm bg-[#0D1018] px-3.5 py-2.5 text-xs text-[#F1EBDD]/85"
                      >
                        <span>{label}</span>
                        <input
                          type="checkbox"
                          disabled={!isHost}
                          checked={checked}
                          onChange={(e) => onUpdateConfig({ [key]: e.target.checked })}
                          className="h-4 w-4 accent-[#7564D8]"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
