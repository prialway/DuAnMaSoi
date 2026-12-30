import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Server, Socket } from 'socket.io';
import { sanitizeAvatar } from '../shared/avatar.ts';
import { DEFAULT_RULE_CONFIG, ROLE_DEFINITIONS, ROLE_IDS, getNightStepCallout } from '../shared/roles.ts';
import type {
  ChatChannel,
  MatchRecord,
  PlayerState,
  PublicRoomListing,
  RoomState,
  RuleConfig,
  VerdictChoice,
} from '../shared/types.ts';
import type { AuthStore } from './authStore.ts';
import {
  chooseBotHunterTarget,
  chooseBotNightAction,
  chooseBotVerdict,
  chooseBotVoteTarget,
  pickBotDefenseLine,
  pickBotDiscussionLine,
  pickBotIdentity,
} from './botAI.ts';
import {
  addLog,
  advanceNightStep,
  buildPlayerView,
  canSendChatMessage,
  checkWinCondition,
  createEmptyDayVotes,
  createEmptyNightActions,
  createEmptyStats,
  enterNight,
  formatMatchHighlights,
  getActivePlayersForNightStep,
  getVoiceChannel,
  makeId,
  resolveDayVote,
  resolveNight,
  resolveVerdictVote,
  startGame,
  submitDayVote,
  submitHunterShot,
  submitNightAction,
  submitVerdictVote,
  type NightActionPayload,
  type VoiceChannel,
} from './engine.ts';
import { generateNarration } from './narrator.ts';

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');
const HISTORY_DIR = path.resolve(process.env.DATA_DIR || DEFAULT_DATA_DIR);
const HISTORY_FILE = path.join(HISTORY_DIR, 'match-history.json');
const DEFAULT_HISTORY_FILE = path.join(DEFAULT_DATA_DIR, 'match-history.json');
const MAX_HISTORY = 60;
const MAX_CHAT_LEN = 320;
const MAX_NAME_LEN = 22;

function sanitizeText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function generateRoomCode(existing: Set<string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!existing.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function cloneDefaultConfig(): RuleConfig {
  return {
    ...DEFAULT_RULE_CONFIG,
    roles: { ...DEFAULT_RULE_CONFIG.roles },
  };
}

function sanitizeRuleConfig(input: Partial<RuleConfig>, base: RuleConfig): RuleConfig {
  const next: RuleConfig = {
    ...base,
    roles: { ...base.roles },
  };
  if (typeof input.roomName === 'string') {
    const clean = sanitizeText(input.roomName, 36);
    if (clean) next.roomName = clean;
  }
  if (input.roles && typeof input.roles === 'object') {
    for (const id of ROLE_IDS) {
      const val = Number((input.roles as Record<string, unknown>)[id]);
      if (Number.isFinite(val)) {
        next.roles[id] = Math.max(0, Math.min(10, Math.floor(val)));
      }
    }
  }
  const clampNum = (v: unknown, min: number, max: number, fb: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.floor(n))) : fb;
  };
  if (input.minPlayers !== undefined) next.minPlayers = clampNum(input.minPlayers, 4, 16, base.minPlayers);
  if (input.maxPlayers !== undefined) next.maxPlayers = clampNum(input.maxPlayers, 4, 16, base.maxPlayers);
  if (next.minPlayers > next.maxPlayers) next.minPlayers = next.maxPlayers;
  if (input.discussionDuration !== undefined) next.discussionDuration = clampNum(input.discussionDuration, 20, 300, base.discussionDuration);
  if (input.votingDuration !== undefined) next.votingDuration = clampNum(input.votingDuration, 15, 180, base.votingDuration);
  if (input.nightStepDuration !== undefined) next.nightStepDuration = clampNum(input.nightStepDuration, 10, 90, base.nightStepDuration);
  if (input.roleRevealDuration !== undefined) next.roleRevealDuration = clampNum(input.roleRevealDuration, 4, 20, base.roleRevealDuration);
  if (input.announcementDuration !== undefined) next.announcementDuration = clampNum(input.announcementDuration, 3, 20, base.announcementDuration);

  const boolKeys: Array<keyof RuleConfig> = [
    'isPublic',
    'noConsecutiveGuard',
    'guardCanSelfProtect',
    'witchCanSelfSave',
    'witchCanUseBothSameNight',
    'witchSeesVictim',
    'elderHasTwoLives',
    'elderLynchDisablesPowers',
    'littleGirlEnabled',
    'wolfCubTriggersDoubleKill',
    'allowVoteChange',
    'allowSelfVote',
    'secretVoting',
    'revealRoleOnDeath',
    'aiNarrationEnabled',
  ];
  for (const key of boolKeys) {
    if (typeof input[key] === 'boolean') {
      (next as unknown as Record<string, unknown>)[key] = input[key];
    }
  }
  if (input.tieRule === 'no_lynch' || input.tieRule === 'random' || input.tieRule === 'revote') {
    next.tieRule = input.tieRule;
  }
  return next;
}

export class GameManager {
  private io: Server;
  private authStore: AuthStore;
  private rooms = new Map<string, RoomState>();
  private timers = new Map<string, NodeJS.Timeout>();
  private botTimers = new Map<string, NodeJS.Timeout[]>();
  private socketToPlayer = new Map<string, { roomCode: string; playerId: string }>();
  private playerToSocket = new Map<string, string>();
  private voiceStates = new Map<string, Map<string, { micOn: boolean; speaking: boolean }>>();
  private voiceChannels = new Map<string, Map<string, VoiceChannel>>();
  private rateLimits = new Map<string, number[]>();
  private voiceSignalRateLimits = new Map<string, number[]>();
  private history: MatchRecord[] = [];

  constructor(io: Server, authStore: AuthStore) {
    this.io = io;
    this.authStore = authStore;
    this.loadHistory();
  }

  private checkRateLimit(
    socketId: string,
    maxPerSec = 10,
    buckets: Map<string, number[]> = this.rateLimits
  ): boolean {
    const now = Date.now();
    const list = (buckets.get(socketId) ?? []).filter((ts) => now - ts < 1000);
    if (list.length >= maxPerSec) {
      buckets.set(socketId, list);
      return false;
    }
    list.push(now);
    buckets.set(socketId, list);
    return true;
  }

  private loadHistory() {
    try {
      const sourceFile = fs.existsSync(HISTORY_FILE) ? HISTORY_FILE : DEFAULT_HISTORY_FILE;
      if (fs.existsSync(sourceFile)) {
        const raw = fs.readFileSync(sourceFile, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.history = parsed.slice(0, MAX_HISTORY);
        }
      }
    } catch (error) {
      console.error('Failed to load match history:', error);
      this.history = [];
    }
  }

