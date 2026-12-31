import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_RULE_CONFIG, buildEmptyRoleCounts } from '../shared/roles.ts';
import type { PlayerState, RoleId, RoomState } from '../shared/types.ts';
import {
  advanceNightStep,
  buildPlayerView,
  canSendChatMessage,
  canUseVoiceChannel,
  checkWinCondition,
  createEmptyDayVotes,
  createEmptyNightActions,
  createEmptyStats,
  enterNight,
  getAllowedChannels,
  getActivePlayersForNightStep,
  resolveDayVote,
  resolveNight,
  resolveVerdictVote,
  submitDayVote,
  submitHunterShot,
  submitNightAction,
  submitVerdictVote,
} from './engine.ts';

function makePlayer(id: string, name: string, role: RoleId, extra?: Partial<PlayerState>): PlayerState {
  return {
    id,
    accountUserId: null,
    name,
    avatarId: 'crow',
    isHost: id === 'p1',
    isReady: true,
    connected: true,
    alive: true,
    role,
    originalRole: role,
    deathCause: null,
    diedOnDay: null,
    diedInPhase: null,
    loverId: null,
    elderLives: role === 'elder' ? 2 : 1,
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
    ...extra,
  };
}

function makeRoom(players: PlayerState[], configOverrides?: Partial<RoomState['config']>): RoomState {
  const roles = buildEmptyRoleCounts();
  for (const p of players) {
    if (p.role) roles[p.role] += 1;
  }
  return {
    roomCode: 'TEST01',
    createdAt: Date.now(),
    hostId: players[0].id,
    phase: 'NIGHT',
    dayNumber: 1,
    nightStep: null,
    nightQueue: [],
    paused: false,
    phaseEndsAt: null,
    pausedRemainingMs: null,
    config: {
      ...DEFAULT_RULE_CONFIG,
      roles,
      ...configOverrides,
    },
    players,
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
    narrationText: '',
    winner: null,
    stats: createEmptyStats(),
    nightHistory: [],
    voteHistory: [],
    log: [],
    chat: [],
  };
}

test("Moon Maiden disables the selected player's night action", () => {
  const moonMaiden = makePlayer('p1', 'Nguyệt nữ', 'moon_maiden');
  const wolf = makePlayer('p2', 'Sói', 'werewolf');
  const room = makeRoom([moonMaiden, wolf, makePlayer('p3', 'Dân', 'villager')]);
  room.nightStep = 'MOON_MAIDEN';
  room.nightQueue = ['MOON_MAIDEN', 'WEREWOLF'];

  const submission = submitNightAction(room, moonMaiden.id, { action: 'moon_maiden', targetId: wolf.id });
  assert.equal(submission.ok, true);
  room.nightStep = 'WEREWOLF';
  assert.deepEqual(getActivePlayersForNightStep(room, 'WEREWOLF').map((player) => player.id), []);
  assert.equal(submitNightAction(room, wolf.id, { action: 'wolf_bite', targetId: 'p3' }).ok, false);
});

test('Jailer shot resolves without a Serial Killer action and is one-use', () => {
  const jailer = makePlayer('p1', 'Kẻ cầm tù', 'jailer');
  const target = makePlayer('p2', 'Mục tiêu', 'villager');
  const room = makeRoom([jailer, target, makePlayer('p3', 'Dân', 'villager')]);
  room.nightStep = 'JAILER';
  room.nightQueue = ['JAILER'];
  assert.equal(
    submitNightAction(room, jailer.id, { action: 'jailer', targetId: target.id, shoot: true }).ok,
    true
  );
  assert.equal(jailer.jailerShotUsed, true);
  room.nightActions.stepSubmittedBy = {};
  assert.equal(
    submitNightAction(room, jailer.id, { action: 'jailer', targetId: target.id, shoot: true }).ok,
    false
  );

  const result = resolveNight(room);
  assert.ok(result.reports.some((report) => report.playerId === target.id && report.cause === 'JAILER_SHOT'));
});

