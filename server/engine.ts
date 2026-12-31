import { ROLE_DEFINITIONS, ROLE_IDS, countConfiguredRoles, getDeathCauseLabel } from '../shared/roles.ts';
import type {
  ChatChannel,
  DayVoteState,
  DeathCause,
  DeathReport,
  GameLogEntry,
  MatchWinner,
  NightActionBuffer,
  NightPromptState,
  NightSubStep,
  PlayerState,
  PlayerView,
  PlayerViewPlayer,
  RoleId,
  RoomState,
  RuleConfig,
  VerdictChoice,
} from '../shared/types.ts';
import { enqueueNightAction } from './engine/actionQueue.ts';
import { evaluateWinCondition } from './engine/winEngine.ts';

let logCounter = 0;

export function makeId(prefix: string): string {
  logCounter += 1;
  return `${prefix}_${Date.now()}_${logCounter}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createEmptyNightActions(): NightActionBuffer {
  return {
    cupidPair: null,
    moonMaidenTarget: null,
    jailerTarget: null,
    jailerShootTarget: null,
    wolfVotes: {},
    wolfSecondaryVotes: {},
    alphaInfectTarget: null,
    bigBadWolfTarget: null,
    whiteWolfTarget: null,
    serialKillerTarget: null,
    piperTargets: [],
    guardTarget: null,
    defenderTarget: null,
    priestTarget: null,
    seerTarget: null,
    mediumTarget: null,
    detectivePair: null,
    witchSave: false,
    witchPoisonTarget: null,
    littleGirlPeek: false,
    stepSubmittedBy: {},
    queue: [],
  };
}

export function createEmptyDayVotes(): DayVoteState {
  return {
    votes: {},
    revoteCandidates: null,
    isRevote: false,
  };
}

export function createEmptyStats() {
  return {
    bittenIds: [] as string[],
    lynchedIds: [] as string[],
    savedIds: [] as string[],
    poisonedIds: [] as string[],
    hunterShotIds: [] as string[],
    heartbreakIds: [] as string[],
    infectedIds: [] as string[],
    serialKilledIds: [] as string[],
    abilitiesUsed: 0,
  };
}

export function addLog(
  room: RoomState,
  kind: GameLogEntry['kind'],
  text: string,
  publicVisible = true,
  extra?: { actorName?: string; targetName?: string }
) {
  room.log.push({
    id: makeId('log'),
    timestamp: Date.now(),
    day: room.dayNumber,
    phase: room.phase,
    kind,
    text,
    publicVisible,
    ...extra,
  });
}

export function addPrivateIntel(
  player: PlayerState,
  night: number,
  kind: 'seer' | 'medium' | 'detective' | 'little_girl' | 'priest' | 'system',
  text: string,
  highlight = false
) {
  player.privateIntel.push({ night, kind, text, highlight });
}

export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function validateStartCondition(room: RoomState): { ok: boolean; error?: string } {
  const playerCount = room.players.length;
  const minP = Math.max(4, room.config.minPlayers || 4);
  if (playerCount < minP) {
    return { ok: false, error: `Cần tối thiểu ${minP} người chơi để bắt đầu trận đấu.` };
  }
  const roleCount = countConfiguredRoles(room.config.roles);
  if (roleCount !== playerCount) {
    return {
      ok: false,
      error: `Số vai trò (${roleCount}) phải khớp đúng số người chơi (${playerCount}).`,
    };
  }
  const wolfCount =
    (room.config.roles.werewolf || 0) +
    (room.config.roles.alpha_wolf || 0) +
    (room.config.roles.wolf_cub || 0) +
    (room.config.roles.big_bad_wolf || 0) +
    (room.config.roles.white_wolf || 0) +
    (room.config.roles.lone_wolf || 0);
  const killerCount = room.config.roles.serial_killer || 0;
  if (wolfCount < 1 && killerCount < 1) {
    return { ok: false, error: 'Cần ít nhất 1 Ma sói (hoặc Sát nhân hàng loạt) trong trận.' };
  }
  if (wolfCount >= playerCount - wolfCount && wolfCount > 0) {
    return { ok: false, error: 'Số Ma sói phải ít hơn phe còn lại khi khởi đầu.' };
  }
  const unready = room.players.filter((p) => !p.isHost && !p.isReady);
  if (unready.length > 0) {
    return {
      ok: false,
      error: `Vẫn còn ${unready.length} người chơi chưa sẵn sàng.`,
    };
  }
  return { ok: true };
}

export function isWolfPackMember(role: RoleId | null): boolean {
  if (!role) return false;
  return ROLE_DEFINITIONS[role].isNightWolfPack;
}

export function countsAsWolfForWin(role: RoleId | null): boolean {
  if (!role) return false;
  return ROLE_DEFINITIONS[role].countsAsWolfForWin;
}

export function appearsAsWolfToSeer(role: RoleId | null): boolean {
  if (!role) return false;
  return ROLE_DEFINITIONS[role].appearsAsWolfToSeer || getAlignmentBucket(role) !== 'VILLAGE';
}

function getAlignmentBucket(role: RoleId | null): 'VILLAGE' | 'WOLF' | 'SOLO' {
  if (!role) return 'VILLAGE';
  return ROLE_DEFINITIONS[role].faction;
}

function hasAnyOriginalWolfDied(room: RoomState): boolean {
  return room.players.some((p) => !p.alive && isWolfPackMember(p.originalRole));
}

export function startGame(room: RoomState, rng: () => number = Math.random): { ok: boolean; error?: string } {
  const check = validateStartCondition(room);
  if (!check.ok) return check;

  const deck: RoleId[] = [];
  for (const id of ROLE_IDS) {
    const count = room.config.roles[id] || 0;
    for (let i = 0; i < count; i += 1) {
      deck.push(id);
    }
  }
  const dealt = shuffle(deck, rng);

  room.players.forEach((p, idx) => {
    const role = dealt[idx];
    p.role = role;
    p.originalRole = role;
    p.alive = true;
    p.deathCause = null;
    p.diedOnDay = null;
    p.diedInPhase = null;
    p.loverId = null;
    p.elderLives = role === 'elder' && room.config.elderHasTwoLives ? 2 : 1;
    p.hunterFired = false;
    p.witchSaveUsed = false;
    p.witchPoisonUsed = false;
    p.alphaInfectUsed = false;
    p.priestWaterUsed = false;
    p.jailerShotUsed = false;
    p.lastGuardedId = null;
    p.lastDefendedId = null;
    p.enchantedByPiper = false;
    p.infected = false;
    p.roleModelId = null;
    p.doppelgangerTargetId = null;
    p.seerChecks = [];
    p.littleGirlClues = [];
    p.privateIntel = [];
  });

  room.phase = 'ROLE_REVEAL';
  room.dayNumber = 1;
  room.nightStep = null;
  room.nightQueue = [];
  room.paused = false;
  room.pausedRemainingMs = null;
  room.nightActions = createEmptyNightActions();
  room.dayVotes = createEmptyDayVotes();
  room.lastNightDeaths = [];
  room.lastNightSavedCount = 0;
  room.lastNightVictimId = null;
  room.pendingDoubleKill = false;
  room.wolfDoubleKillActive = false;
  room.villagePowersDisabled = false;
  room.pendingDeathResolution = null;
  room.lastVoteResult = null;
  room.winner = null;
  room.stats = createEmptyStats();
  room.nightHistory = [];
  room.voteHistory = [];
  room.log = [];
  room.chat = room.chat.filter((m) => m.channel === 'public' && m.isSystem).slice(-5);
  room.narrationText = 'Ánh trăng máu vừa nhô lên sau đỉnh giáo đường. Hãy ghi nhớ thân phận bí mật của mình.';
  addLog(room, 'phase', 'Trận đấu bắt đầu! Các vai trò bí mật đã được phân chia.');
  return { ok: true };
}

/**
 * Dynamic Night Action Scheduler based on living roles, night number, and room rule config.
 */
export function buildNightQueue(room: RoomState): NightSubStep[] {
  const queue: NightSubStep[] = [];
  const alive = room.players.filter((p) => p.alive);
  const dead = room.players.filter((p) => !p.alive);
  const powersOk = !room.villagePowersDisabled;

  if (room.dayNumber === 1) {
    if (powersOk && alive.some((p) => p.role === 'cupid')) queue.push('CUPID');
    if (alive.some((p) => p.role === 'wild_child')) queue.push('WILD_CHILD');
    if (alive.some((p) => p.role === 'doppelganger')) queue.push('DOPPELGANGER');
  }
  if (powersOk && alive.some((p) => p.role === 'moon_maiden')) queue.push('MOON_MAIDEN');
  if (powersOk && alive.some((p) => p.role === 'jailer')) queue.push('JAILER');
  if (alive.some((p) => isWolfPackMember(p.role))) {
    queue.push('WEREWOLF');
  }
  if (alive.some((p) => p.role === 'alpha_wolf' && !p.alphaInfectUsed)) {
    queue.push('ALPHA_WOLF');
  }
  if (alive.some((p) => p.role === 'big_bad_wolf') && !hasAnyOriginalWolfDied(room)) {
    queue.push('BIG_BAD_WOLF');
  }
  if (
    room.config.littleGirlEnabled &&
    powersOk &&
    alive.some((p) => p.role === 'little_girl') &&
    alive.some((p) => isWolfPackMember(p.role))
  ) {
    queue.push('LITTLE_GIRL');
  }
  if (
    room.dayNumber % 2 === 0 &&
    alive.some((p) => p.role === 'white_wolf') &&
    alive.filter((p) => isWolfPackMember(p.role) && p.role !== 'white_wolf').length > 0
  ) {
    queue.push('WHITE_WOLF');
  }
  if (alive.some((p) => p.role === 'serial_killer')) {
    queue.push('SERIAL_KILLER');
  }
  if (alive.some((p) => p.role === 'piper')) {
    queue.push('PIPER');
  }
  if (powersOk && alive.some((p) => p.role === 'guard')) {
    queue.push('GUARD');
  }
  if (powersOk && alive.some((p) => p.role === 'defender')) {
    queue.push('DEFENDER');
  }
  if (powersOk && alive.some((p) => p.role === 'priest' && !p.priestWaterUsed)) {
    queue.push('PRIEST');
  }
  if (powersOk && alive.some((p) => p.role === 'seer')) {
    queue.push('SEER');
  }
  if (powersOk && dead.length > 0 && alive.some((p) => p.role === 'medium')) {
    queue.push('MEDIUM');
  }
  if (powersOk && alive.length >= 3 && alive.some((p) => p.role === 'detective')) {
    queue.push('DETECTIVE');
  }
  if (
    powersOk &&
    alive.some((p) => p.role === 'witch' && (!p.witchSaveUsed || !p.witchPoisonUsed))
  ) {
    queue.push('WITCH');
  }
  return queue;
}

export function enterNight(room: RoomState): NightSubStep | null {
  room.phase = 'NIGHT';
  room.nightActions = createEmptyNightActions();
  room.dayVotes = createEmptyDayVotes();
  room.lastNightDeaths = [];
  room.lastNightSavedCount = 0;
  room.lastNightVictimId = null;
  room.wolfDoubleKillActive = room.pendingDoubleKill;
  room.pendingDoubleKill = false;

  const queue = buildNightQueue(room);
  room.nightQueue = queue;
  room.nightStep = queue[0] ?? null;

  addLog(
    room,
    'phase',
    room.wolfDoubleKillActive
      ? `Đêm thứ ${room.dayNumber} buông xuống. Cơn thịnh nộ của Sói con khiến đàn Sói có thể chọn 2 nạn nhân!`
      : `Đêm thứ ${room.dayNumber} buông xuống. Cả ngôi làng chìm vào màn sương lạnh.`
  );
  return room.nightStep;
}

export function getActivePlayersForNightStep(room: RoomState, step: NightSubStep): PlayerState[] {
  const alive = room.players.filter((p) => p.alive);
  const active = alive.filter((p) => p.id !== room.nightActions.moonMaidenTarget);
  switch (step) {
    case 'CUPID':
      return active.filter((p) => p.role === 'cupid');
    case 'WILD_CHILD':
      return active.filter((p) => p.role === 'wild_child');
    case 'DOPPELGANGER':
      return active.filter((p) => p.role === 'doppelganger');
    case 'WEREWOLF':
      return active.filter((p) => isWolfPackMember(p.role));
    case 'ALPHA_WOLF':
      return active.filter((p) => p.role === 'alpha_wolf' && !p.alphaInfectUsed);
    case 'BIG_BAD_WOLF':
      return active.filter((p) => p.role === 'big_bad_wolf');
    case 'LITTLE_GIRL':
      return active.filter((p) => p.role === 'little_girl');
    case 'WHITE_WOLF':
      return active.filter((p) => p.role === 'white_wolf');
    case 'SERIAL_KILLER':
      return active.filter((p) => p.role === 'serial_killer');
    case 'PIPER':
      return active.filter((p) => p.role === 'piper');
    case 'GUARD':
      return active.filter((p) => p.role === 'guard');
    case 'DEFENDER':
      return active.filter((p) => p.role === 'defender');
    case 'PRIEST':
      return active.filter((p) => p.role === 'priest' && !p.priestWaterUsed);
    case 'SEER':
      return active.filter((p) => p.role === 'seer');
    case 'MEDIUM':
      return active.filter((p) => p.role === 'medium');
    case 'DETECTIVE':
      return active.filter((p) => p.role === 'detective');
    case 'MOON_MAIDEN':
      return active.filter((p) => p.role === 'moon_maiden');
    case 'JAILER':
      return active.filter((p) => p.role === 'jailer');
    case 'WITCH':
      return active.filter((p) => p.role === 'witch' && (!p.witchSaveUsed || !p.witchPoisonUsed));
  }
}

export function getEligibleTargetsForStep(room: RoomState, player: PlayerState, step: NightSubStep): string[] {
  const alive = room.players.filter((p) => p.alive);
  const dead = room.players.filter((p) => !p.alive);
  switch (step) {
    case 'CUPID':
      return alive.map((p) => p.id);
    case 'WILD_CHILD':
    case 'DOPPELGANGER':
    case 'SERIAL_KILLER':
    case 'PRIEST':
    case 'SEER':
    case 'DETECTIVE':
    case 'MOON_MAIDEN':
    case 'JAILER':
      return alive.filter((p) => p.id !== player.id).map((p) => p.id);
    case 'PIPER':
      return alive.filter((p) => p.id !== player.id && !p.enchantedByPiper).map((p) => p.id);
    case 'WEREWOLF':
    case 'BIG_BAD_WOLF':
      return alive.filter((p) => !isWolfPackMember(p.role)).map((p) => p.id);
    case 'ALPHA_WOLF':
      return room.lastNightVictimId ? [room.lastNightVictimId] : [];
    case 'WHITE_WOLF':
      return alive.filter((p) => isWolfPackMember(p.role) && p.id !== player.id).map((p) => p.id);
    case 'GUARD':
      return alive
        .filter((p) => {
          if (!room.config.guardCanSelfProtect && p.id === player.id) return false;
          if (room.config.noConsecutiveGuard && player.lastGuardedId === p.id) return false;
          return true;
        })
        .map((p) => p.id);
    case 'DEFENDER':
      return alive
        .filter((p) => p.id !== player.id && p.id !== player.lastDefendedId)
        .map((p) => p.id);
    case 'MEDIUM':
      return dead.map((p) => p.id);
    case 'WITCH':
      return alive.map((p) => p.id);
    case 'LITTLE_GIRL':
      return [];
  }
}

function resolvePluralityTarget(votes: Record<string, string>, rng: () => number): string | null {
  const counts: Record<string, number> = {};
  for (const targetId of Object.values(votes)) {
    if (!targetId) continue;
    counts[targetId] = (counts[targetId] || 0) + 1;
  }
  const entries = Object.entries(counts);
  if (entries.length === 0) return null;
  const maxVotes = Math.max(...entries.map(([, c]) => c));
  const tied = entries.filter(([, c]) => c === maxVotes).map(([id]) => id);
  return tied[Math.floor(rng() * tied.length)] ?? null;
}

export interface NightActionPayload {
  action:
    | 'cupid'
    | 'wild_child'
    | 'doppelganger'
    | 'wolf_bite'
    | 'alpha_infect'
    | 'big_bad_wolf'
    | 'little_girl'
    | 'white_wolf'
    | 'serial_killer'
    | 'piper'
    | 'guard'
    | 'defender'
    | 'priest'
    | 'seer'
    | 'medium'
    | 'detective'
    | 'moon_maiden'
    | 'jailer'
    | 'witch'
    | 'skip';
  targetId?: string;
  secondaryTargetId?: string;
  pairIds?: [string, string];
  save?: boolean;
  infect?: boolean;
  poisonTargetId?: string | null;
  peek?: boolean;
  shoot?: boolean;
  jailerDecision?: boolean;
}

export function submitNightAction(
  room: RoomState,
  playerId: string,
  payload: NightActionPayload,
  rng: () => number = Math.random
): {
  ok: boolean;
  error?: string;
  seerResult?: { targetName: string; isWolf: boolean; title?: string };
  stepCompleted?: boolean;
} {
  if (room.phase !== 'NIGHT' || !room.nightStep) {
    return { ok: false, error: 'Hiện không phải lúc thực hiện kỹ năng ban đêm.' };
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player || !player.alive || !player.role) {
    return { ok: false, error: 'Người chơi không còn sống để hành động.' };
  }
  const step = room.nightStep;
  const activeActors = getActivePlayersForNightStep(room, step);
  if (!activeActors.some((a) => a.id === player.id)) {
    return { ok: false, error: 'Chưa đến lượt vai trò của bạn.' };
  }
  if (room.nightActions.stepSubmittedBy[player.id] && step !== 'WEREWOLF') {
    return { ok: false, error: 'Bạn đã gửi hành động cho lượt này rồi.' };
  }
  if (step !== 'MOON_MAIDEN' && room.nightActions.moonMaidenTarget === player.id) {
    return { ok: false, error: 'Nguyệt nữ đã ngủ cùng bạn và vô hiệu hóa kỹ năng đêm nay.' };
  }

  const eligible = getEligibleTargetsForStep(room, player, step);
  let seerResult: { targetName: string; isWolf: boolean; title?: string } | undefined;

  if (payload.action === 'skip') {
    room.nightActions.stepSubmittedBy[player.id] = true;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [],
      actionType: 'SKIP',
      valid: true,
    });
  } else if (step === 'MOON_MAIDEN') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Nguyệt nữ chỉ có thể ngủ cùng một người sống khác.' };
    }
    room.nightActions.moonMaidenTarget = payload.targetId;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: 'MOON_MAIDEN',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'JAILER') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Mục tiêu cầm tù không hợp lệ.' };
    }
    const isDecision = payload.jailerDecision === true || payload.shoot !== undefined;
    if (!isDecision) {
      room.nightActions.jailerTarget = payload.targetId;
      return { ok: true, stepCompleted: false };
    }
    if (
      room.nightActions.jailerTarget !== payload.targetId &&
      payload.jailerDecision === true
    ) {
      return { ok: false, error: 'Bạn phải cầm tù mục tiêu trước khi tra hỏi.' };
    }
    if (room.nightActions.jailerTarget !== payload.targetId) {
      room.nightActions.jailerTarget = payload.targetId;
    }
    const shouldShoot = payload.shoot === true;
    if (shouldShoot && player.jailerShotUsed) {
      return { ok: false, error: 'Bạn đã dùng phát súng duy nhất của Kẻ cầm tù.' };
    }
    room.nightActions.jailerTarget = payload.targetId;
    if (shouldShoot) {
      room.nightActions.jailerShootTarget = payload.targetId;
      player.jailerShotUsed = true;
    }
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: 'JAILER',
      valid: true,
      result: shouldShoot ? 'SHOT' : 'JAIL',
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'CUPID') {
    if (!payload.pairIds || payload.pairIds.length !== 2) {
      return { ok: false, error: 'Cần chọn đúng 2 người để ghép đôi.' };
    }
    const [a, b] = payload.pairIds;
    if (a === b || !eligible.includes(a) || !eligible.includes(b)) {
      return { ok: false, error: 'Vui lòng chọn đúng 2 người còn sống khác nhau.' };
    }
    room.nightActions.cupidPair = [a, b];
    const pa = room.players.find((p) => p.id === a)!;
    const pb = room.players.find((p) => p.id === b)!;
    pa.loverId = pb.id;
    pb.loverId = pa.id;
    addLog(room, 'ability', `Cupid đã ghép đôi ${pa.name} và ${pb.name}.`, false);
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [a, b],
      actionType: 'CUPID',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'WILD_CHILD') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Vui lòng chọn 1 người làm hình mẫu.' };
    }
    player.roleModelId = payload.targetId;
    const target = room.players.find((p) => p.id === payload.targetId)!;
    addPrivateIntel(player, room.dayNumber, 'system', `Bạn đã chọn ${target.name} làm hình mẫu.`);
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [target.id],
      actionType: 'WILD_CHILD',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'DOPPELGANGER') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Vui lòng chọn 1 người để sao chép.' };
    }
    player.doppelgangerTargetId = payload.targetId;
    const target = room.players.find((p) => p.id === payload.targetId)!;
    addPrivateIntel(player, room.dayNumber, 'system', `Bạn đang gắn số phận sao chép với ${target.name}.`);
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [target.id],
      actionType: 'DOPPELGANGER',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'WEREWOLF') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Mục tiêu tấn công không hợp lệ.' };
    }
    room.nightActions.wolfVotes[player.id] = payload.targetId;
    const tIds = [payload.targetId];
    if (room.wolfDoubleKillActive && payload.secondaryTargetId) {
      if (payload.secondaryTargetId !== payload.targetId && eligible.includes(payload.secondaryTargetId)) {
        room.nightActions.wolfSecondaryVotes[player.id] = payload.secondaryTargetId;
        tIds.push(payload.secondaryTargetId);
      }
    }
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: tIds,
      actionType: 'WEREWOLF',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'ALPHA_WOLF') {
    if (payload.infect && room.lastNightVictimId && !player.alphaInfectUsed) {
      room.nightActions.alphaInfectTarget = room.lastNightVictimId;
      player.alphaInfectUsed = true;
      enqueueNightAction(room, {
        playerId: player.id,
        roleId: player.role,
        targetIds: [room.lastNightVictimId],
        actionType: 'ALPHA_WOLF',
        valid: true,
      });
    }
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'BIG_BAD_WOLF') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Mục tiêu Sói lớn không hợp lệ.' };
    }
    room.nightActions.bigBadWolfTarget = payload.targetId;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: 'BIG_BAD_WOLF',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'LITTLE_GIRL') {
    room.nightActions.littleGirlPeek = Boolean(payload.peek);
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [],
      actionType: 'LITTLE_GIRL',
      valid: true,
      result: payload.peek ? 'PEEK' : 'SLEEP',
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'WHITE_WOLF') {
    if (payload.targetId && !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Chỉ có thể chọn một Ma sói khác còn sống.' };
    }
    room.nightActions.whiteWolfTarget = payload.targetId ?? null;
    if (payload.targetId) {
      enqueueNightAction(room, {
        playerId: player.id,
        roleId: player.role,
        targetIds: [payload.targetId],
        actionType: 'WHITE_WOLF',
        valid: true,
      });
    }
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'SERIAL_KILLER') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Mục tiêu không hợp lệ.' };
    }
    room.nightActions.serialKillerTarget = payload.targetId;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: 'SERIAL_KILLER',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'PIPER') {
    const picked = payload.pairIds
      ? payload.pairIds.filter((id) => eligible.includes(id))
      : payload.targetId && eligible.includes(payload.targetId)
        ? [payload.targetId]
        : [];
    if (picked.length === 0) {
      return { ok: false, error: 'Chọn ít nhất 1 người để thôi miên.' };
    }
    room.nightActions.piperTargets = Array.from(new Set(picked)).slice(0, 2);
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: room.nightActions.piperTargets,
      actionType: 'PIPER',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'GUARD') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return {
        ok: false,
        error: room.config.noConsecutiveGuard
          ? 'Không thể bảo vệ cùng một người hai đêm liên tiếp.'
          : 'Mục tiêu bảo vệ không hợp lệ.',
      };
    }
    room.nightActions.guardTarget = payload.targetId;
    player.lastGuardedId = payload.targetId;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: 'GUARD',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'DEFENDER') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Hộ vệ không được tự che chở và không lặp người đêm trước.' };
    }
    room.nightActions.defenderTarget = payload.targetId;
    player.lastDefendedId = payload.targetId;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: 'DEFENDER',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'PRIEST') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Mục tiêu Nước thánh không hợp lệ.' };
    }
    room.nightActions.priestTarget = payload.targetId;
    player.priestWaterUsed = true;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: 'PRIEST',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === 'SEER') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Tiên tri chỉ được soi một người còn sống khác.' };
    }
    const target = room.players.find((p) => p.id === payload.targetId)!;
    const isWolf = appearsAsWolfToSeer(target.role);
    room.nightActions.seerTarget = target.id;
    player.seerChecks.push({ targetId: target.id, targetName: target.name, isWolf, night: room.dayNumber });
    addPrivateIntel(
      player,
      room.dayNumber,
      'seer',
      `Soi ${target.name}: ${isWolf ? 'PHE KHÁC (đỏ)' : 'PHE DÂN (xanh)'}.`,
      isWolf
    );
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [target.id],
      actionType: 'SEER',
      valid: true,
      result: isWolf ? 'WOLF' : 'NOT_WOLF',
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
    seerResult = { targetName: target.name, isWolf, title: 'Thị kiến Tiên tri' };
  } else if (step === 'MEDIUM') {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: 'Chỉ có thể gọi hồn người đã khuất.' };
    }
    const target = room.players.find((p) => p.id === payload.targetId)!;
    const isWolf = isWolfPackMember(target.role);
    room.nightActions.mediumTarget = target.id;
    addPrivateIntel(
      player,
      room.dayNumber,
      'medium',
      `Linh hồn ${target.name}: ${isWolf ? 'Thuộc phe Ma sói' : 'Không thuộc phe Ma sói'}.`,
      isWolf
    );
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [target.id],
      actionType: 'MEDIUM',
      valid: true,
      result: isWolf ? 'WOLF' : 'NOT_WOLF',
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
    seerResult = { targetName: target.name, isWolf, title: 'Tiếng vọng Gọi hồn' };
  } else if (step === 'DETECTIVE') {
    if (!payload.pairIds || payload.pairIds.length !== 2) {
      return { ok: false, error: 'Thám tử cần chọn đúng 2 người chơi còn sống.' };
    }
    const [a, b] = payload.pairIds;
    if (a === b || !eligible.includes(a) || !eligible.includes(b)) {
      return { ok: false, error: 'Hai mục tiêu phải hợp lệ và khác nhau.' };
    }
    const pa = room.players.find((p) => p.id === a)!;
    const pb = room.players.find((p) => p.id === b)!;
    const same = getAlignmentBucket(pa.role) === getAlignmentBucket(pb.role);
    room.nightActions.detectivePair = [a, b];
    addPrivateIntel(
      player,
      room.dayNumber,
      'detective',
      `So sánh ${pa.name} & ${pb.name}: ${same ? 'CÙNG PHE' : 'KHÁC PHE'}.`,
      !same
    );
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [a, b],
      actionType: 'DETECTIVE',
      valid: true,
      result: same ? 'SAME' : 'DIFF',
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
    seerResult = {
      targetName: `${pa.name} & ${pb.name}`,
      isWolf: !same,
      title: same ? 'Kết quả: CÙNG PHE' : 'Kết quả: KHÁC PHE',
    };
  } else if (step === 'WITCH') {
    const wantsSave = Boolean(payload.save);
    const wantsPoison = Boolean(payload.poisonTargetId);
    if (wantsSave && player.witchSaveUsed) {
      return { ok: false, error: 'Bạn đã sử dụng bình cứu rồi.' };
    }
    if (wantsPoison && player.witchPoisonUsed) {
      return { ok: false, error: 'Bạn đã sử dụng bình độc rồi.' };
    }
    if (wantsSave && wantsPoison && !room.config.witchCanUseBothSameNight) {
      return { ok: false, error: 'Luật phòng hiện tại không cho dùng cả 2 bình trong cùng một đêm.' };
    }
    if (wantsSave) {
      const victimId = room.lastNightVictimId;
      if (!victimId) return { ok: false, error: 'Không có nạn nhân nào của Sói để cứu.' };
      if (!room.config.witchCanSelfSave && victimId === player.id) {
        return { ok: false, error: 'Luật phòng không cho Phù thủy tự cứu chính mình.' };
      }
      room.nightActions.witchSave = true;
      player.witchSaveUsed = true;
    }
    if (wantsPoison && payload.poisonTargetId) {
      if (!eligible.includes(payload.poisonTargetId)) {
        return { ok: false, error: 'Mục tiêu đầu độc không hợp lệ.' };
      }
      room.nightActions.witchPoisonTarget = payload.poisonTargetId;
      player.witchPoisonUsed = true;
    }
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: payload.poisonTargetId ? [payload.poisonTargetId] : [],
      actionType: 'WITCH',
      valid: true,
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  }

  void rng;
  const stepCompleted = activeActors.every((a) => room.nightActions.stepSubmittedBy[a.id]);
  return { ok: true, seerResult, stepCompleted };
}

export function advanceNightStep(room: RoomState, rng: () => number = Math.random): NightSubStep | null {
  const currentIdx = room.nightStep ? room.nightQueue.indexOf(room.nightStep) : -1;

  if (room.nightStep === 'WEREWOLF') {
    room.lastNightVictimId = resolvePluralityTarget(room.nightActions.wolfVotes, rng);
  }

  if (room.nightStep === 'LITTLE_GIRL' && room.nightActions.littleGirlPeek) {
    const girl = room.players.find((p) => p.alive && p.role === 'little_girl');
    const wolves = room.players.filter((p) => p.alive && isWolfPackMember(p.role));
    if (girl && wolves.length > 0) {
      const spotted = rng() < room.config.littleGirlSpotChance;
      const caught = rng() < room.config.littleGirlCaughtChance;
      let text = 'Đêm quá tối, bạn không nhìn rõ bóng dáng nào qua khe cửa.';
      if (spotted) {
        const seenWolf = wolves[Math.floor(rng() * wolves.length)];
        text = `Qua khe cửa, bạn thoáng thấy bóng của ${seenWolf.name} với ánh mắt đỏ rực!`;
      }
      if (caught) {
        text += ' Nguy hiểm! Đàn Sói đã phát hiện ánh mắt của bạn...';
      }
      girl.littleGirlClues.push({ night: room.dayNumber, text, caught });
      addPrivateIntel(girl, room.dayNumber, 'little_girl', text, caught);
    }
  }

  const nextIdx = currentIdx + 1;
  if (nextIdx >= room.nightQueue.length) {
    room.nightStep = null;
    return null;
  }
  const nextStep = room.nightQueue[nextIdx];
  room.nightStep = nextStep;
  room.nightActions.stepSubmittedBy = {};
  return nextStep;
}

/**
 * Applies deaths, lover cascades, wolf cub rage, wild child turn, and doppelganger inheritance.
 */
export function applyDeathWithCascades(
  room: RoomState,
  initialTargets: Array<{ playerId: string; cause: DeathCause }>,
  inPhase: 'NIGHT' | 'DAY'
): { reports: DeathReport[]; pendingHunters: string[] } {
  const reports: DeathReport[] = [];
  const pendingHunters: string[] = [];
  const queue = [...initialTargets];
  const seen = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (seen.has(current.playerId)) continue;
    const target = room.players.find((p) => p.id === current.playerId);
    if (!target || !target.alive) continue;

    seen.add(target.id);
    target.alive = false;
    target.deathCause = current.cause;
    target.diedOnDay = room.dayNumber;
    target.diedInPhase = inPhase;

    if (
      current.cause === 'WEREWOLF_ATTACK' ||
      current.cause === 'WHITE_WOLF_ATTACK' ||
      current.cause === 'BIG_BAD_WOLF_ATTACK' ||
      current.cause === 'LITTLE_GIRL_CAUGHT'
    ) {
      room.stats.bittenIds.push(target.id);
    } else if (current.cause === 'SERIAL_KILLER_ATTACK') {
      room.stats.serialKilledIds.push(target.id);
    } else if (current.cause === 'WITCH_POISON') {
      room.stats.poisonedIds.push(target.id);
    } else if (current.cause === 'VILLAGE_LYNCH') {
      room.stats.lynchedIds.push(target.id);
    } else if (current.cause === 'HUNTER_SHOT') {
      room.stats.hunterShotIds.push(target.id);
    } else if (current.cause === 'LOVER_HEARTBREAK') {
      room.stats.heartbreakIds.push(target.id);
    }

    reports.push({
      playerId: target.id,
      playerName: target.name,
      cause: current.cause,
      roleRevealed: room.config.revealRoleOnDeath ? target.role : null,
    });

    if (target.role === 'wolf_cub' && room.config.wolfCubTriggersDoubleKill) {
      room.pendingDoubleKill = true;
      addLog(room, 'ability', 'Sói con đã ngã xuống! Đàn Sói sẽ cuồng nộ săn 2 mục tiêu đêm kế tiếp.', true);
    }

    if (target.role === 'hunter' && !target.hunterFired) {
      pendingHunters.push(target.id);
    }

    // Wild Child transformation if role model died
    for (const wc of room.players) {
      if (wc.alive && wc.role === 'wild_child' && wc.roleModelId === target.id) {
        wc.role = 'werewolf';
        wc.infected = true;
        room.stats.infectedIds.push(wc.id);
        addPrivateIntel(
          wc,
          room.dayNumber,
          'system',
          `Hình mẫu ${target.name} đã ngã xuống! Bản năng hoang dã trỗi dậy — bạn đã trở thành Ma sói.`,
          true
        );
      }
    }

    // Doppelganger role inheritance
    for (const dg of room.players) {
      if (dg.alive && dg.role === 'doppelganger' && dg.doppelgangerTargetId === target.id && target.role) {
        dg.role = target.role;
        addPrivateIntel(
          dg,
          room.dayNumber,
          'system',
          `Bản sao ${target.name} đã chết! Bạn kế thừa vai trò ${ROLE_DEFINITIONS[target.role].name}.`,
          true
        );
      }
    }

    // Lover cascade
    if (target.loverId) {
      const partner = room.players.find((p) => p.id === target.loverId && p.alive);
      if (partner) {
        queue.push({ playerId: partner.id, cause: 'LOVER_HEARTBREAK' });
      }
    }
  }

  return { reports, pendingHunters };
}

/**
 * Deterministic Night Effect Resolution Engine.
 */
export function resolveNight(
  room: RoomState,
  rng: () => number = Math.random
): { reports: DeathReport[]; pendingHunters: string[]; savedCount: number } {
  const actions = room.nightActions;
  const primaryWolfTarget = room.lastNightVictimId ?? resolvePluralityTarget(actions.wolfVotes, rng);
  const secondaryWolfTarget = room.wolfDoubleKillActive
    ? resolvePluralityTarget(
        Object.fromEntries(
          Object.entries(actions.wolfSecondaryVotes).filter(([, tid]) => tid !== primaryWolfTarget)
        ),
        rng
      )
    : null;

  const guardId = actions.guardTarget;
  const defenderId = actions.defenderTarget;
  const witchSavedId = actions.witchSave ? primaryWolfTarget : null;
  let savedCount = 0;

  // Apply Piper enchantments first
  for (const tid of actions.piperTargets) {
    const p = room.players.find((pl) => pl.id === tid && pl.alive);
    if (p) p.enchantedByPiper = true;
  }

  const pendingKills: Array<{ playerId: string; cause: DeathCause }> = [];

  const handleWolfAttack = (targetId: string | null, cause: DeathCause, allowConvert = false) => {
    if (!targetId) return;
    const victim = room.players.find((p) => p.id === targetId && p.alive);
    if (!victim) return;

    if (guardId === victim.id || defenderId === victim.id || witchSavedId === victim.id) {
      savedCount += 1;
      room.stats.savedIds.push(victim.id);
      addLog(room, 'save', `${victim.name} đã thoát khỏi đòn tấn công đêm qua.`, false);
      return;
    }

    // Alpha Wolf infection overrides killing
    if (allowConvert && actions.alphaInfectTarget === victim.id && !isWolfPackMember(victim.role)) {
      victim.role = 'werewolf';
      victim.infected = true;
      room.stats.infectedIds.push(victim.id);
      addPrivateIntel(
        victim,
        room.dayNumber,
        'system',
        'Bạn đã bị Sói đầu đàn cắn trúng và lây nhiễm! Từ nay bạn thuộc phe Ma sói.',
        true
      );
      addLog(room, 'ability', `Sói đầu đàn đã lây nhiễm ${victim.name}.`, false);
      return;
    }

    // Cursed Wolf turns instead of dying
    if (victim.role === 'cursed_wolf') {
      victim.role = 'werewolf';
      victim.infected = true;
      room.stats.infectedIds.push(victim.id);
      addPrivateIntel(
        victim,
        room.dayNumber,
        'system',
        'Lời nguyền thức tỉnh! Bạn đã sống sót sau vết cắn và hóa thành Ma sói.',
        true
      );
      addLog(room, 'ability', `Sói nguyền ${victim.name} đã hóa thành Ma sói.`, false);
      return;
    }

    // Elder shield
    if (victim.role === 'elder' && victim.elderLives > 1) {
      victim.elderLives -= 1;
      savedCount += 1;
      room.stats.savedIds.push(victim.id);
      addLog(room, 'save', `Già làng ${victim.name} sống sót nhờ lớp khiên sinh mệnh.`, false);
      return;
    }

    pendingKills.push({ playerId: victim.id, cause });
  };

  handleWolfAttack(primaryWolfTarget, 'WEREWOLF_ATTACK', true);
  handleWolfAttack(secondaryWolfTarget, 'WEREWOLF_ATTACK', false);
  handleWolfAttack(actions.bigBadWolfTarget, 'BIG_BAD_WOLF_ATTACK', false);
  handleWolfAttack(actions.whiteWolfTarget, 'WHITE_WOLF_ATTACK', false);

  // Serial Killer pierces regular Guard, blocked ONLY by Defender steel shield
  if (actions.serialKillerTarget) {
    const victim = room.players.find((p) => p.id === actions.serialKillerTarget && p.alive);
    if (victim) {
      if (defenderId === victim.id) {
        savedCount += 1;
        room.stats.savedIds.push(victim.id);
        addLog(room, 'save', `Hộ vệ đã chặn đứng lưỡi dao của Sát nhân nhắm vào ${victim.name}.`, false);
      } else {
        pendingKills.push({ playerId: victim.id, cause: 'SERIAL_KILLER_ATTACK' });
      }
    }
  }

  if (actions.jailerShootTarget) {
    const target = room.players.find((p) => p.id === actions.jailerShootTarget && p.alive);
    if (target) {
      if (defenderId === target.id) {
        savedCount += 1;
        room.stats.savedIds.push(target.id);
        addLog(room, 'save', `Hộ vệ đã chặn phát súng của Kẻ cầm tù nhắm vào ${target.name}.`, false);
      } else {
        pendingKills.push({ playerId: target.id, cause: 'JAILER_SHOT' });
      }
    }
  }

  // Priest Holy Water (instant kill if wolf faction, harmless otherwise)
  if (actions.priestTarget) {
    const target = room.players.find((p) => p.id === actions.priestTarget && p.alive);
    const priest = room.players.find((p) => p.role === 'priest');
    if (target) {
      if (isWolfPackMember(target.role)) {
        pendingKills.push({ playerId: target.id, cause: 'PRIEST_HOLY_WATER' });
        if (priest) addPrivateIntel(priest, room.dayNumber, 'priest', `Nước thánh đã thanh tẩy Ma sói ${target.name}!`, true);
      } else if (priest) {
        addPrivateIntel(priest, room.dayNumber, 'priest', `${target.name} vô tội. Bình Nước thánh đã cạn.`, false);
      }
    }
  }

  // Little Girl caught
  const caughtGirl = room.players.find(
    (p) => p.alive && p.role === 'little_girl' && p.littleGirlClues.some((c) => c.night === room.dayNumber && c.caught)
  );
  if (caughtGirl && !pendingKills.some((k) => k.playerId === caughtGirl.id)) {
    handleWolfAttack(caughtGirl.id, 'LITTLE_GIRL_CAUGHT', false);
  }

  // Witch poison ALWAYS pierces guard, defender, and Elder shield
  if (actions.witchPoisonTarget) {
    const poisoned = room.players.find((p) => p.id === actions.witchPoisonTarget && p.alive);
    if (poisoned) {
      pendingKills.push({ playerId: poisoned.id, cause: 'WITCH_POISON' });
    }
  }

  const dedupMap = new Map<string, DeathCause>();
  for (const item of pendingKills) {
    const existing = dedupMap.get(item.playerId);
    if (!existing || item.cause === 'WITCH_POISON' || item.cause === 'PRIEST_HOLY_WATER') {
      dedupMap.set(item.playerId, item.cause);
    }
  }

  const finalKills = Array.from(dedupMap.entries()).map(([playerId, cause]) => ({ playerId, cause }));
  const { reports, pendingHunters } = applyDeathWithCascades(room, finalKills, 'NIGHT');

  room.lastNightDeaths = reports;
  room.lastNightSavedCount = savedCount;
  room.phase = 'DAY_ANNOUNCEMENT';
  room.nightStep = null;

  room.nightHistory.push({
    night: room.dayNumber,
    stepsOrder: [...room.nightQueue],
    deaths: reports.map((r) => ({ name: r.playerName, cause: r.cause })),
    savedCount,
    actionsCount: room.nightActions.queue.length,
  });

  if (reports.length === 0) {
    addLog(room, 'phase', `Bình minh ngày ${room.dayNumber}: Một đêm yên bình, không ai thiệt mạng.`);
    room.narrationText = `Sương tan trên quảng trường. Đêm thứ ${room.dayNumber} trôi qua mà không có tiếng kêu cứu nào.`;
  } else {
    const names = reports.map((r) => r.playerName).join(', ');
    addLog(room, 'death', `Bình minh ngày ${room.dayNumber}: Người đã ngã xuống — ${names}.`);
    room.narrationText = `Ánh nắng nhợt nhạt chiếu xuống ngôi làng... Đêm qua đã cướp đi sinh mạng của ${names}.`;
  }

  return { reports, pendingHunters, savedCount };
}

export function submitDayVote(
  room: RoomState,
  voterId: string,
  targetId: string | 'skip'
): { ok: boolean; error?: string; allVoted?: boolean } {
  if (room.phase !== 'VOTING') {
    return { ok: false, error: 'Hiện chưa đến giai đoạn bỏ phiếu.' };
  }
  const voter = room.players.find((p) => p.id === voterId);
  if (!voter || !voter.alive) {
    return { ok: false, error: 'Người đã chết không thể bỏ phiếu.' };
  }
  if (!room.config.allowVoteChange && room.dayVotes.votes[voterId]) {
    return { ok: false, error: 'Luật phòng không cho phép thay đổi phiếu bầu.' };
  }
  if (targetId !== 'skip') {
    if (!room.config.allowSelfVote && targetId === voterId) {
      return { ok: false, error: 'Luật phòng không cho phép tự bỏ phiếu cho bản thân.' };
    }
    const target = room.players.find((p) => p.id === targetId);
    if (!target || !target.alive) {
      return { ok: false, error: 'Mục tiêu bỏ phiếu không hợp lệ hoặc đã chết.' };
    }
    if (room.dayVotes.revoteCandidates && !room.dayVotes.revoteCandidates.includes(targetId)) {
      return { ok: false, error: 'Trong lượt bỏ phiếu lại chỉ được chọn người trong nhóm hòa.' };
    }
  }
  room.dayVotes.votes[voterId] = targetId;
  const aliveCount = room.players.filter((p) => p.alive).length;
  const allVoted = Object.keys(room.dayVotes.votes).length >= aliveCount;
  return { ok: true, allVoted };
}

export function resolveDayVote(
  room: RoomState,
  rng: () => number = Math.random,
  options?: { deferExecution?: boolean }
): {
  outcome: 'LYNCHED' | 'LYNCH_DEFENSE' | 'NO_LYNCH' | 'REVOTE';
  reports: DeathReport[];
  pendingHunters: string[];
  tannerWon: PlayerState | null;
} {
  const tally: Record<string, number> = {};
  let skipCount = 0;
  const recordedVotes: Array<{ voterName: string; targetName: string }> = [];

  for (const [voterId, targetId] of Object.entries(room.dayVotes.votes)) {
    const voter = room.players.find((p) => p.id === voterId && p.alive);
    if (!voter) continue;
    if (targetId === 'skip') {
      skipCount += 1;
      recordedVotes.push({ voterName: voter.name, targetName: 'Phiếu trắng' });
      continue;
    }
    const target = room.players.find((p) => p.id === targetId);
    recordedVotes.push({ voterName: voter.name, targetName: target?.name ?? targetId });
    tally[targetId] = (tally[targetId] || 0) + 1;
  }

  const entries = Object.entries(tally);
  const maxVotes = entries.length > 0 ? Math.max(...entries.map(([, c]) => c)) : 0;
  const topIds = maxVotes > 0 ? entries.filter(([, c]) => c === maxVotes).map(([id]) => id) : [];

  let lynchedPlayer: PlayerState | null = null;
  let tiedIds: string[] = [];
  let message = '';

  if (maxVotes === 0 || skipCount >= maxVotes) {
    message = 'Ngôi làng không đạt được đa số để treo cổ ai trong ngày hôm nay.';
  } else if (topIds.length > 1) {
    tiedIds = topIds;
    if (room.config.tieRule === 'revote' && !room.dayVotes.isRevote) {
      room.voteHistory.push({
        day: room.dayNumber,
        isRevote: false,
        lynchedName: null,
        skipCount,
        votes: recordedVotes,
      });
      room.dayVotes = {
        votes: {},
        revoteCandidates: topIds,
        isRevote: true,
      };
      const names = topIds.map((id) => room.players.find((p) => p.id === id)?.name ?? id).join(', ');
      room.lastVoteResult = {
        lynchedId: null,
        lynchedName: null,
        tiedIds,
        tally,
        skipCount,
        message: `Hòa phiếu giữa ${names}! Mở lượt bỏ phiếu lại nhanh.`,
      };
      addLog(room, 'vote', room.lastVoteResult.message);
      return { outcome: 'REVOTE', reports: [], pendingHunters: [], tannerWon: null };
    }
    if (room.config.tieRule === 'random') {
      const chosenId = topIds[Math.floor(rng() * topIds.length)];
      lynchedPlayer = room.players.find((p) => p.id === chosenId && p.alive) ?? null;
      message = `Hòa phiếu! Vận mệnh đã chọn ngẫu nhiên ${lynchedPlayer?.name ?? ''}.`;
    } else {
      message = 'Hòa phiếu! Theo luật phòng, không ai bị treo cổ hôm nay.';
    }
  } else {
    lynchedPlayer = room.players.find((p) => p.id === topIds[0] && p.alive) ?? null;
    if (lynchedPlayer) {
      message = `Ngôi làng đã chọn đưa ${lynchedPlayer.name} ra bỏ phiếu cuối (${maxVotes} phiếu).`;
    }
  }

  if (options?.deferExecution && lynchedPlayer) {
    room.phase = 'DEFENSE';
    room.pendingVerdict = {
      nomineeId: lynchedPlayer.id,
      nomineeName: lynchedPlayer.name,
      nomineeAvatarId: lynchedPlayer.avatarId,
      votes: {},
      tally,
      skipCount,
      recordedVotes,
    };
    room.lastVoteResult = {
      lynchedId: lynchedPlayer.id,
      lynchedName: lynchedPlayer.name,
      tiedIds,
      tally,
      skipCount,
      message,
    };
    room.narrationText = `Khoan đã! ${lynchedPlayer.name} có 10 giây phản biện cuối nha!`;
    addLog(room, 'vote', `${message} Bắt đầu 10 giây phản biện.`);
    return { outcome: 'LYNCH_DEFENSE', reports: [], pendingHunters: [], tannerWon: null };
  }

  if (lynchedPlayer) {
    message = `Ngôi làng đã phán quyết treo cổ ${lynchedPlayer.name} (${maxVotes} phiếu).`;
  }

  room.voteHistory.push({
    day: room.dayNumber,
    isRevote: room.dayVotes.isRevote,
    lynchedName: lynchedPlayer?.name ?? null,
    skipCount,
    votes: recordedVotes,
  });

  room.phase = 'VOTE_RESULT';
  room.lastVoteResult = {
    lynchedId: lynchedPlayer?.id ?? null,
    lynchedName: lynchedPlayer?.name ?? null,
    tiedIds,
    tally,
    skipCount,
    message,
  };
  addLog(room, 'vote', message);

  if (!lynchedPlayer) {
    room.narrationText = message;
    return { outcome: 'NO_LYNCH', reports: [], pendingHunters: [], tannerWon: null };
  }

  if (lynchedPlayer.role === 'elder' && room.config.elderLynchDisablesPowers) {
    room.villagePowersDisabled = true;
    addLog(room, 'ability', `Già làng ${lynchedPlayer.name} bị treo cổ oan uổng! Năng lực đặc biệt của phe Dân đã bị phong ấn.`);
  }

  const { reports, pendingHunters } = applyDeathWithCascades(
    room,
    [{ playerId: lynchedPlayer.id, cause: 'VILLAGE_LYNCH' }],
    'DAY'
  );

  const tannerWon = lynchedPlayer.role === 'tanner' ? lynchedPlayer : null;
  room.narrationText = message;
  return { outcome: 'LYNCHED', reports, pendingHunters, tannerWon };
}

export function submitVerdictVote(
  room: RoomState,
  voterId: string,
  choice: VerdictChoice
): { ok: boolean; error?: string; allVoted?: boolean } {
  if (room.phase !== 'VERDICT_VOTE' || !room.pendingVerdict) {
    return { ok: false, error: 'Hiện không ở lượt phán quyết Sống / Chết.' };
  }
  const voter = room.players.find((p) => p.id === voterId && p.alive);
  if (!voter) {
    return { ok: false, error: 'Bạn không thể tham gia phán quyết.' };
  }
  if (voter.id === room.pendingVerdict.nomineeId) {
    return { ok: false, error: 'Người đang bị đưa ra phán quyết không thể tự bỏ phiếu.' };
  }
  room.pendingVerdict.votes[voterId] = choice;
  const eligibleCount = room.players.filter(
    (p) => p.alive && p.id !== room.pendingVerdict!.nomineeId
  ).length;
  const allVoted = Object.keys(room.pendingVerdict.votes).length >= eligibleCount;
  return { ok: true, allVoted };
}

export function resolveVerdictVote(room: RoomState): {
  outcome: 'LYNCHED' | 'NO_LYNCH';
  reports: DeathReport[];
  pendingHunters: string[];
  tannerWon: PlayerState | null;
  spareCount: number;
  executeCount: number;
  nomineeName: string;
} {
  const pv = room.pendingVerdict;
  if (!pv) {
    room.phase = 'VOTE_RESULT';
    return {
      outcome: 'NO_LYNCH',
      reports: [],
      pendingHunters: [],
      tannerWon: null,
      spareCount: 0,
      executeCount: 0,
      nomineeName: '',
    };
  }

  let executeCount = 0;
  let spareCount = 0;
  for (const [voterId, choice] of Object.entries(pv.votes)) {
    const voter = room.players.find((p) => p.id === voterId && p.alive && p.id !== pv.nomineeId);
    if (!voter) continue;
    if (choice === 'execute') executeCount += 1;
    else spareCount += 1;
  }

  const nominee = room.players.find((p) => p.id === pv.nomineeId && p.alive) ?? null;
  const shouldExecute = Boolean(nominee) && executeCount > spareCount;

  room.voteHistory.push({
    day: room.dayNumber,
    isRevote: room.dayVotes.isRevote,
    lynchedName: shouldExecute && nominee ? nominee.name : null,
    skipCount: pv.skipCount,
    votes: pv.recordedVotes,
  });

  room.phase = 'VOTE_RESULT';
  room.pendingVerdict = null;

  if (!shouldExecute || !nominee) {
    const message = `Cả làng đã chọn tha mạng cho ${pv.nomineeName}! (Sống: ${spareCount} · Chết: ${executeCount})`;
    room.lastVoteResult = {
      lynchedId: null,
      lynchedName: null,
      tiedIds: [],
      tally: pv.tally,
      skipCount: pv.skipCount,
      message,
    };
    room.narrationText = message;
    addLog(room, 'vote', message);
    return {
      outcome: 'NO_LYNCH',
      reports: [],
      pendingHunters: [],
      tannerWon: null,
      spareCount,
      executeCount,
      nomineeName: pv.nomineeName,
    };
  }

  const message = `Phán quyết cuối cùng: treo cổ ${nominee.name}! (Chết: ${executeCount} · Sống: ${spareCount})`;
  room.lastVoteResult = {
    lynchedId: nominee.id,
    lynchedName: nominee.name,
    tiedIds: [],
    tally: pv.tally,
    skipCount: pv.skipCount,
    message,
  };
  room.narrationText = message;
  addLog(room, 'vote', message);

  if (nominee.role === 'elder' && room.config.elderLynchDisablesPowers) {
    room.villagePowersDisabled = true;
    addLog(
      room,
      'ability',
      `Già làng ${nominee.name} bị treo cổ oan uổng! Năng lực đặc biệt của phe Dân đã bị phong ấn.`
    );
  }

  const { reports, pendingHunters } = applyDeathWithCascades(
    room,
    [{ playerId: nominee.id, cause: 'VILLAGE_LYNCH' }],
    'DAY'
  );
  const tannerWon = nominee.role === 'tanner' ? nominee : null;
  return {
    outcome: 'LYNCHED',
    reports,
    pendingHunters,
    tannerWon,
    spareCount,
    executeCount,
    nomineeName: nominee.name,
  };
}

export function submitHunterShot(
  room: RoomState,
  hunterId: string,
  targetId: string | 'skip'
): { ok: boolean; error?: string; reports?: DeathReport[]; extraHunters?: string[] } {
  if (room.phase !== 'DEATH_RESOLUTION' || !room.pendingDeathResolution) {
    return { ok: false, error: 'Hiện không ở pha bắn của Thợ săn.' };
  }
  const activeHunterId = room.pendingDeathResolution.queue[0];
  if (activeHunterId !== hunterId) {
    return { ok: false, error: 'Không phải lượt bắn của bạn.' };
  }
  const hunter = room.players.find((p) => p.id === hunterId);
  if (!hunter || hunter.role !== 'hunter' || hunter.hunterFired) {
    return { ok: false, error: 'Thợ săn đã sử dụng phát đạn.' };
  }
  hunter.hunterFired = true;
  room.pendingDeathResolution.queue.shift();

  if (targetId === 'skip') {
    addLog(room, 'ability', `Thợ săn ${hunter.name} chọn buông súng trong im lặng.`);
    return { ok: true, reports: [], extraHunters: [] };
  }

  const target = room.players.find((p) => p.id === targetId && p.alive);
  if (!target) {
    return { ok: false, error: 'Mục tiêu bắn không hợp lệ hoặc đã chết.' };
  }
  addLog(room, 'death', `Tiếng súng vang lên! Thợ săn ${hunter.name} kéo theo ${target.name}.`);
  const { reports, pendingHunters } = applyDeathWithCascades(
    room,
    [{ playerId: target.id, cause: 'HUNTER_SHOT' }],
    room.lastNightDeaths.some((d) => d.playerId === hunterId) ? 'NIGHT' : 'DAY'
  );
  room.pendingDeathResolution.queue.push(...pendingHunters);
  room.pendingDeathResolution.summaryDeaths.push(...reports);
  return { ok: true, reports, extraHunters: pendingHunters };
}

export function checkWinCondition(room: RoomState, tannerLynchedWinner?: PlayerState | null): MatchWinner | null {
  return evaluateWinCondition(room, tannerLynchedWinner);
}

export function getAllowedChannels(room: RoomState, viewer: PlayerState | undefined): ChatChannel[] {
  if (!viewer) return ['narrator'];
  if (room.phase === 'LOBBY' || room.phase === 'GAME_OVER') {
    return ['public', 'narrator'];
  }
  const channels: ChatChannel[] = ['public', 'narrator'];
  if (!viewer.alive) {
    channels.push('dead');
  }
  const isJailed = room.phase === 'NIGHT' && room.nightActions.jailerTarget === viewer.id;
  if (viewer.alive && isWolfPackMember(viewer.role) && !isJailed) {
    channels.push('wolf');
  }
  if (
    viewer.loverId &&
    room.players.some((player) => player.id === viewer.loverId && player.loverId === viewer.id)
  ) {
    channels.push('lovers');
  }
  const jailedPlayerId = room.nightActions.jailerTarget;
  if (
    room.phase === 'NIGHT' &&
    viewer.alive &&
    jailedPlayerId &&
    room.players.some((player) => player.id === jailedPlayerId && player.alive) &&
    (viewer.role === 'jailer' || viewer.id === jailedPlayerId)
  ) {
    channels.push('jailer');
  }
  return channels;
}

export function canUseVoiceChannel(room: RoomState, player: PlayerState | undefined, channel: 'public' | 'wolf' | 'jailer'): boolean {
  if (!player?.alive) return false;
  if (channel === 'public') return getAllowedChannels(room, player).includes('public');
  if (channel === 'wolf') return canSendChatMessage(room, player, 'wolf').ok;
  return canSendChatMessage(room, player, 'jailer').ok;
}

export function canSendChatMessage(room: RoomState, player: PlayerState | undefined, channel: ChatChannel): { ok: boolean; error?: string } {
  if (!player) return { ok: false, error: 'Không tìm thấy người chơi.' };
  if (channel === 'narrator') {
    return { ok: false, error: 'Chỉ quản trò được gửi vào kênh này.' };
  }
  if (room.phase === 'LOBBY' || room.phase === 'GAME_OVER') {
    return channel === 'public' ? { ok: true } : { ok: false, error: 'Kênh này chỉ dùng trong trận đấu.' };
  }
  if (channel === 'lovers') {
    const hasLover =
      Boolean(player.loverId) &&
      room.players.some((lover) => lover.id === player.loverId && lover.loverId === player.id);
    return hasLover
      ? { ok: true }
      : { ok: false, error: 'Chỉ hai người yêu nhau mới dùng được kênh này.' };
  }
  if (channel === 'jailer') {
    const jailedPlayerId = room.nightActions.jailerTarget;
    const validJailerChat =
      room.phase === 'NIGHT' &&
      player.alive &&
      Boolean(jailedPlayerId) &&
      room.players.some((jailed) => jailed.id === jailedPlayerId && jailed.alive) &&
      (player.role === 'jailer' || player.id === jailedPlayerId);
    return validJailerChat
      ? { ok: true }
      : { ok: false, error: 'Kênh phòng giam chỉ mở cho Kẻ cầm tù và người bị cầm tù trong đêm.' };
  }
  if (channel === 'dead') {
    return !player.alive ? { ok: true } : { ok: false, error: 'Chỉ người đã chết mới dùng được kênh linh hồn.' };
  }
  if (channel === 'wolf') {
    if (!player.alive || !isWolfPackMember(player.role)) {
      return { ok: false, error: 'Bạn không thuộc đàn Sói.' };
    }
    if (room.phase !== 'NIGHT') return { ok: false, error: 'Kênh Sói chỉ mở vào ban đêm.' };
    if (room.nightActions.jailerTarget === player.id) {
      return { ok: false, error: 'Người bị cầm tù không thể dùng kênh Đàn Sói.' };
    }
    return { ok: true };
  }
  if (!player.alive) {
    return { ok: false, error: 'Người đã chết không thể trò chuyện trong kênh người sống.' };
  }
  if (room.phase === 'DEFENSE') {
    if (player.id === room.pendingVerdict?.nomineeId) return { ok: true };
    return { ok: false, error: 'Đang trong 10 giây phản biện của người bị nghi ngờ.' };
  }
  if (room.phase !== 'DISCUSSION' && room.phase !== 'VOTING') {
    return { ok: false, error: 'Chỉ được thảo luận công khai vào ban ngày.' };
  }
  return { ok: true };
}

export function buildPlayerView(room: RoomState, viewerId: string): PlayerView {
  const viewer = room.players.find((p) => p.id === viewerId);
  const viewerIsWolf = viewer ? isWolfPackMember(viewer.role) : false;

  const voteCounts: Record<string, number> = {};
  const alivePlayers = room.players.filter((p) => p.alive);
  const votedCount = alivePlayers.filter((p) => Boolean(room.dayVotes.votes[p.id])).length;
  const hideVotesLive = room.config.secretVoting && room.phase === 'VOTING';

  if (room.phase === 'VOTING' || room.phase === 'VOTE_RESULT') {
    if (!hideVotesLive) {
      for (const [voterId, targetId] of Object.entries(room.dayVotes.votes)) {
        const voter = room.players.find((p) => p.id === voterId && p.alive);
        if (voter && targetId !== 'skip') {
          voteCounts[targetId] = (voteCounts[targetId] || 0) + 1;
        }
      }
    }
  }

  const players: PlayerViewPlayer[] = room.players.map((p) => {
    let visibleRole: RoleId | null = null;
    let roleTag: PlayerViewPlayer['roleTag'];
    if (room.phase === 'GAME_OVER') {
      visibleRole = p.role;
      roleTag = p.id === viewerId ? 'SELF' : 'REVEALED';
    } else if (p.id === viewerId) {
      visibleRole = p.role;
      roleTag = 'SELF';
    } else if (!p.alive && room.config.revealRoleOnDeath) {
      visibleRole = p.role;
      roleTag = 'REVEALED';
    } else if (viewerIsWolf && isWolfPackMember(p.role)) {
      visibleRole = p.role;
      roleTag = 'WOLF_ALLY';
    }

    return {
      id: p.id,
      name: p.name,
      avatarId: p.avatarId,
      isHost: p.isHost,
      isReady: p.isReady,
      isBot: Boolean(p.isBot),
      connected: p.connected,
      alive: p.alive,
      role: visibleRole,
      roleTag,
      deathCause: p.deathCause,
      diedOnDay: p.diedOnDay,
      diedInPhase: p.diedInPhase,
      isLoverWithMe: Boolean(viewer?.loverId && viewer.loverId === p.id),
      enchantedByMe: Boolean(viewer?.role === 'piper' && p.enchantedByPiper),
      hasVoted: Boolean(room.dayVotes.votes[p.id]),
      voteCount: hideVotesLive ? 0 : voteCounts[p.id] || 0,
      votedForId:
        (room.phase === 'VOTING' && !hideVotesLive) || room.phase === 'VOTE_RESULT'
          ? room.dayVotes.votes[p.id] ?? null
          : p.id === viewerId
            ? room.dayVotes.votes[p.id] ?? null
            : null,
    };
  });

  let nightPrompt: NightPromptState | null = null;
  if (room.phase === 'NIGHT' && room.nightStep && viewer && viewer.alive) {
    const step = room.nightStep;
    const isActive = getActivePlayersForNightStep(room, step).some((a) => a.id === viewer.id);
    if (isActive) {
      const eligibleTargetIds = getEligibleTargetsForStep(room, viewer, step);
      const submitted = Boolean(room.nightActions.stepSubmittedBy[viewer.id]);
      const base: NightPromptState = {
        step,
        active: true,
        submitted,
        eligibleTargetIds,
        selectCount:
          step === 'CUPID' || step === 'DETECTIVE' || step === 'PIPER'
            ? 2
            : step === 'LITTLE_GIRL' || step === 'ALPHA_WOLF'
              ? 0
              : 1,
        title: '',
        instruction: '',
      };

      switch (step) {
        case 'CUPID':
          base.title = 'Cupid thức giấc';
          base.instruction = 'Chọn 2 người chơi để gắn kết số mệnh cặp đôi (chỉ Đêm 1).';
          break;
        case 'WILD_CHILD':
          base.title = 'Đứa trẻ hoang dã';
          base.instruction = 'Chọn 1 người làm hình mẫu. Nếu họ chết, bạn sẽ hóa thành Ma sói.';
          break;
        case 'DOPPELGANGER':
          base.title = 'Kẻ song trùng';
          base.instruction = 'Chọn 1 người để sao chép vai trò khi họ ngã xuống.';
          break;
        case 'WEREWOLF':
          base.title = 'Đàn Sói săn mồi';
          base.instruction = room.wolfDoubleKillActive
            ? 'Sói con đã ngã xuống! Chọn tối đa 2 mục tiêu để săn trong đêm nay.'
            : 'Cùng đàn Sói chọn 1 người để tấn công đêm nay.';
          base.wolfDoubleKill = room.wolfDoubleKillActive;
          base.wolfPackSelections = { ...room.nightActions.wolfVotes };
          base.wolfPackSecondarySelections = { ...room.nightActions.wolfSecondaryVotes };
          break;
        case 'ALPHA_WOLF': {
          const victim = room.lastNightVictimId
            ? room.players.find((p) => p.id === room.lastNightVictimId)
            : null;
          base.title = 'Sói đầu đàn lây nhiễm';
          base.instruction = victim
            ? `Bạn muốn lây nhiễm ${victim.name} thành Ma sói thay vì giết? (1 lần cả trận)`
            : 'Chưa có nạn nhân Sói để lây nhiễm.';
          base.wolfVictimPreview = victim ? { id: victim.id, name: victim.name } : null;
          base.alphaInfectAvailable = !viewer.alphaInfectUsed;
          break;
        }
        case 'BIG_BAD_WOLF':
          base.title = 'Sói lớn xấu xa';
          base.instruction = 'Chưa có Sói nào chết! Chọn thêm 1 nạn nhân riêng cho riêng bạn.';
          break;
        case 'LITTLE_GIRL':
          base.title = 'Cô bé hé mắt';
          base.instruction = `Quyết định ngủ yên hay hé mắt nhìn đàn Sói (${Math.round(room.config.littleGirlSpotChance * 100)}% thấy bóng Sói · ${Math.round(room.config.littleGirlCaughtChance * 100)}% rủi ro).`;
          break;
        case 'WHITE_WOLF':
          base.title = 'Sói trắng thức giấc';
          base.instruction = 'Đêm chẵn: bạn có thể cắn hạ 1 Ma sói khác hoặc bỏ qua.';
          break;
        case 'SERIAL_KILLER':
          base.title = 'Sát nhân hàng loạt';
          base.instruction = 'Chọn 1 người để hạ sát. Dao xuyên qua Bảo vệ thường (chỉ Hộ vệ chặn được).';
          break;
        case 'PIPER':
          base.title = 'Người thổi sáo';
          base.instruction = 'Chọn tối đa 2 người chưa bị thôi miên để mê hoặc trong đêm nay.';
          break;
        case 'GUARD':
          base.title = 'Bảo vệ dựng khiên';
          base.instruction = room.config.noConsecutiveGuard
            ? 'Chọn 1 người để bảo vệ khỏi Sói (không trùng đêm trước).'
            : 'Chọn 1 người để bảo vệ khỏi răng nanh Sói.';
          break;
        case 'DEFENDER':
          base.title = 'Hộ vệ kết giới thép';
          base.instruction = 'Bảo vệ 1 người khác khỏi cả Sói lẫn Sát nhân (không lặp đêm trước).';
          break;
        case 'PRIEST':
          base.title = 'Mục sư rảy Nước thánh';
          base.instruction = 'Chọn 1 người sống để thanh tẩy Ma sói (1 lần duy nhất toàn trận).';
          base.priestWaterAvailable = !viewer.priestWaterUsed;
          break;
        case 'SEER':
          base.title = 'Tiên tri soi sáng';
          base.instruction = 'Chọn 1 người còn sống để nhìn thấu bản chất thật sự.';
          break;
        case 'MEDIUM':
          base.title = 'Gọi hồn linh ảnh';
          base.instruction = 'Chọn 1 người ĐÃ CHẾT để kiểm tra xem họ từng là Ma sói hay không.';
          break;
        case 'DETECTIVE':
          base.title = 'Thám tử đối chiếu';
          base.instruction = 'Chọn đúng 2 người còn sống để biết họ CÙNG PHE hay KHÁC PHE.';
          break;
        case 'MOON_MAIDEN':
          base.title = 'Nguyệt nữ ngủ cùng';
          base.instruction = 'Chọn 1 người còn sống khác để vô hiệu hóa kỹ năng ban đêm của họ.';
          break;
        case 'JAILER':
          base.title = 'Kẻ cầm tù tra hỏi';
          base.instruction = 'Chọn 1 tù nhân để tra hỏi. Bạn có thể bắn họ một lần duy nhất trong trận.';
          base.jailerShotAvailable = !viewer.jailerShotUsed;
          break;
        case 'WITCH': {
          const victim =
            room.config.witchSeesVictim && !viewer.witchSaveUsed && room.lastNightVictimId
              ? room.players.find((p) => p.id === room.lastNightVictimId)
              : null;
          base.title = 'Phù thủy luyện thuốc';
          base.instruction = 'Quyết định dùng bình cứu (nếu còn) hoặc bình độc (xuyên mọi lớp khiên).';
          base.wolfVictimPreview = victim ? { id: victim.id, name: victim.name } : null;
          base.witchSaveAvailable = !viewer.witchSaveUsed;
          base.witchPoisonAvailable = !viewer.witchPoisonUsed;
          base.witchCanSelfSave = room.config.witchCanSelfSave;
          break;
        }
      }

      nightPrompt = base;
    }
  }

  const allowedChannels = getAllowedChannels(room, viewer);
  const filteredChat = room.chat.filter((m) => {
    if (m.channel === 'narrator' || m.channel === 'public') return true;
    return allowedChannels.includes(m.channel);
  });
  const filteredLog = room.log.filter((l) => l.publicVisible || room.phase === 'GAME_OVER');
  const myLover = viewer?.loverId ? room.players.find((p) => p.id === viewer.loverId) : null;
  const jailerTargetId =
    room.phase === 'NIGHT' &&
    room.nightActions.jailerTarget &&
    (viewer?.role === 'jailer' || room.nightActions.jailerTarget === viewerId)
      ? room.nightActions.jailerTarget
      : null;

  return {
    roomCode: room.roomCode,
    hostId: room.hostId,
    myPlayerId: viewerId,
    myRole: viewer?.role ?? null,
    myJailerTargetId: jailerTargetId,
    myLoverId: viewer?.loverId ?? null,
    myLoverName: myLover?.name ?? null,
    mySeerChecks: viewer?.seerChecks ?? [],
    myLittleGirlClues: viewer?.littleGirlClues ?? [],
    myPrivateIntel: viewer?.privateIntel ?? [],
    myWitchSaveUsed: viewer?.witchSaveUsed ?? false,
    myWitchPoisonUsed: viewer?.witchPoisonUsed ?? false,
    myAlphaInfectUsed: viewer?.alphaInfectUsed ?? false,
    myPriestWaterUsed: viewer?.priestWaterUsed ?? false,
    myElderLives: viewer?.elderLives ?? 1,
    myLastGuardedId: viewer?.lastGuardedId ?? null,
    myEnchantedCount: alivePlayers.filter((p) => p.enchantedByPiper).length,
    villagePowersDisabled: room.villagePowersDisabled,
    phase: room.phase,
    dayNumber: room.dayNumber,
    nightStep: room.nightStep,
    paused: room.paused,
    phaseEndsAt: room.phaseEndsAt,
    pausedRemainingMs: room.pausedRemainingMs,
    config: room.config,
    players,
    nightPrompt,
    canVote: room.phase === 'VOTING' && Boolean(viewer?.alive),
    myVoteTarget: room.dayVotes.votes[viewerId] ?? null,
    voteProgress: { voted: votedCount, total: alivePlayers.length },
    revoteCandidates: room.dayVotes.revoteCandidates,
    isRevote: room.dayVotes.isRevote,
    isHunterResolving:
      room.phase === 'DEATH_RESOLUTION' && room.pendingDeathResolution?.queue[0] === viewerId,
    verdict:
      room.pendingVerdict && (room.phase === 'DEFENSE' || room.phase === 'VERDICT_VOTE')
        ? (() => {
            const pv = room.pendingVerdict!;
            const eligible = alivePlayers.filter((p) => p.id !== pv.nomineeId);
            let executeCount = 0;
            let spareCount = 0;
            for (const p of eligible) {
              const c = pv.votes[p.id];
              if (c === 'execute') executeCount += 1;
              else if (c === 'spare') spareCount += 1;
            }
            return {
              nomineeId: pv.nomineeId,
              nomineeName: pv.nomineeName,
              nomineeAvatarId: pv.nomineeAvatarId,
              myChoice: pv.votes[viewerId] ?? null,
              executeCount,
              spareCount,
              totalVoters: eligible.length,
              votedCount: executeCount + spareCount,
              canVote:
                room.phase === 'VERDICT_VOTE' &&
                Boolean(viewer?.alive) &&
                viewerId !== pv.nomineeId,
            };
          })()
        : null,
    lastNightDeaths: room.lastNightDeaths,
    lastNightSavedCount: room.lastNightSavedCount,
    lastVoteResult: room.lastVoteResult,
    narrationText: room.narrationText,
    wolfDoubleKillActive: room.wolfDoubleKillActive,
    pendingDoubleKill: room.pendingDoubleKill,
    winner: room.winner,
    stats: room.stats,
    nightHistory: room.phase === 'GAME_OVER' ? room.nightHistory : [],
    voteHistory: room.phase === 'GAME_OVER' || !room.config.secretVoting ? room.voteHistory : [],
    log: filteredLog.slice(-80),
    chat: filteredChat.slice(-140),
    allowedChannels,
  };
}

export function formatMatchHighlights(room: RoomState): string[] {
  const highlights: string[] = [];
  if (room.stats.savedIds.length > 0) {
    highlights.push(`${room.stats.savedIds.length} lần thoát chết ngoạn mục trong đêm.`);
  }
  if (room.stats.infectedIds.length > 0) {
    highlights.push(`${room.stats.infectedIds.length} người đã biến đổi thành Ma sói.`);
  }
  if (room.stats.poisonedIds.length > 0) {
    highlights.push(`Phù thủy đã hạ độc ${room.stats.poisonedIds.length} người.`);
  }
  if (room.stats.serialKilledIds.length > 0) {
    highlights.push(`Sát nhân hàng loạt đã ra tay ${room.stats.serialKilledIds.length} lần.`);
  }
  if (room.stats.hunterShotIds.length > 0) {
    highlights.push(`Thợ săn đã nổ ${room.stats.hunterShotIds.length} phát súng phục thù.`);
  }
  if (room.stats.heartbreakIds.length > 0) {
    highlights.push(`Lời nguyền cặp đôi đã kéo theo ${room.stats.heartbreakIds.length} sinh mạng.`);
  }
  if (room.stats.lynchedIds.length > 0) {
    highlights.push(`Ngôi làng đã treo cổ tổng cộng ${room.stats.lynchedIds.length} nghi phạm.`);
  }
  if (highlights.length === 0) {
    highlights.push('Một ván đấu đầy cân não trong sương mù.');
  }
  return highlights;
}

export { getDeathCauseLabel };