  private saveHistory(record: MatchRecord) {
    this.history.unshift(record);
    this.history = this.history.slice(0, MAX_HISTORY);
    try {
      fs.mkdirSync(HISTORY_DIR, { recursive: true });
      fs.writeFileSync(HISTORY_FILE, JSON.stringify(this.history, null, 2), 'utf8');
    } catch (error) {
      console.error('Failed to persist match history:', error);
    }
  }

  getHistory(): MatchRecord[] {
    return this.history;
  }

  getPublicRooms(): PublicRoomListing[] {
    const list: PublicRoomListing[] = [];
    for (const room of this.rooms.values()) {
      if (!room.config.isPublic || room.phase !== 'LOBBY') continue;
      const host = room.players.find((p) => p.id === room.hostId);
      list.push({
        roomCode: room.roomCode,
        roomName: room.config.roomName,
        hostName: host?.name ?? 'Chủ phòng',
        playerCount: room.players.length,
        maxPlayers: room.config.maxPlayers,
        configuredRoles: ROLE_IDS.reduce((s, id) => s + (room.config.roles[id] || 0), 0),
        phase: room.phase,
      });
    }
    return list.sort((a, b) => b.playerCount - a.playerCount);
  }

  getRoomSummary(roomCode: string) {
    const code = roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return null;
    return {
      roomCode: room.roomCode,
      roomName: room.config.roomName,
      phase: room.phase,
      playerCount: room.players.length,
      maxPlayers: room.config.maxPlayers,
      configCount: ROLE_IDS.reduce((s, id) => s + (room.config.roles[id] || 0), 0),
    };
  }

  private clearTimer(roomCode: string) {
    const t = this.timers.get(roomCode);
    if (t) {
      clearTimeout(t);
      this.timers.delete(roomCode);
    }
  }

  private clearBotTimers(roomCode: string) {
    const list = this.botTimers.get(roomCode);
    if (list) {
      list.forEach((h) => clearTimeout(h));
      this.botTimers.delete(roomCode);
    }
  }

  private scheduleBotTimer(room: RoomState, delayMs: number, fn: () => void) {
    const roomCode = room.roomCode;
    const handle = setTimeout(() => {
      const latest = this.rooms.get(roomCode);
      if (!latest || latest.paused) return;
      fn();
    }, delayMs);
    const list = this.botTimers.get(roomCode) ?? [];
    list.push(handle);
    this.botTimers.set(roomCode, list);
  }

  private scheduleBotNightActions(room: RoomState) {
    this.clearBotTimers(room.roomCode);
    if (room.phase !== 'NIGHT' || !room.nightStep) return;
    const step = room.nightStep;
    const activeBots = getActivePlayersForNightStep(room, step).filter((p) => p.isBot && p.alive);
    activeBots.forEach((bot, idx) => {
      const delay = 650 + idx * 350 + Math.floor(Math.random() * 450);
      this.scheduleBotTimer(room, delay, () => {
        if (room.phase !== 'NIGHT' || room.nightStep !== step) return;
        const freshBot = room.players.find((p) => p.id === bot.id);
        if (!freshBot || !freshBot.alive) return;
        if (room.nightActions.stepSubmittedBy[freshBot.id] && step !== 'WEREWOLF') return;
        const action = chooseBotNightAction(room, freshBot, step);
        let res = submitNightAction(room, freshBot.id, action);
        if (!res.ok) {
          res = submitNightAction(room, freshBot.id, { action: 'skip' });
        }
        this.broadcastRoom(room);
        if (res.stepCompleted && !room.paused) {
          this.clearTimer(room.roomCode);
          this.schedule(room, 900, () => {
            this.proceedNextNightStep(room);
          });
        }
      });
    });
  }

  private scheduleBotDiscussionChat(room: RoomState) {
    this.clearBotTimers(room.roomCode);
    if (room.phase !== 'DISCUSSION') return;
    const aliveBots = room.players.filter((p) => p.isBot && p.alive);
    if (aliveBots.length === 0) return;
    const speakers = [...aliveBots].sort(() => Math.random() - 0.5).slice(0, Math.min(3, aliveBots.length));
    speakers.forEach((bot, idx) => {
      const delay = 1400 + idx * 2400 + Math.floor(Math.random() * 1200);
      this.scheduleBotTimer(room, delay, () => {
        if (room.phase !== 'DISCUSSION') return;
        const fresh = room.players.find((p) => p.id === bot.id);
        if (!fresh || !fresh.alive) return;
        room.chat.push({
          id: makeId('msg'),
          channel: 'public',
          senderId: fresh.id,
          senderName: fresh.name,
          senderAvatarId: fresh.avatarId,
          text: pickBotDiscussionLine(room, fresh),
          timestamp: Date.now(),
        });
        if (room.chat.length > 260) room.chat = room.chat.slice(-260);
        this.broadcastRoom(room);
      });
    });
  }

  private scheduleBotVotes(room: RoomState) {
    this.clearBotTimers(room.roomCode);
    if (room.phase !== 'VOTING') return;
    const aliveBots = room.players.filter((p) => p.isBot && p.alive);
    aliveBots.forEach((bot, idx) => {
      const delay = 900 + idx * 450 + Math.floor(Math.random() * 650);
      this.scheduleBotTimer(room, delay, () => {
        if (room.phase !== 'VOTING') return;
        const fresh = room.players.find((p) => p.id === bot.id);
        if (!fresh || !fresh.alive) return;
        const targetId = chooseBotVoteTarget(room, fresh);
        const res = submitDayVote(room, fresh.id, targetId);
        if (!res.ok) return;
        this.broadcastRoom(room);
        if (res.allVoted && !room.paused) {
          this.clearTimer(room.roomCode);
          this.schedule(room, 900, () => {
            this.finishVoting(room);
          });
        }
      });
    });
  }

  private scheduleBotDefenseChat(room: RoomState) {
    this.clearBotTimers(room.roomCode);
    const pv = room.pendingVerdict;
    if (room.phase !== 'DEFENSE' || !pv) return;
    const nominee = room.players.find((p) => p.id === pv.nomineeId);
    if (!nominee?.isBot || !nominee.alive) return;
    this.scheduleBotTimer(room, 2200, () => {
      if (room.phase !== 'DEFENSE' || room.pendingVerdict?.nomineeId !== nominee.id) return;
      const fresh = room.players.find((p) => p.id === nominee.id);
      if (!fresh || !fresh.alive) return;
      room.chat.push({
        id: makeId('msg'),
        channel: 'public',
        senderId: fresh.id,
        senderName: fresh.name,
        senderAvatarId: fresh.avatarId,
        text: pickBotDefenseLine(room, fresh),
        timestamp: Date.now(),
      });
      if (room.chat.length > 260) room.chat = room.chat.slice(-260);
      this.broadcastRoom(room);
    });
  }