test('Jailer must jail and interrogate before choosing to shoot', () => {
  const jailer = makePlayer('p1', 'Kẻ cầm tù', 'jailer');
  const target = makePlayer('p2', 'Tù nhân', 'villager');
  const room = makeRoom([jailer, target, makePlayer('p3', 'Dân', 'villager')]);
  room.nightStep = 'JAILER';
  room.nightQueue = ['JAILER'];

  assert.equal(
    submitNightAction(room, jailer.id, { action: 'jailer', targetId: target.id }).ok,
    true
  );
  assert.equal(room.nightActions.jailerTarget, target.id);
  assert.equal(jailer.jailerShotUsed, false);
  assert.equal(room.nightActions.stepSubmittedBy[jailer.id], undefined);

  assert.equal(
    submitNightAction(room, jailer.id, {
      action: 'jailer',
      targetId: target.id,
      shoot: true,
      jailerDecision: true,
    }).ok,
    true
  );
  assert.equal(jailer.jailerShotUsed, true);
  assert.equal(room.nightActions.stepSubmittedBy[jailer.id], true);
});

test('Jailer and prisoner can use a private text channel only during the jail night', () => {
  const jailer = makePlayer('p1', 'Kẻ cầm tù', 'jailer');
  const prisoner = makePlayer('p2', 'Tù nhân', 'werewolf');
  const outsider = makePlayer('p3', 'Người ngoài', 'villager');
  const room = makeRoom([jailer, prisoner, outsider]);
  room.nightActions.jailerTarget = prisoner.id;
  room.chat.push({
    id: 'jailer-message',
    channel: 'jailer',
    senderId: jailer.id,
    senderName: jailer.name,
    text: 'Tin nhắn riêng',
    timestamp: Date.now(),
  });

  assert.ok(getAllowedChannels(room, jailer).includes('jailer'));
  assert.ok(getAllowedChannels(room, prisoner).includes('jailer'));
  assert.ok(!getAllowedChannels(room, outsider).includes('jailer'));
  assert.ok(!getAllowedChannels(room, prisoner).includes('wolf'));
  assert.equal(canSendChatMessage(room, jailer, 'jailer').ok, true);
  assert.equal(canSendChatMessage(room, prisoner, 'jailer').ok, true);
  assert.equal(canSendChatMessage(room, outsider, 'jailer').ok, false);
  assert.equal(canSendChatMessage(room, prisoner, 'wolf').ok, false);
  assert.equal(canUseVoiceChannel(room, jailer, 'jailer'), true);
  assert.equal(canUseVoiceChannel(room, prisoner, 'jailer'), true);
  assert.equal(canUseVoiceChannel(room, outsider, 'jailer'), false);
  assert.ok(buildPlayerView(room, prisoner.id).chat.some((message) => message.id === 'jailer-message'));
  assert.ok(!buildPlayerView(room, outsider.id).chat.some((message) => message.id === 'jailer-message'));

  room.phase = 'DISCUSSION';
  assert.equal(canSendChatMessage(room, jailer, 'jailer').ok, false);
});

test('Only bonded lovers can read and send lover-channel messages', () => {
  const cupid = makePlayer('p1', 'Cupid', 'cupid');
  const loverA = makePlayer('p2', 'Người yêu A', 'villager', { loverId: 'p3' });
  const loverB = makePlayer('p3', 'Người yêu B', 'tanner', { loverId: 'p2' });
  const outsider = makePlayer('p4', 'Người ngoài', 'werewolf');
  const room = makeRoom([cupid, loverA, loverB, outsider]);
  room.phase = 'DISCUSSION';
  room.chat.push({
    id: 'lover-message',
    channel: 'lovers',
    senderId: loverA.id,
    senderName: loverA.name,
    text: 'Tin nhắn riêng',
    timestamp: Date.now(),
  });

  assert.ok(getAllowedChannels(room, loverA).includes('lovers'));
  assert.ok(getAllowedChannels(room, loverB).includes('lovers'));
  assert.ok(!getAllowedChannels(room, outsider).includes('lovers'));
  assert.equal(canSendChatMessage(room, loverA, 'lovers').ok, true);
  assert.equal(canSendChatMessage(room, outsider, 'lovers').ok, false);
  assert.ok(buildPlayerView(room, loverB.id).chat.some((message) => message.id === 'lover-message'));
  assert.ok(!buildPlayerView(room, outsider.id).chat.some((message) => message.id === 'lover-message'));
});

