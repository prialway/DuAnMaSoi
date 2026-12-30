export type RoleId =
  // Village faction (14)
  | 'villager'
  | 'seer'
  | 'guard'
  | 'witch'
  | 'hunter'
  | 'cupid'
  | 'elder'
  | 'little_girl'
  | 'defender'
  | 'priest'
  | 'medium'
  | 'detective'
  | 'moon_maiden'
  | 'jailer'
  // Werewolf faction (7)
  | 'werewolf'
  | 'alpha_wolf'
  | 'white_wolf'
  | 'wolf_cub'
  | 'big_bad_wolf'
  | 'cursed_wolf'
  | 'lone_wolf'
  // Third-party faction (5)
  | 'tanner'
  | 'serial_killer'
  | 'piper'
  | 'wild_child'
  | 'doppelganger';

export type Faction = 'VILLAGE' | 'WOLF' | 'SOLO' | 'LOVERS';

export type GamePhase =
  | 'LOBBY'
  | 'ROLE_REVEAL'
  | 'NIGHT'
  | 'DAY_ANNOUNCEMENT'
  | 'DISCUSSION'
  | 'VOTING'
  | 'DEFENSE'
  | 'VERDICT_VOTE'
  | 'VOTE_RESULT'
  | 'DEATH_RESOLUTION'
  | 'GAME_OVER';

export type VerdictChoice = 'execute' | 'spare';

export interface PendingVerdict {
  nomineeId: string;
  nomineeName: string;
  nomineeAvatarId: string;
  votes: Record<string, VerdictChoice>;
  tally: Record<string, number>;
  skipCount: number;
  recordedVotes: Array<{ voterName: string; targetName: string }>;
}

export type NightSubStep =
  | 'CUPID'
  | 'WILD_CHILD'
  | 'DOPPELGANGER'
  | 'WEREWOLF'
  | 'ALPHA_WOLF'
  | 'BIG_BAD_WOLF'
  | 'LITTLE_GIRL'
  | 'WHITE_WOLF'
  | 'SERIAL_KILLER'
  | 'PIPER'
  | 'GUARD'
  | 'DEFENDER'
  | 'PRIEST'
  | 'SEER'
  | 'MEDIUM'
  | 'DETECTIVE'
  | 'MOON_MAIDEN'
  | 'JAILER'
  | 'WITCH';

export type TieRule = 'no_lynch' | 'random' | 'revote';

export type DeathCause =
  | 'WEREWOLF_ATTACK'
  | 'WHITE_WOLF_ATTACK'
  | 'BIG_BAD_WOLF_ATTACK'
  | 'SERIAL_KILLER_ATTACK'
  | 'PRIEST_HOLY_WATER'
  | 'WITCH_POISON'
  | 'VILLAGE_LYNCH'
  | 'HUNTER_SHOT'
  | 'LOVER_HEARTBREAK'
  | 'LITTLE_GIRL_CAUGHT'
  | 'JAILER_SHOT';

export type ChatChannel = 'public' | 'wolf' | 'dead' | 'jailer' | 'lovers' | 'narrator';

export interface RoleConfig {
  id: RoleId;
  name: string;
  englishName: string;
  faction: Exclude<Faction, 'LOVERS'>;
  factionLabel: string;
  shortDesc: string;
  abilityDesc: string;
  triggerCondition: string;
  actionTiming: string;
  usesLimit: string;
  validTargets: string;
  failCondition: string;
  interactions: string;
  winCondition: string;
  usageTip: string;
  appearsAsWolfToSeer: boolean;
  isNightWolfPack: boolean;
  countsAsWolfForWin: boolean;
  recommendedMinPlayers: number;
  maxCount: number;
  nightOrder?: number;
}

export interface RuleConfig {
  roomName: string;
  isPublic: boolean;
  minPlayers: number;
  maxPlayers: number;
  roles: Record<RoleId, number>;
  discussionDuration: number;
  votingDuration: number;
  nightStepDuration: number;
  roleRevealDuration: number;
  announcementDuration: number;
  noConsecutiveGuard: boolean;
  guardCanSelfProtect: boolean;
  witchCanSelfSave: boolean;
  witchCanUseBothSameNight: boolean;
  witchSeesVictim: boolean;
  elderHasTwoLives: boolean;
  elderLynchDisablesPowers: boolean;
  littleGirlEnabled: boolean;
  littleGirlSpotChance: number;
  littleGirlCaughtChance: number;
  wolfCubTriggersDoubleKill: boolean;
  allowVoteChange: boolean;
  allowSelfVote: boolean;
  secretVoting: boolean;
  revealRoleOnDeath: boolean;
  tieRule: TieRule;
  aiNarrationEnabled: boolean;
}

export interface PlayerAvatar {
  id: string;
  label: string;
  motif:
    | 'crow'
    | 'lantern'
    | 'moon'
    | 'rose'
    | 'stag'
    | 'chalice'
    | 'owl'
    | 'key'
    | 'quill'
    | 'dagger'
    | 'bell'
    | 'moth';
  primaryHex: string;
  accentHex: string;
}