  private scheduleBotVerdictVotes(room: RoomState) {
    this.clearBotTimers(room.roomCode);
    const pv = room.pendingVerdict;
    if (room.phase !== 'VERDICT_VOTE' || !pv) return;
    const otherBots = room.players.filter((p) => p.isBot && p.alive && p.id !== pv.nomineeId);
    otherBots.forEach((bot, idx) => {
      const delay = 800 + idx * 420 + Math.floor(Math.random() * 550);
      this.scheduleBotTimer(room, delay, () => {
        if (room.phase !== 'VERDICT_VOTE' || !room.pendingVerdict) return;
        const fresh = room.players.find((p) => p.id === bot.id);
        if (!fresh || !fresh.alive || fresh.id === room.pendingVerdict.nomineeId) return;
        const choice = chooseBotVerdict(room, fresh, room.pendingVerdict.nomineeId);
        const res = submitVerdictVote(room, fresh.id, choice);
        if (!res.ok) return;
        this.broadcastRoom(room);
        if (res.allVoted && !room.paused) {
          this.clearTimer(room.roomCode);
          this.schedule(room, 900, () => {
            this.finishVerdictVote(room);
          });
        }
      });
    });
  }

  private scheduleBotHunterShot(room: RoomState) {
    this.clearBotTimers(room.roomCode);
    const activeId = room.pendingDeathResolution?.queue[0];
    if (room.phase !== 'DEATH_RESOLUTION' || !activeId) return;
    const active = room.players.find((p) => p.id === activeId);
    if (!active?.isBot) return;
    this.scheduleBotTimer(room, 1300, () => {
      if (room.phase !== 'DEATH_RESOLUTION' || room.pendingDeathResolution?.queue[0] !== activeId) return;
      const targetId = chooseBotHunterTarget(room, active);
      submitHunterShot(room, activeId, targetId);
      this.clearTimer(room.roomCode);
      this.afterHunterStep(room);
    });
  }

  private schedule(room: RoomState, durationMs: number, fn: () => void) {
    this.clearTimer(room.roomCode);
    room.phaseEndsAt = Date.now() + durationMs;
    room.pausedRemainingMs = null;
    const handle = setTimeout(() => {
      if (room.paused) return;
      room.phaseEndsAt = null;
      fn();
    }, durationMs);
    this.timers.set(room.roomCode, handle);
  }

  private pushNarratorMessage(room: RoomState, text: string) {
    room.narrationText = text;
    room.chat.push({
      id: makeId('msg'),
      channel: 'narrator',
      senderId: 'narrator',
      senderName: 'Quản trò',
      text,
      timestamp: Date.now(),
      isSystem: true,
    });
    if (room.chat.length > 260) {
      room.chat = room.chat.slice(-260);
    }
  }

  private broadcastVoiceStates(roomCode: string) {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    const map = this.voiceStates.get(roomCode);
    for (const viewer of room.players) {
      const socketId = this.playerToSocket.get(viewer.id);
      if (!socketId) continue;
      const channel = getVoiceChannel(room, viewer);
      const payload: Record<string, { micOn: boolean; speaking: boolean }> = {};
      if (map && channel !== 'muted') {
        for (const peer of room.players) {
          if (getVoiceChannel(room, peer) !== channel) continue;
          const state = map.get(peer.id);
          if (state) payload[peer.id] = state;
        }
      }
      this.io.to(socketId).emit('room:voice_states', payload);
    }
  }

  private enforceDeadVoiceMutes(room: RoomState) {
    if (room.phase === 'LOBBY' || room.phase === 'GAME_OVER') return;
    const map = this.voiceStates.get(room.roomCode);
    if (!map) return;
    let changed = false;
    for (const p of room.players) {
      if (!p.alive) {
        const cur = map.get(p.id);
        if (cur && (cur.micOn || cur.speaking)) {
          map.set(p.id, { micOn: false, speaking: false });
          changed = true;
        }
      }
    }
    if (changed) {
      this.broadcastVoiceStates(room.roomCode);
    }
  }

  private broadcastRoom(room: RoomState) {
    this.enforceDeadVoiceMutes(room);
    for (const player of room.players) {
      const sockId = this.playerToSocket.get(player.id);
      if (!sockId) continue;
      const view = buildPlayerView(room, player.id);
      this.io.to(sockId).emit('room:state', view);
    }
  }

  private emitError(socket: Socket, message: string) {
    socket.emit('room:error', { message });
  }

  private async narrateAsync(room: RoomState, ctx: Parameters<typeof generateNarration>[0]) {
    const line = await generateNarration(ctx, room.config.aiNarrationEnabled);
    if (!this.rooms.has(room.roomCode)) return;
    this.pushNarratorMessage(room, line);
    this.broadcastRoom(room);
  }

  private finishGame(room: RoomState, winner: NonNullable<RoomState['winner']>) {
    this.clearTimer(room.roomCode);
    this.clearBotTimers(room.roomCode);
    room.phase = 'GAME_OVER';
    room.nightStep = null;
    room.winner = winner;
    room.phaseEndsAt = null;
    room.paused = false;
    addLog(room, 'win', `${winner.title}: ${winner.reason}`, true);

    // Update registered users' lifetime stats
    for (const p of room.players) {
      if (p.accountUserId) {
        this.authStore.recordMatchOutcome(p.accountUserId, winner.winnerIds.includes(p.id), winner.faction);
      }
    }

    const record: MatchRecord = {
      id: makeId('match'),
      roomCode: room.roomCode,
      roomName: room.config.roomName,
      endedAt: Date.now(),
      daysPlayed: room.dayNumber,
      winnerFaction: winner.faction,
      winnerTitle: winner.title,
      winnerReason: winner.reason,
      players: room.players.map((p) => {
        const r = p.role ?? 'villager';
        return {
          accountUserId: p.accountUserId,
          name: p.name,
          avatarId: p.avatarId,
          role: r,
          faction: ROLE_DEFINITIONS[r].faction,
          alive: p.alive,
          won: winner.winnerIds.includes(p.id),
          deathCause: p.deathCause,
        };
      }),
      stats: room.stats,
      nightHistory: room.nightHistory,
      voteHistory: room.voteHistory,
      highlights: formatMatchHighlights(room),
    };
    this.saveHistory(record);
    this.broadcastRoom(room);
    void this.narrateAsync(room, {
      event: 'GAME_OVER',
      dayNumber: room.dayNumber,
      winnerTitle: winner.title,
    });
  }

  private beginNightPhase(room: RoomState) {
    let firstStep = enterNight(room);
    while (firstStep && getActivePlayersForNightStep(room, firstStep).length === 0) {
      firstStep = advanceNightStep(room);
    }
    if (!firstStep) {
      this.beginDayAnnouncement(room);
      return;
    }
    this.pushNarratorMessage(room, getNightStepCallout(firstStep));
    this.broadcastRoom(room);
    this.scheduleCurrentNightStep(room);
  }

