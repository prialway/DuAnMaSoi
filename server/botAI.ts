import { AVATAR_PRESETS } from '../shared/roles.ts';
import type { NightSubStep, PlayerState, RoomState } from '../shared/types.ts';
import {
  getEligibleTargetsForStep,
  isWolfPackMember,
  type NightActionPayload,
} from './engine.ts';

const BOT_NAMES = [
  'Lâm',
  'Thảo',
  'Khang',
  'Vy',
  'Hải',
  'Ngọc',
  'Phúc',
  'Trâm',
  'Đạt',
  'Quỳnh',
  'Tùng',
  'Hân',
  'Long',
  'Châu',
  'Sơn',
  'Minh',
];

const DISCUSSION_LINES_DAY_1 = [
  'Đêm qua hơi lạ, mọi người nhớ lại xem ai im lặng nhất nhé.',
  'Mình là dân thường thôi, ai có manh mối gì cứ lên tiếng sớm.',
  'Khoan hãy vội treo cổ, để nghe thêm vài ý kiến đã.',
  'Nếu Tiên tri soi được ai thì báo khéo để Bảo vệ còn biết đường.',
  'Không khí làng hôm nay căng thật, có vẻ bầy Sói giấu mình kỹ đấy.',
];

const DISCUSSION_LINES_LATER = [
  'Mọi người xem lại lượt bỏ phiếu hôm trước đi, có dấu hiệu bênh nhau đấy.',
  'Tôi nghi ngờ ai hay đổi giọng giữa lúc thảo luận.',
  'Hôm nay nên chốt sớm một cái tên rõ ràng chứ đừng hòa phiếu nữa.',
  'Giữ bình tĩnh nào, chỉ cần bắt trúng một con Sói là thế trận xoay ngay.',
  'Ai chưa giải trình hành động đêm qua thì nói ngắn gọn xem nào.',
];

function pickRandom<T>(arr: T[]): T | null {
  if (arr.length === 0) return null;
  return arr[Math.floor(Math.random() * arr.length)] ?? null;
}

export function pickBotIdentity(existingPlayers: PlayerState[]): { name: string; avatarId: string } {
  const usedNames = new Set(existingPlayers.map((p) => p.name.toLowerCase()));
  const usedAvatars = new Set(existingPlayers.map((p) => p.avatarId));

  let name = BOT_NAMES.find((n) => !usedNames.has(`bot ${n}`.toLowerCase()));
  if (!name) {
    name = `Khách ${existingPlayers.filter((p) => p.isBot).length + 1}`;
  }
  const avatar =
    AVATAR_PRESETS.find((a) => !usedAvatars.has(a.id))?.id ??
    AVATAR_PRESETS[Math.floor(Math.random() * AVATAR_PRESETS.length)].id;

  return { name: `Bot ${name}`, avatarId: avatar };
}