export interface UserProfile {
  userId: string;
  username: string;
  nickname: string;
  avatarId: string;
  createdAt: number;
  stats: {
    played: number;
    wins: number;
    losses: number;
    winsByFaction: Record<Faction, number>;
  };
}

export interface PublicRoomListing {
  roomCode: string;
  roomName: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  configuredRoles: number;
  phase: GamePhase;
}

export interface NightActionQueueItem {
  actionId: string;
  night: number;
  playerId: string;
  roleId: RoleId;
  targetIds: string[];
  actionType: NightSubStep | 'SKIP';
  priority: number;
  timestamp: number;
  valid: boolean;
  result?: string;
}

export interface PrivateIntelEntry {
  night: number;
  kind: 'seer' | 'medium' | 'detective' | 'little_girl' | 'priest' | 'system';
  text: string;
  highlight?: boolean;
}

export interface PlayerState {
  id: string;
  accountUserId: string | null;
  name: string;
  avatarId: string;
  isHost: boolean;
  isReady: boolean;
  isBot?: boolean;
  connected: boolean;
  alive: boolean;
  role: RoleId | null;
  originalRole: RoleId | null;
  deathCause: DeathCause | null;
  diedOnDay: number | null;
  diedInPhase: 'NIGHT' | 'DAY' | null;
  loverId: string | null;
  elderLives: number;
  hunterFired: boolean;
  witchSaveUsed: boolean;
  witchPoisonUsed: boolean;
  alphaInfectUsed: boolean;
  priestWaterUsed: boolean;
  jailerShotUsed: boolean;
  lastGuardedId: string | null;
  lastDefendedId: string | null;
  enchantedByPiper: boolean;
  infected: boolean;
  roleModelId: string | null; // Wild Child
  doppelgangerTargetId: string | null; // Doppelganger
  seerChecks: Array<{ targetId: string; targetName: string; isWolf: boolean; night: number }>;
  littleGirlClues: Array<{ night: number; text: string; caught: boolean }>;
  privateIntel: PrivateIntelEntry[];
  sessionToken?: string;
}

export interface NightActionBuffer {
  cupidPair: [string, string] | null;
  moonMaidenTarget: string | null;
  jailerTarget: string | null;
  jailerShootTarget: string | null;
  wolfVotes: Record<string, string>;
  wolfSecondaryVotes: Record<string, string>;
  alphaInfectTarget: string | null;
  bigBadWolfTarget: string | null;
  whiteWolfTarget: string | null;
  serialKillerTarget: string | null;
  piperTargets: string[];
  guardTarget: string | null;
  defenderTarget: string | null;
  priestTarget: string | null;
  seerTarget: string | null;
  mediumTarget: string | null;
  detectivePair: [string, string] | null;
  witchSave: boolean;
  witchPoisonTarget: string | null;
  littleGirlPeek: boolean;
  stepSubmittedBy: Record<string, boolean>;
  queue: NightActionQueueItem[];
}

export interface DayVoteState {
  votes: Record<string, string>;
  revoteCandidates: string[] | null;
  isRevote: boolean;
}

export interface VoteHistoryRound {
  day: number;
  isRevote: boolean;
  lynchedName: string | null;
  skipCount: number;
  votes: Array<{ voterName: string; targetName: string }>;
}

export interface NightHistoryRound {
  night: number;
  stepsOrder: NightSubStep[];
  deaths: Array<{ name: string; cause: DeathCause }>;
  savedCount: number;
  actionsCount: number;
}

export interface GameLogEntry {
  id: string;
  timestamp: number;
  day: number;
  phase: GamePhase;
  kind: 'phase' | 'death' | 'save' | 'vote' | 'ability' | 'win' | 'system';
  text: string;
  publicVisible: boolean;
  actorName?: string;
  targetName?: string;
}