  private scheduleCurrentNightStep(room: RoomState) {
    if (!room.nightStep) {
      this.beginDayAnnouncement(room);
      return;
    }
    const ms = Math.max(8, room.config.nightStepDuration) * 1000;
    this.schedule(room, ms, () => {
      this.proceedNextNightStep(room);
    });
    this.scheduleBotNightActions(room);
  }

  private proceedNextNightStep(room: RoomState) {
    if (room.phase !== 'NIGHT') return;
    this.clearBotTimers(room.roomCode);
    let next = advanceNightStep(room);
    while (next && getActivePlayersForNightStep(room, next).length === 0) {
      next = advanceNightStep(room);
    }
    if (!next) {
      this.beginDayAnnouncement(room);
      return;
    }
    this.pushNarratorMessage(room, getNightStepCallout(next));
    this.broadcastRoom(room);
    this.scheduleCurrentNightStep(room);
  }

  private beginDayAnnouncement(room: RoomState) {
    this.clearBotTimers(room.roomCode);
    const res = resolveNight(room);
    this.broadcastRoom(room);

    if (res.reports.length === 0) {
      void this.narrateAsync(room, { event: 'DAWN_PEACE', dayNumber: room.dayNumber });
    } else {
      void this.narrateAsync(room, {
        event: 'DAWN_DEATH',
        dayNumber: room.dayNumber,
        names: res.reports.map((r) => r.playerName),
      });
    }

    const dur = Math.max(4, room.config.announcementDuration) * 1000;
    this.schedule(room, dur, () => {
      if (res.pendingHunters.length > 0) {
        this.beginHunterResolution(room, res.pendingHunters, 'DISCUSSION', res.reports);
        return;
      }
      const winner = checkWinCondition(room);
      if (winner) {
        this.finishGame(room, winner);
        return;
      }
      this.beginDiscussion(room);
    });
  }

  private beginHunterResolution(
    room: RoomState,
    hunterIds: string[],
    nextPhase: 'DISCUSSION' | 'NIGHT' | 'GAME_OVER',
    summaryDeaths: RoomState['lastNightDeaths']
  ) {
    room.phase = 'DEATH_RESOLUTION';
    room.pendingDeathResolution = {
      queue: [...hunterIds],
      nextPhase,
      summaryDeaths: [...summaryDeaths],
    };
    const active = room.players.find((p) => p.id === hunterIds[0]);
    this.pushNarratorMessage(
      room,
      `Thợ săn ${active?.name ?? ''} đã gục ngã! Hãy chờ phát súng định mệnh cuối cùng.`
    );
    this.broadcastRoom(room);

    this.schedule(room, 25000, () => {
      if (room.phase === 'DEATH_RESOLUTION' && room.pendingDeathResolution?.queue[0]) {
        submitHunterShot(room, room.pendingDeathResolution.queue[0], 'skip');
        this.afterHunterStep(room);
      }
    });
    this.scheduleBotHunterShot(room);
  }

  private afterHunterStep(room: RoomState) {
    const pending = room.pendingDeathResolution;
    if (!pending) {
      this.beginDiscussion(room);
      return;
    }
    if (pending.queue.length > 0) {
      this.broadcastRoom(room);
      this.schedule(room, 25000, () => {
        if (room.phase === 'DEATH_RESOLUTION' && room.pendingDeathResolution?.queue[0]) {
          submitHunterShot(room, room.pendingDeathResolution.queue[0], 'skip');
          this.afterHunterStep(room);
        }
      });
      this.scheduleBotHunterShot(room);
      return;
    }
    const nextPhase = pending.nextPhase;
    room.pendingDeathResolution = null;
    const winner = checkWinCondition(room);
    if (winner || nextPhase === 'GAME_OVER') {
      if (winner) this.finishGame(room, winner);
      else this.beginDiscussion(room);
      return;
    }
    if (nextPhase === 'NIGHT') {
      room.dayNumber += 1;
      this.beginNightPhase(room);
    } else {
      this.beginDiscussion(room);
    }
  }

  private beginDiscussion(room: RoomState) {
    room.phase = 'DISCUSSION';
    room.nightStep = null;
    this.pushNarratorMessage(
      room,
      `Trời sáng rồi! Đến lượt cả làng cùng bàn thảo sôi nổi xem ai đang khả nghi nhất nhé!`
    );
    this.schedule(room, Math.max(15, room.config.discussionDuration) * 1000, () => {
      this.beginVoting(room);
    });
    this.broadcastRoom(room);
    this.scheduleBotDiscussionChat(room);
  }

  private beginVoting(room: RoomState, isRevote = false) {
    this.clearBotTimers(room.roomCode);
    room.phase = 'VOTING';
    if (!isRevote) {
      room.dayVotes = createEmptyDayVotes();
    }
    this.pushNarratorMessage(
      room,
      isRevote
        ? 'Hòa phiếu rồi nha! Mọi người bỏ phiếu lại nhanh trong nhóm hòa nhé!'
        : `Hết giờ thảo luận rồi! Đến lượt cả làng bỏ phiếu chọn ra nghi phạm nào!`
    );
    this.schedule(room, Math.max(12, room.config.votingDuration) * 1000, () => {
      this.finishVoting(room);
    });
    this.broadcastRoom(room);
    this.scheduleBotVotes(room);
  }

  private finishVoting(room: RoomState) {
    if (room.phase !== 'VOTING') return;
    this.clearBotTimers(room.roomCode);
    const res = resolveDayVote(room, Math.random, { deferExecution: true });
    if (res.outcome === 'REVOTE') {
      this.beginVoting(room, true);
      return;
    }
    if (res.outcome === 'LYNCH_DEFENSE' && room.pendingVerdict) {
      const nomineeName = room.pendingVerdict.nomineeName;
      this.pushNarratorMessage(
        room,
        `Khoan đã! ${nomineeName} bị đưa ra bỏ phiếu rồi, bạn có 10 giây phản biện cuối nha!`
      );
      this.broadcastRoom(room);
      this.schedule(room, 10_000, () => {
        this.beginVerdictVote(room);
      });
      this.scheduleBotDefenseChat(room);
      return;
    }
    this.broadcastRoom(room);
    void this.narrateAsync(room, { event: 'VOTE_TIE', dayNumber: room.dayNumber });

    this.schedule(room, Math.max(4, room.config.announcementDuration) * 1000, () => {
      const winner = checkWinCondition(room);
      if (winner) {
        this.finishGame(room, winner);
        return;
      }
      room.dayNumber += 1;
      this.beginNightPhase(room);
    });
  }