test('Seer gets faction colors without learning exact roles', () => {
  const outcomes: Array<[RoleId, boolean]> = [
    ['villager', false],
    ['cursed_wolf', false],
    ['werewolf', true],
    ['serial_killer', true],
    ['tanner', true],
    ['piper', true],
  ];

  for (const [targetRole, isNonVillage] of outcomes) {
    const seer = makePlayer('seer', 'Tiên tri', 'seer');
    const target = makePlayer('target', 'Mục tiêu', targetRole);
    const room = makeRoom([seer, target]);
    room.phase = 'NIGHT';
    room.nightStep = 'SEER';
    room.nightQueue = ['SEER'];

    const result = submitNightAction(room, seer.id, { action: 'seer', targetId: target.id });
    assert.equal(result.ok, true);
    assert.equal(result.seerResult?.isWolf, isNonVillage, targetRole);
    assert.equal(
      buildPlayerView(room, seer.id).players.find((player) => player.id === target.id)?.role,
      null
    );
  }
});

test('Wolf attacks Guarded target -> target survives', () => {
  const room = makeRoom([
    makePlayer('p1', 'An', 'werewolf'),
    makePlayer('p2', 'Bình', 'guard'),
    makePlayer('p3', 'Chi', 'villager'),
    makePlayer('p4', 'Dũng', 'seer'),
  ]);
  enterNight(room);
  submitNightAction(room, 'p1', { action: 'wolf_bite', targetId: 'p3' });
  advanceNightStep(room);
  submitNightAction(room, 'p2', { action: 'guard', targetId: 'p3' });
  const res = resolveNight(room);
  assert.equal(res.reports.length, 0);
  assert.equal(res.savedCount, 1);
  assert.equal(room.players.find((p) => p.id === 'p3')!.alive, true);
});

test('Guard cannot protect same player two consecutive nights', () => {
  const room = makeRoom([
    makePlayer('p1', 'An', 'werewolf'),
    makePlayer('p2', 'Bình', 'guard', { lastGuardedId: 'p3' }),
    makePlayer('p3', 'Chi', 'villager'),
    makePlayer('p4', 'Dũng', 'seer'),
  ]);
  enterNight(room);
  advanceNightStep(room);
  assert.equal(submitNightAction(room, 'p2', { action: 'guard', targetId: 'p3' }).ok, false);
});

test('Guarded target simultaneously Witch-poisoned -> poison pierces guard', () => {
  const room = makeRoom([
    makePlayer('p1', 'An', 'werewolf'),
    makePlayer('p2', 'Bình', 'guard'),
    makePlayer('p3', 'Chi', 'witch'),
    makePlayer('p4', 'Dũng', 'villager'),
  ]);
  enterNight(room);
  submitNightAction(room, 'p1', { action: 'wolf_bite', targetId: 'p4' });
  advanceNightStep(room);
  submitNightAction(room, 'p2', { action: 'guard', targetId: 'p4' });
  advanceNightStep(room);
  submitNightAction(room, 'p3', { action: 'witch', poisonTargetId: 'p4' });
  const res = resolveNight(room);
  assert.equal(res.reports.length, 1);
  assert.equal(res.reports[0].cause, 'WITCH_POISON');
});