export interface ChatMessage {
  id: string;
  channel: ChatChannel;
  senderId: string;
  senderName: string;
  senderAvatarId?: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface PendingDeathResolution {
  queue: string[];
  nextPhase: 'DISCUSSION' | 'NIGHT' | 'GAME_OVER';
  summaryDeaths: DeathReport[];
}

export interface DeathReport {
  playerId: string;
  playerName: string;
  cause: DeathCause;
  roleRevealed: RoleId | null;
}

export interface GameSummaryStats {
  bittenIds: string[];
  lynchedIds: string[];
  savedIds: string[];
  poisonedIds: string[];
  hunterShotIds: string[];
  heartbreakIds: string[];
  infectedIds: string[];
  serialKilledIds: string[];
  abilitiesUsed: number;
}

export interface MatchWinner {
  faction: Faction;
  title: string;
  reason: string;
  winnerIds: string[];
}

export interface RoomState {
  roomCode: string;
  createdAt: number;
  hostId: string;
  phase: GamePhase;
  dayNumber: number;
  nightStep: NightSubStep | null;
  nightQueue: NightSubStep[];
  paused: boolean;
  phaseEndsAt: number | null;
  pausedRemainingMs: number | null;
  config: RuleConfig;
  players: PlayerState[];
  nightActions: NightActionBuffer;
  dayVotes: DayVoteState;
  lastNightDeaths: DeathReport[];
  lastNightSavedCount: number;
  lastNightVictimId: string | null;
  pendingDoubleKill: boolean;
  wolfDoubleKillActive: boolean;
  villagePowersDisabled: boolean;
  pendingDeathResolution: PendingDeathResolution | null;
  pendingVerdict: PendingVerdict | null;
  lastVoteResult: {
    lynchedId: string | null;
    lynchedName: string | null;
    tiedIds: string[];
    tally: Record<string, number>;
    skipCount: number;
    message: string;
  } | null;
  narrationText: string;
  winner: MatchWinner | null;
  stats: GameSummaryStats;
  nightHistory: NightHistoryRound[];
  voteHistory: VoteHistoryRound[];
  log: GameLogEntry[];
  chat: ChatMessage[];
}

export interface PlayerViewPlayer {
  id: string;
  name: string;
  avatarId: string;
  isHost: boolean;
  isReady: boolean;
  isBot?: boolean;
  connected: boolean;
  alive: boolean;
  role: RoleId | null;
  roleTag?: 'SELF' | 'WOLF_ALLY' | 'REVEALED';
  deathCause: DeathCause | null;
  diedOnDay: number | null;
  diedInPhase: 'NIGHT' | 'DAY' | null;
  isLoverWithMe: boolean;
  enchantedByMe: boolean;
  hasVoted: boolean;
  voteCount: number;
  votedForId: string | null;
}

export interface NightPromptState {
  step: NightSubStep;
  active: boolean;
  title: string;
  instruction: string;
  submitted: boolean;
  eligibleTargetIds: string[];
  selectCount: 0 | 1 | 2;
  wolfVictimPreview?: { id: string; name: string } | null;
  witchSaveAvailable?: boolean;
  witchPoisonAvailable?: boolean;
  witchCanSelfSave?: boolean;
  alphaInfectAvailable?: boolean;
  priestWaterAvailable?: boolean;
  jailerShotAvailable?: boolean;
  wolfDoubleKill?: boolean;
  wolfPackSelections?: Record<string, string>;
  wolfPackSecondarySelections?: Record<string, string>;
}

export interface PlayerView {
  roomCode: string;
  hostId: string;
  myPlayerId: string;
  myRole: RoleId | null;
  myJailerTargetId: string | null;
  myLoverId: string | null;
  myLoverName: string | null;
  mySeerChecks: Array<{ targetId: string; targetName: string; isWolf: boolean; night: number }>;
  myLittleGirlClues: Array<{ night: number; text: string; caught: boolean }>;
  myPrivateIntel: PrivateIntelEntry[];
  myWitchSaveUsed: boolean;
  myWitchPoisonUsed: boolean;
  myAlphaInfectUsed: boolean;
  myPriestWaterUsed: boolean;
  myElderLives: number;
  myLastGuardedId: string | null;
  myEnchantedCount: number;
  villagePowersDisabled: boolean;
  phase: GamePhase;
  dayNumber: number;
  nightStep: NightSubStep | null;
  paused: boolean;
  phaseEndsAt: number | null;
  pausedRemainingMs: number | null;
  config: RuleConfig;
  players: PlayerViewPlayer[];
  nightPrompt: NightPromptState | null;
  canVote: boolean;
  myVoteTarget: string | null;
  voteProgress: { voted: number; total: number };
  revoteCandidates: string[] | null;
  isRevote: boolean;
  isHunterResolving: boolean;
  verdict: {
    nomineeId: string;
    nomineeName: string;
    nomineeAvatarId: string;
    myChoice: VerdictChoice | null;
    executeCount: number;
    spareCount: number;
    totalVoters: number;
    votedCount: number;
    canVote: boolean;
  } | null;
  lastNightDeaths: DeathReport[];
  lastNightSavedCount: number;
  lastVoteResult: RoomState['lastVoteResult'];
  narrationText: string;
  wolfDoubleKillActive: boolean;
  pendingDoubleKill: boolean;
  winner: MatchWinner | null;
  stats: GameSummaryStats;
  nightHistory: NightHistoryRound[];
  voteHistory: VoteHistoryRound[];
  log: GameLogEntry[];
  chat: ChatMessage[];
  allowedChannels: ChatChannel[];
}

export interface MatchRecord {
  id: string;
  roomCode: string;
  roomName: string;
  endedAt: number;
  daysPlayed: number;
  winnerFaction: Faction;
  winnerTitle: string;
  winnerReason: string;
  players: Array<{
    accountUserId?: string | null;
    name: string;
    avatarId: string;
    role: RoleId;
    faction: Faction;
    alive: boolean;
    won: boolean;
    deathCause: DeathCause | null;
  }>;
  stats: GameSummaryStats;
  nightHistory: NightHistoryRound[];
  voteHistory: VoteHistoryRound[];
  highlights: string[];
}

export interface RolePreset {
  id: string;
  name: string;
  playerCount: number;
  description: string;
  roles: Partial<Record<RoleId, number>>;
}