  private beginVerdictVote(room: RoomState) {
    if (room.phase !== 'DEFENSE' || !room.pendingVerdict) return;
    this.clearBotTimers(room.roomCode);
    room.phase = 'VERDICT_VOTE';
    this.pushNarratorMessage(
      room,
      `Hết 10 giây phản biện rồi! Đến lượt mọi người chọn SỐNG hay CHẾT cho ${room.pendingVerdict.nomineeName} nhé!`
    );
    this.broadcastRoom(room);
    this.schedule(room, 15_000, () => {
      this.finishVerdictVote(room);
    });
    this.scheduleBotVerdictVotes(room);
  }

  private finishVerdictVote(room: RoomState) {
    if (room.phase !== 'VERDICT_VOTE') return;
    this.clearBotTimers(room.roomCode);
    const res = resolveVerdictVote(room);
    this.broadcastRoom(room);
    if (res.outcome === 'LYNCHED') {
      void this.narrateAsync(room, {
        event: 'VOTE_LYNCH',
        dayNumber: room.dayNumber,
        names: res.nomineeName ? [res.nomineeName] : [],
      });
    }

    this.schedule(room, Math.max(4, room.config.announcementDuration) * 1000, () => {
      if (res.tannerWon) {
        const tannerWin = checkWinCondition(room, res.tannerWon);
        if (tannerWin) {
          this.finishGame(room, tannerWin);
          return;
        }
      }
      if (res.pendingHunters.length > 0) {
        this.beginHunterResolution(room, res.pendingHunters, 'NIGHT', res.reports);
        return;
      }
      const winner = checkWinCondition(room);
      if (winner) {
        this.finishGame(room, winner);
        return;
      }
      room.dayNumber += 1;
      this.beginNightPhase(room);
    });
  }

  private createPlayer(
    name: string,
    avatarId: string,
    isHost: boolean,
    accountUserId: string | null,
    isBot = false
  ): PlayerState {
    return {
      id: makeId(isBot ? 'bot' : 'p'),
      accountUserId,
      name,
      avatarId,
      isHost,
      isReady: isHost || isBot,
      isBot,
      connected: true,
      alive: true,
      role: null,
      originalRole: null,
      deathCause: null,
      diedOnDay: null,
      diedInPhase: null,
      loverId: null,
      elderLives: 1,
      hunterFired: false,
      witchSaveUsed: false,
      witchPoisonUsed: false,
      alphaInfectUsed: false,
      priestWaterUsed: false,
      jailerShotUsed: false,
      lastGuardedId: null,
      lastDefendedId: null,
      enchantedByPiper: false,
      infected: false,
      roleModelId: null,
      doppelgangerTargetId: null,
      seerChecks: [],
      littleGirlClues: [],
      privateIntel: [],
      sessionToken: crypto.randomBytes(24).toString('hex'),
    };
  }

  private getSessionPlayer(socket: Socket): { room: RoomState; player: PlayerState } | null {
    const ref = this.socketToPlayer.get(socket.id);
    if (!ref) return null;
    const room = this.rooms.get(ref.roomCode);
    if (!room) return null;
    const player = room.players.find((p) => p.id === ref.playerId);
    if (!player) return null;
    return { room, player };
  }

  private attachSocket(socket: Socket, room: RoomState, player: PlayerState) {
    const prevSocket = this.playerToSocket.get(player.id);
    if (prevSocket && prevSocket !== socket.id) {
      this.socketToPlayer.delete(prevSocket);
    }
    this.socketToPlayer.set(socket.id, { roomCode: room.roomCode, playerId: player.id });
    this.playerToSocket.set(player.id, socket.id);
    player.connected = true;
    void socket.join(room.roomCode);
  }

  private detachAndRemoveIfLobby(socket: Socket, explicitLeave: boolean) {
    const ref = this.socketToPlayer.get(socket.id);
    if (!ref) return;
    this.socketToPlayer.delete(socket.id);
    const room = this.rooms.get(ref.roomCode);
    if (!room) return;
    const player = room.players.find((p) => p.id === ref.playerId);
    if (!player) return;

    if (this.playerToSocket.get(player.id) === socket.id) {
      this.playerToSocket.delete(player.id);
    }
    player.connected = false;

    const vMap = this.voiceStates.get(room.roomCode);
    if (vMap) {
      vMap.delete(player.id);
      this.broadcastVoiceStates(room.roomCode);
    }
    const channelMap = this.voiceChannels.get(room.roomCode);
    const previousChannel = channelMap?.get(player.id);
    channelMap?.delete(player.id);
    if (channelMap && previousChannel && previousChannel !== 'muted') {
      for (const peer of room.players) {
        if (peer.id === player.id || channelMap.get(peer.id) !== previousChannel) continue;
        const peerSocketId = this.playerToSocket.get(peer.id);
        if (peerSocketId) this.io.to(peerSocketId).emit('voice:peer_left', { playerId: player.id });
      }
    }

    if (explicitLeave && room.phase === 'LOBBY') {
      room.players = room.players.filter((p) => p.id !== player.id);
      if (room.players.every((p) => p.isBot)) {
        this.clearTimer(room.roomCode);
        this.clearBotTimers(room.roomCode);
        this.voiceStates.delete(room.roomCode);
        this.voiceChannels.delete(room.roomCode);
        this.rooms.delete(room.roomCode);
        return;
      }
      if (room.hostId === player.id) {
        const nextHost = room.players.find((p) => !p.isBot) ?? room.players[0];
        room.hostId = nextHost.id;
        nextHost.isHost = true;
        nextHost.isReady = true;
      }
      this.pushNarratorMessage(room, `${player.name} đã rời phòng.`);
    } else if (room.players.every((p) => p.isBot || !p.connected)) {
      setTimeout(() => {
        const latest = this.rooms.get(room.roomCode);
        if (latest && latest.players.every((p) => p.isBot || !p.connected)) {
          this.clearTimer(room.roomCode);
          this.clearBotTimers(room.roomCode);
          this.voiceStates.delete(room.roomCode);
          this.voiceChannels.delete(room.roomCode);
          this.rooms.delete(room.roomCode);
        }
      }, 15 * 60 * 1000);
    }

    this.broadcastRoom(room);
  }