test('Lovers heartbreak cascade & mixed-faction lovers victory', () => {
  const room = makeRoom([
    makePlayer('p1', 'An', 'werewolf'),
    makePlayer('p2', 'Bình', 'cupid'),
    makePlayer('p3', 'Chi', 'villager'),
    makePlayer('p4', 'Dũng', 'villager'),
  ]);
  enterNight(room);
  submitNightAction(room, 'p2', { action: 'cupid', pairIds: ['p3', 'p4'] });
  advanceNightStep(room);
  submitNightAction(room, 'p1', { action: 'wolf_bite', targetId: 'p3' });
  const res = resolveNight(room);
  assert.equal(res.reports.length, 2);
  assert.ok(res.reports.some((r) => r.cause === 'LOVER_HEARTBREAK'));

  const winRoom = makeRoom([
    makePlayer('w1', 'Sói', 'werewolf', { loverId: 'v1' }),
    makePlayer('v1', 'Dân', 'villager', { loverId: 'w1' }),
    makePlayer('v2', 'Dân 2', 'villager', { alive: false }),
  ]);
  assert.equal(checkWinCondition(winRoom)?.faction, 'LOVERS');
});

test('Hunter shot triggers lover cascade & Wolf Cub double kill', () => {
  const room = makeRoom([
    makePlayer('p1', 'An', 'wolf_cub'),
    makePlayer('p2', 'Bình', 'hunter'),
    makePlayer('p3', 'Chi', 'villager', { loverId: 'p4' }),
    makePlayer('p4', 'Dũng', 'villager', { loverId: 'p3' }),
    makePlayer('p5', 'Hà', 'werewolf'),
  ]);
  room.phase = 'VOTING';
  submitDayVote(room, 'p2', 'p1');
  submitDayVote(room, 'p3', 'p1');
  resolveDayVote(room);
  assert.equal(room.pendingDoubleKill, true);

  room.phase = 'DEATH_RESOLUTION';
  room.pendingDeathResolution = { queue: ['p2'], nextPhase: 'NIGHT', summaryDeaths: [] };
  assert.equal(submitHunterShot(room, 'p2', 'p3').ok, true);
  assert.equal(room.players.find((p) => p.id === 'p4')!.alive, false);
});

test('Alpha Wolf infection converts victim instead of killing', () => {
  const room = makeRoom([
    makePlayer('p1', 'Đầu đàn', 'alpha_wolf'),
    makePlayer('p2', 'Dân', 'villager'),
    makePlayer('p3', 'Dân 2', 'villager'),
    makePlayer('p4', 'Tiên tri', 'seer'),
  ]);
  enterNight(room);
  submitNightAction(room, 'p1', { action: 'wolf_bite', targetId: 'p2' });
  advanceNightStep(room); // ALPHA_WOLF
  assert.equal(room.nightStep, 'ALPHA_WOLF');
  assert.equal(submitNightAction(room, 'p1', { action: 'alpha_infect', infect: true }).ok, true);
  const res = resolveNight(room);
  assert.equal(res.reports.length, 0);
  assert.equal(room.players.find((p) => p.id === 'p2')!.role, 'werewolf');
  assert.equal(room.players.find((p) => p.id === 'p2')!.alive, true);
});

test('Cursed Wolf transforms when bitten instead of dying', () => {
  const room = makeRoom([
    makePlayer('p1', 'Sói', 'werewolf'),
    makePlayer('p2', 'Sói nguyền', 'cursed_wolf'),
    makePlayer('p3', 'Dân', 'villager'),
    makePlayer('p4', 'Dân 2', 'villager'),
  ]);
  enterNight(room);
  submitNightAction(room, 'p1', { action: 'wolf_bite', targetId: 'p2' });
  const res = resolveNight(room);
  assert.equal(res.reports.length, 0);
  assert.equal(room.players.find((p) => p.id === 'p2')!.role, 'werewolf');
  assert.equal(room.players.find((p) => p.id === 'p2')!.alive, true);
});