export function chooseBotNightAction(
  room: RoomState,
  bot: PlayerState,
  step: NightSubStep
): NightActionPayload {
  const eligible = getEligibleTargetsForStep(room, bot, step);
  if (eligible.length === 0 && step !== 'LITTLE_GIRL' && step !== 'ALPHA_WOLF' && step !== 'WITCH') {
    return { action: 'skip' };
  }

  const pickNonWolf = (ids: string[]) => {
    const nonWolves = ids.filter((id) => {
      const target = room.players.find((p) => p.id === id);
      return target && !isWolfPackMember(target.role);
    });
    return pickRandom(nonWolves.length > 0 ? nonWolves : ids);
  };

  switch (step) {
    case 'CUPID': {
      if (eligible.length < 2) return { action: 'skip' };
      const pool = [...eligible];
      const a = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      const b = pool[Math.floor(Math.random() * pool.length)];
      return { action: 'cupid', pairIds: [a, b] };
    }
    case 'WILD_CHILD': {
      const t = pickRandom(eligible);
      return t ? { action: 'wild_child', targetId: t } : { action: 'skip' };
    }
    case 'DOPPELGANGER': {
      const t = pickRandom(eligible);
      return t ? { action: 'doppelganger', targetId: t } : { action: 'skip' };
    }
    case 'WEREWOLF': {
      const first = pickNonWolf(eligible);
      if (!first) return { action: 'skip' };
      let second: string | undefined;
      if (room.wolfDoubleKillActive) {
        second = pickNonWolf(eligible.filter((id) => id !== first)) ?? undefined;
      }
      return { action: 'wolf_bite', targetId: first, secondaryTargetId: second };
    }
    case 'ALPHA_WOLF': {
      if (!bot.alphaInfectUsed && room.lastNightVictimId && Math.random() < 0.35) {
        return { action: 'alpha_infect', infect: true };
      }
      return { action: 'skip' };
    }
    case 'BIG_BAD_WOLF': {
      const t = pickNonWolf(eligible);
      return t ? { action: 'big_bad_wolf', targetId: t } : { action: 'skip' };
    }
    case 'LITTLE_GIRL': {
      return { action: 'little_girl', peek: Math.random() < 0.4 };
    }
    case 'WHITE_WOLF': {
      if (Math.random() < 0.35) {
        const t = pickRandom(eligible);
        if (t) return { action: 'white_wolf', targetId: t };
      }
      return { action: 'skip' };
    }
    case 'SERIAL_KILLER': {
      const t = pickRandom(eligible);
      return t ? { action: 'serial_killer', targetId: t } : { action: 'skip' };
    }
    case 'PIPER': {
      if (eligible.length === 0) return { action: 'skip' };
      const pool = [...eligible];
      const picks: string[] = [];
      for (let i = 0; i < 2 && pool.length > 0; i += 1) {
        picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      }
      if (picks.length === 2) {
        return { action: 'piper', pairIds: [picks[0], picks[1]] };
      }
      return { action: 'piper', targetId: picks[0] };
    }
    case 'GUARD': {
      const t = pickRandom(eligible);
      return t ? { action: 'guard', targetId: t } : { action: 'skip' };
    }
    case 'DEFENDER': {
      const t = pickRandom(eligible);
      return t ? { action: 'defender', targetId: t } : { action: 'skip' };
    }
    case 'PRIEST': {
      if (!bot.priestWaterUsed && Math.random() < 0.45) {
        const t = pickRandom(eligible);
        if (t) return { action: 'priest', targetId: t };
      }
      return { action: 'skip' };
    }
    case 'SEER': {
      const unchecked = eligible.filter((id) => !bot.seerChecks.some((c) => c.targetId === id));
      const t = pickRandom(unchecked.length > 0 ? unchecked : eligible);
      return t ? { action: 'seer', targetId: t } : { action: 'skip' };
    }
    case 'MEDIUM': {
      const t = pickRandom(eligible);
      return t ? { action: 'medium', targetId: t } : { action: 'skip' };
    }
    case 'DETECTIVE': {
      if (eligible.length < 2) return { action: 'skip' };
      const pool = [...eligible];
      const a = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      const b = pool[Math.floor(Math.random() * pool.length)];
      return { action: 'detective', pairIds: [a, b] };
    }
    case 'MOON_MAIDEN': {
      const t = pickRandom(eligible);
      return t ? { action: 'moon_maiden', targetId: t } : { action: 'skip' };
    }
    case 'JAILER': {
      const t = pickNonWolf(eligible);
      return t ? { action: 'jailer', targetId: t, shoot: !bot.jailerShotUsed && Math.random() < 0.1 } : { action: 'skip' };
    }
    case 'WITCH': {
      const victimId = room.lastNightVictimId;
      const canSave =
        !bot.witchSaveUsed &&
        Boolean(victimId) &&
        (room.config.witchCanSelfSave || victimId !== bot.id);
      const save = canSave && Math.random() < 0.55;
      let poisonTargetId: string | null = null;
      const canPoison =
        !bot.witchPoisonUsed &&
        eligible.length > 0 &&
        (!save || room.config.witchCanUseBothSameNight);
      if (canPoison && Math.random() < 0.25) {
        poisonTargetId = pickRandom(eligible);
      }
      return { action: 'witch', save, poisonTargetId };
    }
    default:
      return { action: 'skip' };
  }
}