  registerSocket(socket: Socket) {
    socket.on(
      'room:create',
      (payload: {
        name?: string;
        avatarId?: string;
        roomName?: string;
        isPublic?: boolean;
        discussionDuration?: number;
        authToken?: string;
      }) => {
        if (!this.checkRateLimit(socket.id, 6)) return;
        const account = this.authStore.getByToken(payload?.authToken);
        const name = sanitizeText(account?.nickname || payload?.name, MAX_NAME_LEN) || 'Lữ khách';
        const avatarId = sanitizeAvatar(account?.avatarId || payload?.avatarId, 'crow');

        this.detachAndRemoveIfLobby(socket, true);

        const roomCode = generateRoomCode(new Set(this.rooms.keys()));
        const host = this.createPlayer(name, avatarId, true, account?.userId ?? null);
        const cfg = cloneDefaultConfig();
        if (payload?.roomName) {
          const cleanRoomName = sanitizeText(payload.roomName, 36);
          if (cleanRoomName) cfg.roomName = cleanRoomName;
        }
        if (typeof payload?.isPublic === 'boolean') cfg.isPublic = payload.isPublic;
        if (payload?.discussionDuration !== undefined) {
          const dur = Number(payload.discussionDuration);
          if (Number.isFinite(dur)) {
            cfg.discussionDuration = Math.max(20, Math.min(300, Math.floor(dur)));
          }
        }

        const room: RoomState = {
          roomCode,
          createdAt: Date.now(),
          hostId: host.id,
          phase: 'LOBBY',
          dayNumber: 0,
          nightStep: null,
          nightQueue: [],
          paused: false,
          phaseEndsAt: null,
          pausedRemainingMs: null,
          config: cfg,
          players: [host],
          nightActions: createEmptyNightActions(),
          dayVotes: createEmptyDayVotes(),
          lastNightDeaths: [],
          lastNightSavedCount: 0,
          lastNightVictimId: null,
          pendingDoubleKill: false,
          wolfDoubleKillActive: false,
          villagePowersDisabled: false,
          pendingDeathResolution: null,
          pendingVerdict: null,
          lastVoteResult: null,
          narrationText: 'Chào mừng đến ngôi làng cuối cùng. Hãy mời bạn bè cùng bước vào bóng tối.',
          winner: null,
          stats: createEmptyStats(),
          nightHistory: [],
          voteHistory: [],
          log: [],
          chat: [],
        };
        this.rooms.set(roomCode, room);
        this.attachSocket(socket, room, host);
        socket.emit('room:session', {
          roomCode,
          playerId: host.id,
          sessionToken: host.sessionToken,
        });
        this.pushNarratorMessage(room, `${host.name} đã thắp đèn tạo phòng "${cfg.roomName}" (${roomCode}).`);
        this.broadcastRoom(room);
      }
    );

    socket.on(
      'room:join',
      (payload: { roomCode?: string; name?: string; avatarId?: string; authToken?: string }) => {
        if (!this.checkRateLimit(socket.id, 6)) return;
        const roomCode = sanitizeText(payload?.roomCode, 10).toUpperCase();
        const account = this.authStore.getByToken(payload?.authToken);
        const name = sanitizeText(account?.nickname || payload?.name, MAX_NAME_LEN) || 'Lữ khách';
        const avatarId = sanitizeAvatar(account?.avatarId || payload?.avatarId, 'lantern');
        const room = this.rooms.get(roomCode);
        if (!room) {
          this.emitError(socket, 'Không tìm thấy phòng với mã này.');
          return;
        }
        if (room.phase !== 'LOBBY') {
          this.emitError(socket, 'Phòng đang trong trận đấu. Không thể tham gia mới.');
          return;
        }
        if (room.players.length >= room.config.maxPlayers) {
          this.emitError(socket, `Phòng đã đầy (${room.config.maxPlayers} người chơi).`);
          return;
        }
        this.detachAndRemoveIfLobby(socket, true);

        const player = this.createPlayer(name, avatarId, false, account?.userId ?? null);
        room.players.push(player);
        this.attachSocket(socket, room, player);
        socket.emit('room:session', {
          roomCode,
          playerId: player.id,
          sessionToken: player.sessionToken,
        });
        this.pushNarratorMessage(room, `${player.name} đã bước qua cổng làng.`);
        this.broadcastRoom(room);
      }
    );

    socket.on(
      'room:reconnect',
      (payload: { roomCode?: string; playerId?: string; sessionToken?: string }) => {
        const roomCode = sanitizeText(payload?.roomCode, 10).toUpperCase();
        const playerId = sanitizeText(payload?.playerId, 64);
        const token = sanitizeText(payload?.sessionToken, 128);
        const room = this.rooms.get(roomCode);
        if (!room) {
          socket.emit('room:reconnect_failed', { reason: 'Phòng không còn tồn tại.' });
          return;
        }
        const player = room.players.find((p) => p.id === playerId && p.sessionToken === token);
        if (!player) {
          socket.emit('room:reconnect_failed', { reason: 'Phiên kết nối đã hết hạn.' });
          return;
        }
        this.attachSocket(socket, room, player);
        socket.emit('room:session', {
          roomCode,
          playerId: player.id,
          sessionToken: player.sessionToken,
        });
        this.broadcastRoom(room);
      }
    );

    socket.on('room:leave', () => {
      this.detachAndRemoveIfLobby(socket, true);
      socket.emit('room:left');
    });

    socket.on('lobby:ready', (payload: { ready?: boolean }) => {
      if (!this.checkRateLimit(socket.id, 8)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.room.phase !== 'LOBBY') return;
      ctx.player.isReady = ctx.player.isHost ? true : Boolean(payload?.ready);
      this.broadcastRoom(ctx.room);
    });

    socket.on('lobby:config', (payload: { config?: Partial<RuleConfig> }) => {
      if (!this.checkRateLimit(socket.id, 12)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.room.phase !== 'LOBBY') return;
      if (ctx.player.id !== ctx.room.hostId) {
        this.emitError(socket, 'Chỉ chủ phòng mới có thể thay đổi cấu hình luật.');
        return;
      }
      if (payload?.config) {
        ctx.room.config = sanitizeRuleConfig(payload.config, ctx.room.config);
        this.broadcastRoom(ctx.room);
      }
    });

    socket.on('lobby:add_bot', (payload?: { count?: number }) => {
      if (!this.checkRateLimit(socket.id, 10)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.room.phase !== 'LOBBY') return;
      if (ctx.player.id !== ctx.room.hostId) {
        this.emitError(socket, 'Chỉ chủ phòng mới có thể thêm bot.');
        return;
      }
      const room = ctx.room;
      const roomLeft = Math.max(0, room.config.maxPlayers - room.players.length);
      if (roomLeft <= 0) {
        this.emitError(socket, `Phòng đã đầy (${room.config.maxPlayers} người chơi).`);
        return;
      }
      const requested = Math.max(1, Math.min(roomLeft, Math.floor(Number(payload?.count) || 1)));
      const addedNames: string[] = [];
      for (let i = 0; i < requested; i += 1) {
        const { name, avatarId } = pickBotIdentity(room.players);
        const bot = this.createPlayer(name, avatarId, false, null, true);
        room.players.push(bot);
        addedNames.push(name);
      }
      this.pushNarratorMessage(
        room,
        addedNames.length === 1
          ? `${addedNames[0]} đã bước vào làng (sẵn sàng thử nghiệm).`
          : `Đã thêm ${addedNames.length} bot vào làng để thử nghiệm.`
      );
      this.broadcastRoom(room);
    });

    socket.on('lobby:remove_bot', (payload?: { botId?: string }) => {
      if (!this.checkRateLimit(socket.id, 10)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.room.phase !== 'LOBBY') return;
      if (ctx.player.id !== ctx.room.hostId) {
        this.emitError(socket, 'Chỉ chủ phòng mới có thể xóa bot.');
        return;
      }
      const room = ctx.room;
      if (payload?.botId) {
        const target = room.players.find((p) => p.id === payload.botId && p.isBot);
        if (!target) return;
        room.players = room.players.filter((p) => p.id !== target.id);
      } else {
        room.players = room.players.filter((p) => !p.isBot);
      }
      this.broadcastRoom(room);
    });

    socket.on('game:start', () => {
      if (!this.checkRateLimit(socket.id, 5)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      if (ctx.player.id !== ctx.room.hostId) {
        this.emitError(socket, 'Chỉ chủ phòng mới có thể bắt đầu trận đấu.');
        return;
      }
      if (ctx.room.phase !== 'LOBBY' && ctx.room.phase !== 'GAME_OVER') return;
      this.clearBotTimers(ctx.room.roomCode);
      const result = startGame(ctx.room);
      if (!result.ok) {
        this.emitError(socket, result.error ?? 'Chưa đủ điều kiện bắt đầu trận.');
        return;
      }
      this.broadcastRoom(ctx.room);
      void this.narrateAsync(ctx.room, { event: 'GAME_START', dayNumber: 1 });
      this.schedule(ctx.room, Math.max(4, ctx.room.config.roleRevealDuration) * 1000, () => {
        this.beginNightPhase(ctx.room);
      });
    });

    socket.on('game:replay_lobby', () => {
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.player.id !== ctx.room.hostId) return;
      this.clearTimer(ctx.room.roomCode);
      this.clearBotTimers(ctx.room.roomCode);
      ctx.room.phase = 'LOBBY';
      ctx.room.dayNumber = 0;
      ctx.room.nightStep = null;
      ctx.room.winner = null;
      ctx.room.paused = false;
      ctx.room.phaseEndsAt = null;
      ctx.room.pendingVerdict = null;
      ctx.room.lastVoteResult = null;
      ctx.room.lastNightDeaths = [];
      ctx.room.players.forEach((p) => {
        p.alive = true;
        p.role = null;
        p.originalRole = null;
        p.isReady = p.isHost || Boolean(p.isBot);
        p.deathCause = null;
        p.diedOnDay = null;
        p.diedInPhase = null;
        p.loverId = null;
        p.seerChecks = [];
        p.littleGirlClues = [];
        p.privateIntel = [];
        p.witchSaveUsed = false;
        p.witchPoisonUsed = false;
        p.alphaInfectUsed = false;
        p.priestWaterUsed = false;
        p.hunterFired = false;
        p.enchantedByPiper = false;
        p.infected = false;
        p.lastGuardedId = null;
        p.lastDefendedId = null;
      });
      this.pushNarratorMessage(ctx.room, 'Phòng đã mở lại cho ván đấu mới. Hãy nhấn Sẵn sàng!');
      this.broadcastRoom(ctx.room);
    });

    socket.on('game:pause_toggle', () => {
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.player.id !== ctx.room.hostId) return;
      const room = ctx.room;
      if (room.phase === 'LOBBY' || room.phase === 'GAME_OVER') return;
      if (!room.paused) {
        room.paused = true;
        room.pausedRemainingMs = room.phaseEndsAt ? Math.max(1000, room.phaseEndsAt - Date.now()) : 10000;
        room.phaseEndsAt = null;
        this.clearTimer(room.roomCode);
        this.clearBotTimers(room.roomCode);
        addLog(room, 'system', 'Chủ phòng đã tạm dừng trận đấu.');
      } else {
        room.paused = false;
        const remaining = room.pausedRemainingMs ?? 10000;
        room.pausedRemainingMs = null;
        addLog(room, 'system', 'Trận đấu tiếp tục.');
        this.schedule(room, remaining, () => {
          if (room.phase === 'ROLE_REVEAL') this.beginNightPhase(room);
          else if (room.phase === 'NIGHT') this.proceedNextNightStep(room);
          else if (room.phase === 'DAY_ANNOUNCEMENT') this.beginDiscussion(room);
          else if (room.phase === 'DISCUSSION') this.beginVoting(room);
          else if (room.phase === 'VOTING') this.finishVoting(room);
          else if (room.phase === 'DEFENSE') this.beginVerdictVote(room);
          else if (room.phase === 'VERDICT_VOTE') this.finishVerdictVote(room);
          else if (room.phase === 'VOTE_RESULT') {
            room.dayNumber += 1;
            this.beginNightPhase(room);
          } else if (room.phase === 'DEATH_RESOLUTION') {
            if (room.pendingDeathResolution?.queue[0]) {
              submitHunterShot(room, room.pendingDeathResolution.queue[0], 'skip');
              this.afterHunterStep(room);
            }
          }
        });
        if (room.phase === 'NIGHT') this.scheduleBotNightActions(room);
        else if (room.phase === 'DISCUSSION') this.scheduleBotDiscussionChat(room);
        else if (room.phase === 'VOTING') this.scheduleBotVotes(room);
        else if (room.phase === 'DEFENSE') this.scheduleBotDefenseChat(room);
        else if (room.phase === 'VERDICT_VOTE') this.scheduleBotVerdictVotes(room);
        else if (room.phase === 'DEATH_RESOLUTION') this.scheduleBotHunterShot(room);
      }
      this.broadcastRoom(room);
    });