test('Serial Killer pierces Guard but is blocked by Defender steel shield', () => {
  const room = makeRoom([
    makePlayer('p1', 'Sát nhân', 'serial_killer'),
    makePlayer('p2', 'Bảo vệ', 'guard'),
    makePlayer('p3', 'Hộ vệ', 'defender'),
    makePlayer('p4', 'Dân A', 'villager'),
    makePlayer('p5', 'Dân B', 'villager'),
  ]);
  // Guard fails to block SK
  enterNight(room);
  submitNightAction(room, 'p1', { action: 'serial_killer', targetId: 'p4' });
  advanceNightStep(room); // GUARD
  submitNightAction(room, 'p2', { action: 'guard', targetId: 'p4' });
  const res1 = resolveNight(room);
  assert.ok(res1.reports.some((r) => r.playerId === 'p4' && r.cause === 'SERIAL_KILLER_ATTACK'));

  // Defender blocks SK
  room.dayNumber = 2;
  enterNight(room);
  submitNightAction(room, 'p1', { action: 'serial_killer', targetId: 'p5' });
  advanceNightStep(room); // GUARD
  advanceNightStep(room); // DEFENDER
  submitNightAction(room, 'p3', { action: 'defender', targetId: 'p5' });
  const res2 = resolveNight(room);
  assert.equal(res2.reports.length, 0);
});

test('Priest Holy Water banishes Wolf and Detective compares alignments', () => {
  const room = makeRoom([
    makePlayer('p1', 'Sói', 'werewolf'),
    makePlayer('p2', 'Mục sư', 'priest'),
    makePlayer('p3', 'Thám tử', 'detective'),
    makePlayer('p4', 'Dân', 'villager'),
  ]);
  enterNight(room);
  advanceNightStep(room); // PRIEST
  submitNightAction(room, 'p2', { action: 'priest', targetId: 'p1' });
  advanceNightStep(room); // DETECTIVE
  const det = submitNightAction(room, 'p3', { action: 'detective', pairIds: ['p1', 'p4'] });
  assert.equal(det.ok, true);
  assert.equal(det.seerResult?.isWolf, true); // different factions
  const res = resolveNight(room);
  assert.ok(res.reports.some((r) => r.playerId === 'p1' && r.cause === 'PRIEST_HOLY_WATER'));
});

test('Piper wins when all other living players are enchanted', () => {
  const room = makeRoom([
    makePlayer('p1', 'Thổi sáo', 'piper'),
    makePlayer('p2', 'Dân A', 'villager'),
    makePlayer('p3', 'Sói', 'werewolf'),
  ]);
  enterNight(room);
  advanceNightStep(room); // PIPER
  submitNightAction(room, 'p1', { action: 'piper', pairIds: ['p2', 'p3'] });
  resolveNight(room);
  const win = checkWinCondition(room);
  assert.equal(win?.faction, 'SOLO');
  assert.deepEqual(win?.winnerIds, ['p1']);
});

test('Wild Child turns wolf when model dies & Doppelganger inherits role', () => {
  const room = makeRoom([
    makePlayer('p1', 'Sói', 'werewolf'),
    makePlayer('p2', 'Hoang dã', 'wild_child'),
    makePlayer('p3', 'Song trùng', 'doppelganger'),
    makePlayer('p4', 'Tiên tri', 'seer'),
  ]);
  enterNight(room);
  submitNightAction(room, 'p2', { action: 'wild_child', targetId: 'p4' });
  advanceNightStep(room); // DOPPELGANGER
  submitNightAction(room, 'p3', { action: 'doppelganger', targetId: 'p4' });
  advanceNightStep(room); // WEREWOLF
  submitNightAction(room, 'p1', { action: 'wolf_bite', targetId: 'p4' });
  resolveNight(room);
  assert.equal(room.players.find((p) => p.id === 'p2')!.role, 'werewolf');
  assert.equal(room.players.find((p) => p.id === 'p3')!.role, 'seer');
});