export function chooseBotVoteTarget(room: RoomState, bot: PlayerState): string {
  const candidates = room.players.filter((p) => {
    if (!p.alive) return false;
    if (!room.config.allowSelfVote && p.id === bot.id) return false;
    if (room.dayVotes.revoteCandidates && !room.dayVotes.revoteCandidates.includes(p.id)) {
      return false;
    }
    return true;
  });
  if (candidates.length === 0) return 'skip';
  if (Math.random() < 0.12) return 'skip';

  // If bot is a wolf, avoid voting fellow wolves most of the time
  if (isWolfPackMember(bot.role)) {
    const outsiders = candidates.filter((p) => !isWolfPackMember(p.role));
    if (outsiders.length > 0 && Math.random() < 0.85) {
      return pickRandom(outsiders)!.id;
    }
  }

  // If the Seer bot has seen a living player outside the village faction, prioritize them
  if (bot.role === 'seer') {
    const spotted = candidates.find((p) =>
      bot.seerChecks.some((c) => c.targetId === p.id && c.isWolf)
    );
    if (spotted && Math.random() < 0.8) {
      return spotted.id;
    }
  }

  return pickRandom(candidates)!.id;
}

export function chooseBotHunterTarget(room: RoomState, bot: PlayerState): string {
  const aliveOthers = room.players.filter((p) => p.alive && p.id !== bot.id);
  if (aliveOthers.length === 0) return 'skip';
  if (isWolfPackMember(bot.role)) {
    const outsiders = aliveOthers.filter((p) => !isWolfPackMember(p.role));
    if (outsiders.length > 0) return pickRandom(outsiders)!.id;
  }
  return pickRandom(aliveOthers)!.id;
}

export function pickBotDiscussionLine(room: RoomState, bot: PlayerState): string {
  // If bot Seer sees a living player outside the village faction, occasionally hint at them
  if (bot.role === 'seer') {
    const spottedOutsider = bot.seerChecks.find((c) => {
      if (!c.isWolf) return false;
      return room.players.some((p) => p.id === c.targetId && p.alive);
    });
    if (spottedOutsider && Math.random() < 0.65) {
      return `Mọi người chú ý giúp mình: tôi thấy ${spottedOutsider.targetName} rất đáng ngờ!`;
    }
  }
  const pool = room.dayNumber <= 1 ? DISCUSSION_LINES_DAY_1 : DISCUSSION_LINES_LATER;
  return pickRandom(pool) ?? DISCUSSION_LINES_DAY_1[0];
}

const DEFENSE_LINES = [
  'Khoan đã mọi người ơi! Tôi thật sự không phải Sói đâu, tha cho tôi lần này đi!',
  'Nếu treo cổ tôi bây giờ là cả làng mắc bẫy đàn Sói đó! Tin tôi một đêm nữa thôi!',
  'Tôi vẫn luôn giúp làng phân tích từ đầu mà, xin mọi người chọn SỐNG cho tôi!',
  'Mọi người xem kỹ lại người kích động phiếu vừa rồi đi, đừng vội kết tội oan tôi!',
];

export function pickBotDefenseLine(_room: RoomState, bot: PlayerState): string {
  if (bot.role === 'seer') {
    return 'Dừng lại! Tôi chính là Tiên tri của làng, treo cổ tôi là mất lợi thế lớn đấy!';
  }
  if (bot.role === 'guard' || bot.role === 'defender') {
    return 'Đừng treo cổ tôi! Tôi đang âm thầm bảo vệ mọi người mỗi đêm đấy!';
  }
  if (bot.role === 'witch') {
    return 'Khoan đã! Tôi còn giữ thuốc cứu và thuốc độc, tha mạng cho tôi để giúp làng!';
  }
  if (bot.role === 'tanner') {
    return 'Thôi tùy mọi người đấy, muốn làm gì thì cứ làm đi...';
  }
  return pickRandom(DEFENSE_LINES) ?? DEFENSE_LINES[0];
}

export function chooseBotVerdict(
  room: RoomState,
  bot: PlayerState,
  nomineeId: string
): 'execute' | 'spare' {
  const nominee = room.players.find((p) => p.id === nomineeId);
  if (!nominee) return 'spare';

  // Lovers always spare each other
  if (bot.loverId === nomineeId) return 'spare';

  // Wolf pack tends to spare fellow wolves and execute outsiders
  if (isWolfPackMember(bot.role)) {
    if (isWolfPackMember(nominee.role)) return Math.random() < 0.85 ? 'spare' : 'execute';
    return Math.random() < 0.72 ? 'execute' : 'spare';
  }

  // Seer follows their vision
  if (bot.role === 'seer') {
    const check = bot.seerChecks.find((c) => c.targetId === nomineeId);
    if (check) return check.isWolf ? 'execute' : 'spare';
  }

  return Math.random() < 0.6 ? 'execute' : 'spare';
}