    socket.on('game:skip_discussion', () => {
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.player.id !== ctx.room.hostId || ctx.room.phase !== 'DISCUSSION') return;
      this.clearTimer(ctx.room.roomCode);
      this.beginVoting(ctx.room);
    });

    socket.on('night:action', (payload: NightActionPayload) => {
      if (!this.checkRateLimit(socket.id, 6)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const res = submitNightAction(ctx.room, ctx.player.id, payload);
      if (!res.ok) {
        this.emitError(socket, res.error ?? 'Hành động không hợp lệ.');
        return;
      }
      if (res.seerResult) {
        socket.emit('seer:result', res.seerResult);
      }
      this.broadcastRoom(ctx.room);
      if (res.stepCompleted && !ctx.room.paused) {
        this.clearTimer(ctx.room.roomCode);
        const delayMs = res.seerResult ? 2800 : 1200;
        this.schedule(ctx.room, delayMs, () => {
          this.proceedNextNightStep(ctx.room);
        });
      }
    });

    socket.on('day:vote', (payload: { targetId?: string }) => {
      if (!this.checkRateLimit(socket.id, 8)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const targetId = sanitizeText(payload?.targetId, 64);
      const res = submitDayVote(ctx.room, ctx.player.id, targetId || 'skip');
      if (!res.ok) {
        this.emitError(socket, res.error ?? 'Không thể bỏ phiếu.');
        return;
      }
      this.broadcastRoom(ctx.room);
      if (res.allVoted && !ctx.room.paused) {
        this.clearTimer(ctx.room.roomCode);
        this.schedule(ctx.room, 900, () => {
          this.finishVoting(ctx.room);
        });
      }
    });

    socket.on('verdict:vote', (payload: { choice?: string }) => {
      if (!this.checkRateLimit(socket.id, 8)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const raw = payload?.choice;
      if (raw !== 'execute' && raw !== 'spare') {
        this.emitError(socket, 'Lựa chọn phán quyết không hợp lệ.');
        return;
      }
      const res = submitVerdictVote(ctx.room, ctx.player.id, raw as VerdictChoice);
      if (!res.ok) {
        this.emitError(socket, res.error ?? 'Không thể gửi phán quyết.');
        return;
      }
      this.broadcastRoom(ctx.room);
      if (res.allVoted && !ctx.room.paused) {
        this.clearTimer(ctx.room.roomCode);
        this.schedule(ctx.room, 900, () => {
          this.finishVerdictVote(ctx.room);
        });
      }
    });

    socket.on('hunter:shoot', (payload: { targetId?: string }) => {
      if (!this.checkRateLimit(socket.id, 5)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const targetId = sanitizeText(payload?.targetId, 64);
      const res = submitHunterShot(ctx.room, ctx.player.id, targetId || 'skip');
      if (!res.ok) {
        this.emitError(socket, res.error ?? 'Không thể nổ súng.');
        return;
      }
      this.clearTimer(ctx.room.roomCode);
      this.afterHunterStep(ctx.room);
    });

    socket.on('chat:send', (payload: { channel?: ChatChannel; text?: string }) => {
      if (!this.checkRateLimit(socket.id, 5)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const channel: ChatChannel =
        payload?.channel === 'wolf' ||
        payload?.channel === 'dead' ||
        payload?.channel === 'jailer' ||
        payload?.channel === 'lovers'
          ? payload.channel
          : 'public';
      const check = canSendChatMessage(ctx.room, ctx.player, channel);
      if (!check.ok) {
        this.emitError(socket, check.error ?? 'Không thể gửi tin nhắn ở kênh này.');
        return;
      }
      const text = sanitizeText(payload?.text, MAX_CHAT_LEN);
      if (!text) return;
      ctx.room.chat.push({
        id: makeId('msg'),
        channel,
        senderId: ctx.player.id,
        senderName: ctx.player.name,
        senderAvatarId: ctx.player.avatarId,
        text,
        timestamp: Date.now(),
      });
      if (ctx.room.chat.length > 260) {
        ctx.room.chat = ctx.room.chat.slice(-260);
      }
      this.broadcastRoom(ctx.room);
    });

    socket.on('voice:join', () => {
      if (!this.checkRateLimit(socket.id, 6)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const { room, player } = ctx;
      const myChannel = getVoiceChannel(room, player);
      const channelMap = this.voiceChannels.get(room.roomCode) ?? new Map<string, VoiceChannel>();
      const previousChannel = channelMap.get(player.id);
      if (previousChannel && previousChannel !== myChannel && previousChannel !== 'muted') {
        for (const peer of room.players) {
          if (peer.id === player.id || channelMap.get(peer.id) !== previousChannel) continue;
          const peerSocketId = this.playerToSocket.get(peer.id);
          if (peerSocketId) this.io.to(peerSocketId).emit('voice:peer_left', { playerId: player.id });
        }
      }
      channelMap.set(player.id, myChannel);
      this.voiceChannels.set(room.roomCode, channelMap);
      const map = this.voiceStates.get(room.roomCode) ?? new Map();
      if (myChannel === 'muted') {
        map.set(player.id, { micOn: false, speaking: false });
      } else if (!map.has(player.id)) {
        map.set(player.id, { micOn: false, speaking: false });
      }
      this.voiceStates.set(room.roomCode, map);
      if (myChannel !== 'muted') {
        for (const peer of room.players) {
          if (
            peer.id === player.id ||
            peer.isBot ||
            !peer.connected ||
            channelMap.get(peer.id) !== myChannel ||
            getVoiceChannel(room, peer) !== myChannel
          ) {
            continue;
          }
          const peerSocketId = this.playerToSocket.get(peer.id);
          if (!peerSocketId) continue;
          socket.emit('voice:peer_joined', { playerId: peer.id });
          this.io.to(peerSocketId).emit('voice:peer_joined', { playerId: player.id });
        }
      }
      this.broadcastVoiceStates(room.roomCode);
    });

    socket.on('voice:state', (payload: { micOn?: boolean; speaking?: boolean }) => {
      if (!this.checkRateLimit(socket.id, 18)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const { room, player } = ctx;
      const channel = getVoiceChannel(room, player);
      const channelAllowed = channel !== 'muted';
      const micOn = channelAllowed && Boolean(payload?.micOn);
      const speaking = channelAllowed && micOn && Boolean(payload?.speaking);
      const map = this.voiceStates.get(room.roomCode) ?? new Map();
      const prev = map.get(player.id);
      if (!prev || prev.micOn !== micOn || prev.speaking !== speaking) {
        map.set(player.id, { micOn, speaking });
        this.voiceStates.set(room.roomCode, map);
        this.broadcastVoiceStates(room.roomCode);
      }
    });

    socket.on(
      'voice:signal',
      (payload: { toPlayerId?: string; signal?: { type?: string; sdp?: string; candidate?: unknown } }) => {
        if (!this.checkRateLimit(socket.id, 120, this.voiceSignalRateLimits)) return;
        const ctx = this.getSessionPlayer(socket);
        if (!ctx) return;
        const toPlayerId = sanitizeText(payload?.toPlayerId, 64);
        if (!toPlayerId || toPlayerId === ctx.player.id || !payload?.signal) return;
        const target = ctx.room.players.find((p) => p.id === toPlayerId && !p.isBot);
        if (!target) return;
        const senderChannel = getVoiceChannel(ctx.room, ctx.player);
        if (senderChannel === 'muted' || senderChannel !== getVoiceChannel(ctx.room, target)) return;
        const targetSockId = this.playerToSocket.get(target.id);
        if (!targetSockId) return;
        // Reject oversized signaling blobs
        const rawLen = JSON.stringify(payload.signal).length;
        if (rawLen > 32_000) return;
        this.io.to(targetSockId).emit('voice:signal', {
          fromPlayerId: ctx.player.id,
          signal: payload.signal,
        });
      }
    );

    socket.on('disconnect', () => {
      this.rateLimits.delete(socket.id);
      this.voiceSignalRateLimits.delete(socket.id);
      this.detachAndRemoveIfLobby(socket, false);
    });
  }
}