test('Secret voting hides tallies during VOTING and allowSelfVote is enforced', () => {
  const room = makeRoom(
    [
      makePlayer('p1', 'An', 'werewolf'),
      makePlayer('p2', 'Bình', 'villager'),
      makePlayer('p3', 'Chi', 'villager'),
      makePlayer('p4', 'Dũng', 'villager'),
    ],
    { secretVoting: true, allowSelfVote: false }
  );
  room.phase = 'VOTING';
  assert.equal(submitDayVote(room, 'p2', 'p2').ok, false, 'Self vote blocked');
  assert.equal(submitDayVote(room, 'p2', 'p1').ok, true);
  const view = buildPlayerView(room, 'p3');
  assert.equal(view.players.find((p) => p.id === 'p1')!.voteCount, 0, 'Hidden live vote count');
  assert.equal(view.players.find((p) => p.id === 'p2')!.hasVoted, true, 'Shows voted progress');
  assert.equal(canSendChatMessage(room, room.players.find((p) => p.id === 'p3'), 'public').ok, true);
});

test('Day vote triggers 10s DEFENSE (nominee-only chat) then VERDICT_VOTE spare/execute', () => {
  // Case 1: Spare wins on tie / majority
  const roomSpare = makeRoom([
    makePlayer('p1', 'An', 'werewolf'),
    makePlayer('p2', 'Bình', 'villager'),
    makePlayer('p3', 'Chi', 'villager'),
    makePlayer('p4', 'Dũng', 'villager'),
  ]);
  roomSpare.phase = 'VOTING';
  submitDayVote(roomSpare, 'p2', 'p1');
  submitDayVote(roomSpare, 'p3', 'p1');
  const defRes = resolveDayVote(roomSpare, Math.random, { deferExecution: true });
  assert.equal(defRes.outcome, 'LYNCH_DEFENSE');
  assert.equal(roomSpare.phase, 'DEFENSE');
  assert.equal(roomSpare.players.find((p) => p.id === 'p1')!.alive, true);
  assert.equal(canSendChatMessage(roomSpare, roomSpare.players.find((p) => p.id === 'p1'), 'public').ok, true);
  assert.equal(canSendChatMessage(roomSpare, roomSpare.players.find((p) => p.id === 'p2'), 'public').ok, false);

  roomSpare.phase = 'VERDICT_VOTE';
  assert.equal(submitVerdictVote(roomSpare, 'p1', 'spare').ok, false, 'Nominee cannot vote');
  assert.equal(submitVerdictVote(roomSpare, 'p2', 'spare').ok, true);
  assert.equal(submitVerdictVote(roomSpare, 'p3', 'execute').ok, true);
  assert.equal(submitVerdictVote(roomSpare, 'p4', 'spare').ok, true);
  const spared = resolveVerdictVote(roomSpare);
  assert.equal(spared.outcome, 'NO_LYNCH');
  assert.equal(roomSpare.players.find((p) => p.id === 'p1')!.alive, true);

  // Case 2: Execute wins by majority
  const roomExec = makeRoom([
    makePlayer('p1', 'An', 'werewolf'),
    makePlayer('p2', 'Bình', 'villager'),
    makePlayer('p3', 'Chi', 'villager'),
    makePlayer('p4', 'Dũng', 'villager'),
  ]);
  roomExec.phase = 'VOTING';
  submitDayVote(roomExec, 'p2', 'p1');
  submitDayVote(roomExec, 'p3', 'p1');
  resolveDayVote(roomExec, Math.random, { deferExecution: true });
  roomExec.phase = 'VERDICT_VOTE';
  submitVerdictVote(roomExec, 'p2', 'execute');
  submitVerdictVote(roomExec, 'p3', 'execute');
  submitVerdictVote(roomExec, 'p4', 'spare');
  const executed = resolveVerdictVote(roomExec);
  assert.equal(executed.outcome, 'LYNCHED');
  assert.equal(roomExec.players.find((p) => p.id === 'p1')!.alive, false);
});
