// server.ts
import "dotenv/config";
import express from "express";
import fs3 from "node:fs";
import http from "node:http";
import path3 from "node:path";
import { Server } from "socket.io";

// server/authStore.ts
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// shared/avatar.ts
var MAX_AVATAR_DATA_URL_LEN = 8e4;
var DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
var PRESET_ID_RE = /^[a-z0-9_-]{1,24}$/i;
function sanitizeAvatar(input, fallback = "crow") {
  if (typeof input !== "string") return fallback;
  const trimmed = input.trim();
  if (!trimmed) return fallback;
  if (trimmed.length <= MAX_AVATAR_DATA_URL_LEN && DATA_URL_RE.test(trimmed)) {
    return trimmed;
  }
  if (PRESET_ID_RE.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return fallback;
}

// server/authStore.ts
var DEFAULT_DATA_DIR = path.resolve(process.cwd(), "data");
var STORAGE_DIR = path.resolve(process.env.DATA_DIR || DEFAULT_DATA_DIR);
var USERS_FILE = path.join(STORAGE_DIR, "users.json");
var DEFAULT_USERS_FILE = path.join(DEFAULT_DATA_DIR, "users.json");
function hashPassword(password, salt) {
  const realSalt = salt ?? crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, realSalt, 64).toString("hex");
  return `${realSalt}:${derived}`;
}
function verifyPassword(password, stored) {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}
function toPublicProfile(u) {
  return {
    userId: u.userId,
    username: u.username,
    nickname: u.nickname,
    avatarId: u.avatarId,
    createdAt: u.createdAt,
    stats: {
      played: u.stats.played,
      wins: u.stats.wins,
      losses: u.stats.losses,
      winsByFaction: { ...u.stats.winsByFaction }
    }
  };
}
var AuthStore = class {
  // token -> userId
  constructor() {
    this.users = /* @__PURE__ */ new Map();
    // key: lowercase username
    this.usersById = /* @__PURE__ */ new Map();
    this.tokens = /* @__PURE__ */ new Map();
    this.load();
  }
  load() {
    try {
      const sourceFile = fs.existsSync(USERS_FILE) ? USERS_FILE : DEFAULT_USERS_FILE;
      if (fs.existsSync(sourceFile)) {
        const raw = fs.readFileSync(sourceFile, "utf8");
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          for (const item of list) {
            if (item && item.userId && item.username && item.passwordHash) {
              this.users.set(item.username.toLowerCase(), item);
              this.usersById.set(item.userId, item);
            }
          }
        }
      }
    } catch (error) {
      console.error("Failed to load user data:", error);
    }
  }
  persist() {
    try {
      fs.mkdirSync(STORAGE_DIR, { recursive: true });
      fs.writeFileSync(USERS_FILE, JSON.stringify(Array.from(this.users.values()), null, 2), "utf8");
    } catch (error) {
      console.error("Failed to persist user data:", error);
    }
  }
  register(input) {
    const username = String(input.username || "").trim();
    const password = String(input.password || "");
    const nickname = String(input.nickname || "").trim().slice(0, 22);
    const avatarId = sanitizeAvatar(input.avatarId, "crow");
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      return { ok: false, error: "T\xEAn \u0111\u0103ng nh\u1EADp g\u1ED3m 3\u201320 k\xFD t\u1EF1 ch\u1EEF, s\u1ED1 ho\u1EB7c d\u1EA5u g\u1EA1ch d\u01B0\u1EDBi." };
    }
    if (password.length < 6) {
      return { ok: false, error: "M\u1EADt kh\u1EA9u c\u1EA7n t\u1ED1i thi\u1EC3u 6 k\xFD t\u1EF1." };
    }
    if (nickname.length < 2) {
      return { ok: false, error: "T\xEAn hi\u1EC3n th\u1ECB c\u1EA7n t\u1ED1i thi\u1EC3u 2 k\xFD t\u1EF1." };
    }
    if (this.users.has(username.toLowerCase())) {
      return { ok: false, error: "T\xEAn \u0111\u0103ng nh\u1EADp n\xE0y \u0111\xE3 \u0111\u01B0\u1EE3c s\u1EED d\u1EE5ng." };
    }
    const user = {
      userId: `u_${crypto.randomBytes(8).toString("hex")}`,
      username,
      nickname,
      avatarId,
      createdAt: Date.now(),
      passwordHash: hashPassword(password),
      stats: {
        played: 0,
        wins: 0,
        losses: 0,
        winsByFaction: { VILLAGE: 0, WOLF: 0, SOLO: 0, LOVERS: 0 }
      }
    };
    this.users.set(username.toLowerCase(), user);
    this.usersById.set(user.userId, user);
    this.persist();
    const token = crypto.randomBytes(28).toString("hex");
    this.tokens.set(token, user.userId);
    return { ok: true, token, user: toPublicProfile(user) };
  }
  login(input) {
    const username = String(input.username || "").trim().toLowerCase();
    const password = String(input.password || "");
    const user = this.users.get(username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return { ok: false, error: "Sai t\xEAn \u0111\u0103ng nh\u1EADp ho\u1EB7c m\u1EADt kh\u1EA9u." };
    }
    const token = crypto.randomBytes(28).toString("hex");
    this.tokens.set(token, user.userId);
    return { ok: true, token, user: toPublicProfile(user) };
  }
  logout(token) {
    if (token) this.tokens.delete(token);
  }
  getByToken(token) {
    if (!token) return null;
    const uid = this.tokens.get(token);
    if (!uid) return null;
    const user = this.usersById.get(uid);
    return user ? toPublicProfile(user) : null;
  }
  updateProfile(token, patch) {
    const uid = this.tokens.get(token);
    if (!uid) return null;
    const user = this.usersById.get(uid);
    if (!user) return null;
    if (patch.nickname && patch.nickname.trim().length >= 2) {
      user.nickname = patch.nickname.trim().slice(0, 22);
    }
    if (typeof patch.avatarId === "string" && patch.avatarId.trim()) {
      user.avatarId = sanitizeAvatar(patch.avatarId, user.avatarId);
    }
    this.persist();
    return toPublicProfile(user);
  }
  recordMatchOutcome(userId, won, winnerFaction) {
    const user = this.usersById.get(userId);
    if (!user) return;
    user.stats.played += 1;
    if (won) {
      user.stats.wins += 1;
      user.stats.winsByFaction[winnerFaction] = (user.stats.winsByFaction[winnerFaction] || 0) + 1;
    } else {
      user.stats.losses += 1;
    }
    this.persist();
  }
};

// server/gameManager.ts
import crypto2 from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";

// shared/roles.ts
var ROLE_IDS = [
  "villager",
  "seer",
  "guard",
  "witch",
  "hunter",
  "cupid",
  "elder",
  "little_girl",
  "defender",
  "priest",
  "medium",
  "detective",
  "moon_maiden",
  "jailer",
  "werewolf",
  "alpha_wolf",
  "white_wolf",
  "wolf_cub",
  "big_bad_wolf",
  "cursed_wolf",
  "lone_wolf",
  "tanner",
  "serial_killer",
  "piper",
  "wild_child",
  "doppelganger"
];
var ROLE_DEFINITIONS = {
  // ===== VILLAGE (14) =====
  villager: {
    id: "villager",
    name: "D\xE2n l\xE0ng",
    englishName: "Villager",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "Kh\xF4ng c\xF3 k\u1EF9 n\u0103ng ban \u0111\xEAm, d\xF9ng suy lu\u1EADn v\xE0 l\xE1 phi\u1EBFu ban ng\xE0y.",
    abilityDesc: "L\u1EAFng nghe l\u1EDDi khai, t\xECm ra m\xE2u thu\u1EABn v\xE0 c\xF9ng l\xE0ng bi\u1EC3u quy\u1EBFt treo c\u1ED5 Ma s\xF3i.",
    triggerCondition: "Ho\u1EA1t \u0111\u1ED9ng v\xE0o ban ng\xE0y trong giai \u0111o\u1EA1n th\u1EA3o lu\u1EADn v\xE0 b\u1ECF phi\u1EBFu.",
    actionTiming: "Ban ng\xE0y",
    usesLimit: "Kh\xF4ng gi\u1EDBi h\u1EA1n phi\u1EBFu b\u1EA7u",
    validTargets: "Ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng",
    failCondition: "Kh\xF4ng c\xF3",
    interactions: "Kh\xF4ng ch\u1ECBu \u1EA3nh h\u01B0\u1EDFng t\u1EEB phong \u1EA5n n\u0103ng l\u1EF1c Gi\xE0 l\xE0ng.",
    winCondition: "To\xE0n b\u1ED9 phe S\xF3i c\xF3 nanh v\xE0 S\xE1t nh\xE2n h\xE0ng lo\u1EA1t b\u1ECB lo\u1EA1i.",
    usageTip: "Theo d\xF5i ai thay \u0111\u1ED5i l\xFD do b\u1ECF phi\u1EBFu \u0111\u1ED9t ng\u1ED9t v\xE0 ai lu\xF4n n\xE9 tr\xE1nh \u0111\u01B0a ra nh\u1EADn \u0111\u1ECBnh v\u1EC1 \u0111\xE0n S\xF3i.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 4,
    maxCount: 10
  },
  seer: {
    id: "seer",
    name: "Ti\xEAn tri",
    englishName: "Seer",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "M\u1ED7i \u0111\xEAm soi m\u1ED9t ng\u01B0\u1EDDi ch\u01A1i \u0111\u1EC3 bi\u1EBFt ng\u01B0\u1EDDi \u0111\xF3 thu\u1ED9c phe D\xE2n hay phe kh\xE1c.",
    abilityDesc: "Ch\u1ECDn m\u1ED9t ng\u01B0\u1EDDi c\xF2n s\u1ED1ng m\u1ED7i \u0111\xEAm. K\u1EBFt qu\u1EA3 ch\u1EC9 cho bi\u1EBFt m\u1EE5c ti\xEAu thu\u1ED9c phe D\xE2n (xanh) hay phe kh\xE1c (\u0111\u1ECF), kh\xF4ng ti\u1EBFt l\u1ED9 vai tr\xF2.",
    triggerCondition: "G\u1ECDi m\u1ED7i \u0111\xEAm khi c\xF2n s\u1ED1ng v\xE0 n\u0103ng l\u1EF1c D\xE2n ch\u01B0a b\u1ECB phong \u1EA5n.",
    actionTiming: "Ban \u0111\xEAm (\u01AFu ti\xEAn cao)",
    usesLimit: "1 l\u1EA7n / \u0111\xEAm",
    validTargets: "1 ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng kh\xE1c",
    failCondition: "Kh\xF4ng th\u1EC3 soi ng\u01B0\u1EDDi \u0111\xE3 ch\u1EBFt ho\u1EB7c ch\xEDnh m\xECnh.",
    interactions: "Phe S\xF3i v\xE0 phe th\u1EE9 ba hi\u1EC3n th\u1ECB \u0111\u1ECF. S\xF3i nguy\u1EC1n ch\u01B0a h\xF3a s\xF3i v\u1EABn thu\u1ED9c phe D\xE2n; ng\u01B0\u1EDDi \u0111\xE3 b\u1ECB S\xF3i \u0111\u1EA7u \u0111\xE0n nhi\u1EC5m tr\xF9ng hi\u1EC3n th\u1ECB \u0111\u1ECF.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "Gi\u1EEF k\xEDn danh t\xEDnh trong nh\u1EEFng \u0111\xEAm \u0111\u1EA7u tr\u1EEB khi ph\xE1t hi\u1EC7n m\u1EE5c ti\xEAu nguy hi\u1EC3m.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 4,
    maxCount: 2,
    nightOrder: 14
  },
  guard: {
    id: "guard",
    name: "B\u1EA3o v\u1EC7",
    englishName: "Bodyguard",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "M\u1ED7i \u0111\xEAm che ch\u1EDF m\u1ED9t ng\u01B0\u1EDDi kh\u1ECFi r\u0103ng nanh Ma s\xF3i.",
    abilityDesc: "\u0110\u1EB7t l\xE1 ch\u1EAFn l\xEAn m\u1ED9t ng\u01B0\u1EDDi s\u1ED1ng \u0111\u1EC3 ch\u1EB7n \u0111\xF2n c\u1EAFn c\u1EE7a \u0111\xE0n S\xF3i trong \u0111\xEAm \u0111\xF3.",
    triggerCondition: "M\u1EB7c \u0111\u1ECBnh kh\xF4ng \u0111\u01B0\u1EE3c b\u1EA3o v\u1EC7 c\xF9ng m\u1ED9t ng\u01B0\u1EDDi hai \u0111\xEAm li\xEAn ti\u1EBFp.",
    actionTiming: "Ban \u0111\xEAm",
    usesLimit: "1 l\u1EA7n / \u0111\xEAm",
    validTargets: "1 ng\u01B0\u1EDDi s\u1ED1ng (tr\u1EEB m\u1EE5c ti\xEAu \u0111\xEAm tr\u01B0\u1EDBc n\u1EBFu b\u1EADt lu\u1EADt)",
    failCondition: "Kh\xF4ng ch\u1EB7n \u0111\u01B0\u1EE3c b\xECnh \u0111\u1ED9c Ph\xF9 th\u1EE7y ho\u1EB7c dao S\xE1t nh\xE2n h\xE0ng lo\u1EA1t.",
    interactions: "B\u1EA3o v\u1EC7 Gi\xE0 l\xE0ng kh\u1ECFi S\xF3i gi\xFAp Gi\xE0 l\xE0ng kh\xF4ng t\u1ED1n l\u1EDBp khi\xEAn sinh m\u1EC7nh.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "\u0110o\xE1n h\u01B0\u1EDBng t\u1EA5n c\xF4ng c\u1EE7a S\xF3i d\u1EF1a tr\xEAn nh\u1EEFng ng\u01B0\u1EDDi l\xEAn ti\u1EBFng d\u1EABn d\u1EAFt m\u1EA1nh ban ng\xE0y.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 5,
    maxCount: 1,
    nightOrder: 11
  },
  witch: {
    id: "witch",
    name: "Ph\xF9 th\u1EE7y",
    englishName: "Witch",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "S\u1EDF h\u1EEFu m\u1ED9t b\xECnh c\u1EE9u v\xE0 m\u1ED9t b\xECnh \u0111\u1ED9c duy nh\u1EA5t cho to\xE0n tr\u1EADn.",
    abilityDesc: "Bi\u1EBFt n\u1EA1n nh\xE2n ch\xEDnh c\u1EE7a \u0111\xE0n S\xF3i (n\u1EBFu c\xF2n b\xECnh c\u1EE9u). D\xF9ng b\xECnh c\u1EE9u h\u1EE7y \u0111\xF2n S\xF3i ho\u1EB7c b\xECnh \u0111\u1ED9c h\u1EA1 g\u1EE5c b\u1EA5t k\u1EF3 ai.",
    triggerCondition: "M\u1ED7i b\xECnh ch\u1EC9 d\xF9ng \u0111\xFAng 1 l\u1EA7n trong c\u1EA3 tr\u1EADn.",
    actionTiming: "Ban \u0111\xEAm (cu\u1ED1i \u0111\xEAm)",
    usesLimit: "1 c\u1EE9u + 1 \u0111\u1ED9c to\xE0n tr\u1EADn",
    validTargets: "C\u1EE9u n\u1EA1n nh\xE2n S\xF3i / \u0110\u1ED9c 1 ng\u01B0\u1EDDi s\u1ED1ng b\u1EA5t k\u1EF3",
    failCondition: "Kh\xF4ng d\xF9ng l\u1EA1i b\xECnh \u0111\xE3 c\u1EA1n; m\u1EB7c \u0111\u1ECBnh kh\xF4ng t\u1EF1 c\u1EE9u v\xE0 kh\xF4ng d\xF9ng 2 b\xECnh c\xF9ng \u0111\xEAm.",
    interactions: "B\xECnh \u0111\u1ED9c xuy\xEAn qua B\u1EA3o v\u1EC7, H\u1ED9 v\u1EC7 v\xE0 l\u1EDBp khi\xEAn Gi\xE0 l\xE0ng.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "Gi\u1EEF b\xECnh \u0111\u1ED9c cho nh\u1EEFng \u0111\xEAm then ch\u1ED1t khi b\u1EA1n \u0111\xE3 suy lu\u1EADn ch\u1EAFc ch\u1EAFn.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 5,
    maxCount: 1,
    nightOrder: 17
  },
  hunter: {
    id: "hunter",
    name: "Th\u1EE3 s\u0103n",
    englishName: "Hunter",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "Khi g\u1EE5c ng\xE3, c\xF3 quy\u1EC1n n\u1ED5 s\xFAng k\xE9o theo m\u1ED9t ng\u01B0\u1EDDi kh\xE1c.",
    abilityDesc: "Khi ch\u1EBFt v\xEC b\u1EA5t k\u1EF3 nguy\xEAn nh\xE2n n\xE0o, Th\u1EE3 s\u0103n c\xF3 quy\u1EC1n ch\u1ECDn b\u1EAFn h\u1EA1 m\u1ED9t ng\u01B0\u1EDDi c\xF2n s\u1ED1ng tr\u01B0\u1EDBc khi r\u1EDDi cu\u1ED9c ch\u01A1i.",
    triggerCondition: "K\xEDch ho\u1EA1t \u1EDF pha Ph\xE1n quy\u1EBFt sau c\xE1i ch\u1EBFt n\u1EBFu tr\u1EADn \u0111\u1EA5u ch\u01B0a k\u1EBFt th\xFAc.",
    actionTiming: "Ngay khi ch\u1EBFt",
    usesLimit: "1 ph\xE1t duy nh\u1EA5t",
    validTargets: "1 ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng",
    failCondition: "H\u1EBFt gi\u1EDD kh\xF4ng ch\u1ECDn s\u1EBD t\u1EF1 \u0111\u1ED9ng bu\xF4ng s\xFAng.",
    interactions: "Ph\xE1t s\xFAng c\xF3 th\u1EC3 k\xEDch ho\u1EA1t ph\u1EA3n \u1EE9ng d\xE2y chuy\u1EC1n C\u1EB7p \u0111\xF4i ho\u1EB7c S\xF3i con.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "Lu\xF4n ghi nh\u1EDB nghi ph\u1EA1m s\u1ED1 m\u1ED9t c\u1EE7a b\u1EA1n.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 6,
    maxCount: 1
  },
  cupid: {
    id: "cupid",
    name: "Cupid",
    englishName: "Cupid",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "\u0110\xEAm \u0111\u1EA7u ti\xEAn gh\xE9p \u0111\xF4i hai ng\u01B0\u1EDDi y\xEAu nhau \u0111\u1ECBnh m\u1EC7nh.",
    abilityDesc: "Hai ng\u01B0\u1EDDi y\xEAu nhau bi\u1EBFt m\u1EB7t nhau. N\u1EBFu m\u1ED9t ng\u01B0\u1EDDi ch\u1EBFt, ng\u01B0\u1EDDi kia ch\u1EBFt theo v\xEC tr\xE1i tim v\u1EE1.",
    triggerCondition: "Ch\u1EC9 k\xEDch ho\u1EA1t duy nh\u1EA5t v\xE0o \u0110\xEAm 1.",
    actionTiming: "\u0110\xEAm 1",
    usesLimit: "1 l\u1EA7n to\xE0n tr\u1EADn",
    validTargets: "2 ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng kh\xE1c nhau",
    failCondition: "Kh\xF4ng th\u1EC3 gh\xE9p \u0111\xF4i 1 ng\u01B0\u1EDDi v\u1EDBi ch\xEDnh h\u1ECD.",
    interactions: "C\u1EB7p \u0111\xF4i kh\xE1c phe (D\xE2n + S\xF3i) th\u1EAFng ri\xEAng n\u1EBFu l\xE0 2 ng\u01B0\u1EDDi cu\u1ED1i c\xF9ng c\xF2n s\u1ED1ng.",
    winCondition: "Phe D\xE2n th\u1EAFng (ho\u1EB7c C\u1EB7p \u0111\xF4i n\u1EBFu t\u1EF1 gh\xE9p m\xECnh v\u1EDBi phe kh\xE1c).",
    usageTip: "Gh\xE9p \u0111\xF4i t\u1EA1o n\xEAn bi\u1EBFn s\u1ED1 k\u1ECBch t\xEDnh nh\u1EA5t c\u1EE7a c\u1EA3 v\xE1n \u0111\u1EA5u.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 6,
    maxCount: 1,
    nightOrder: 1
  },
  elder: {
    id: "elder",
    name: "Gi\xE0 l\xE0ng",
    englishName: "Elder",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "Ch\u1ECBu \u0111\u01B0\u1EE3c m\u1ED9t l\u1EA7n t\u1EA5n c\xF4ng c\u1EE7a Ma s\xF3i nh\u1EDD kinh nghi\u1EC7m tr\u01B0\u1EDDng t\u1ED3n.",
    abilityDesc: "L\u1EA7n \u0111\u1EA7u b\u1ECB S\xF3i c\u1EAFn kh\xF4ng \u0111\u01B0\u1EE3c b\u1EA3o v\u1EC7 s\u1EBD ch\u1EC9 m\u1EA5t l\u1EDBp khi\xEAn sinh m\u1EC7nh. V\u1EABn ch\u1EBFt ngay b\u1EDFi \u0111\u1ED9c ho\u1EB7c treo c\u1ED5.",
    triggerCondition: "N\u1EBFu b\u1ECB d\xE2n l\xE0ng treo c\u1ED5 (khi b\u1EADt lu\u1EADt ph\u1EA1t), c\xE1c vai tr\xF2 D\xE2n m\u1EA5t k\u1EF9 n\u0103ng \u0111\xEAm.",
    actionTiming: "Th\u1EE5 \u0111\u1ED9ng",
    usesLimit: "1 l\u1EA7n \u0111\u1EE1 \u0111\xF2n S\xF3i",
    validTargets: "Kh\xF4ng",
    failCondition: "B\u1ECB Ph\xF9 th\u1EE7y \u0111\u1ED9c ho\u1EB7c S\xE1t nh\xE2n h\u1EA1 v\u1EABn t\u1EED vong ngay.",
    interactions: "\u0110\u01B0\u1EE3c B\u1EA3o v\u1EC7/C\u1EE9u trong \u0111\xEAm S\xF3i c\u1EAFn th\xEC kh\xF4ng t\u1ED1n l\u1EDBp khi\xEAn.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "Kh\xE9o l\xE9o ch\u1EE9ng minh m\xECnh v\xF4 t\u1ED9i \u0111\u1EC3 tr\xE1nh b\u1ECB treo c\u1ED5 oan u\u1ED5ng.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1
  },
  little_girl: {
    id: "little_girl",
    name: "C\xF4 b\xE9",
    englishName: "Little Girl",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "C\xF3 th\u1EC3 l\xE9n h\xE9 m\u1EAFt nh\xECn \u0111\xE0n S\xF3i v\u1EDBi c\u01A1 h\u1ED9i v\xE0 r\u1EE7i ro r\xF5 r\xE0ng.",
    abilityDesc: "M\u1ED7i \u0111\xEAm ch\u1ECDn ng\u1EE7 y\xEAn ho\u1EB7c h\xE9 m\u1EAFt: 35% th\u1EA5y b\xF3ng 1 Ma s\xF3i ng\u1EABu nhi\xEAn, nh\u01B0ng k\xE8m 30% r\u1EE7i ro b\u1ECB S\xF3i b\u1EAFt g\u1EB7p v\xE0 c\u1EAFn g\u1EE5c.",
    triggerCondition: "Khi c\xF2n s\u1ED1ng v\xE0 c\xF2n \xEDt nh\u1EA5t 1 Ma s\xF3i.",
    actionTiming: "Ban \u0111\xEAm",
    usesLimit: "T\xF9y ch\u1ECDn m\u1ED7i \u0111\xEAm",
    validTargets: "Kh\xF4ng ch\u1ECDn m\u1EE5c ti\xEAu",
    failCondition: "N\u1EBFu b\u1ECB b\u1EAFt g\u1EB7p, \u0111\xF2n t\u1EA5n c\xF4ng S\xF3i s\u1EBD nh\u1EAFm th\xEAm v\xE0o C\xF4 b\xE9.",
    interactions: "B\u1EA3o v\u1EC7 ho\u1EB7c H\u1ED9 v\u1EC7 c\xF3 th\u1EC3 ch\u1EB7n \u0111\xF2n n\u1EBFu C\xF4 b\xE9 b\u1ECB b\u1EAFt g\u1EB7p.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "D\xF9ng khi ng\xF4i l\xE0ng \u0111ang b\u1EBF t\u1EAFc th\xF4ng tin.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 6,
    maxCount: 1,
    nightOrder: 7
  },
  defender: {
    id: "defender",
    name: "H\u1ED9 v\u1EC7",
    englishName: "Defender",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "D\u1EF1ng k\u1EBFt gi\u1EDBi th\xE9p b\u1EA3o v\u1EC7 m\u1ED9t \u0111\u1ED3ng \u0111\u1ED9i kh\u1ECFi c\u1EA3 S\xF3i l\u1EABn S\xE1t nh\xE2n.",
    abilityDesc: "Kh\xE1c v\u1EDBi B\u1EA3o v\u1EC7 th\u01B0\u1EDDng, k\u1EBFt gi\u1EDBi c\u1EE7a H\u1ED9 v\u1EC7 ch\u1EB7n \u0111\u01B0\u1EE3c c\u1EA3 r\u0103ng nanh S\xF3i, S\xF3i l\u1EDBn v\xE0 dao c\u1EE7a S\xE1t nh\xE2n h\xE0ng lo\u1EA1t.",
    triggerCondition: "Kh\xF4ng \u0111\u01B0\u1EE3c t\u1EF1 b\u1EA3o v\u1EC7 ch\xEDnh m\xECnh v\xE0 kh\xF4ng l\u1EB7p l\u1EA1i c\xF9ng m\u1ED9t m\u1EE5c ti\xEAu hai \u0111\xEAm li\xEAn ti\u1EBFp.",
    actionTiming: "Ban \u0111\xEAm",
    usesLimit: "1 l\u1EA7n / \u0111\xEAm",
    validTargets: "1 ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng kh\xE1c (kh\xE1c \u0111\xEAm tr\u01B0\u1EDBc)",
    failCondition: "V\u1EABn kh\xF4ng ch\u1EB7n \u0111\u01B0\u1EE3c b\xECnh \u0111\u1ED9c c\u1EE7a Ph\xF9 th\u1EE7y.",
    interactions: "Ho\xE0n h\u1EA3o khi v\xE1n \u0111\u1EA5u c\xF3 S\xE1t nh\xE2n h\xE0ng lo\u1EA1t.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "H\u1EE3p t\xE1c c\xF9ng Ti\xEAn tri ho\u1EB7c M\u1EE5c s\u01B0 \u0111\u1EC3 t\u1EA1o th\xE0nh l\xE1 ch\u1EAFn th\xE9p.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 12
  },
  priest: {
    id: "priest",
    name: "M\u1EE5c s\u01B0",
    englishName: "Priest",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "N\u1EAFm gi\u1EEF 1 b\xECnh N\u01B0\u1EDBc th\xE1nh d\xF9ng \u0111\u1EC3 thanh t\u1EA9y Ma s\xF3i.",
    abilityDesc: "Ch\u1ECDn 1 ng\u01B0\u1EDDi s\u1ED1ng \u0111\u1EC3 r\u1EA3y N\u01B0\u1EDBc th\xE1nh. N\u1EBFu l\xE0 Ma s\xF3i, k\u1EBB \u0111\xF3 g\u1EE5c ng\xE3 ngay l\u1EADp t\u1EE9c xuy\xEAn m\u1ECDi l\u1EDBp gi\xE1p; n\u1EBFu v\xF4 t\u1ED9i, b\xECnh n\u01B0\u1EDBc c\u1EA1n v\xE0 kh\xF4ng g\xE2y s\xE1t th\u01B0\u01A1ng.",
    triggerCondition: "D\xF9ng 1 l\u1EA7n duy nh\u1EA5t c\u1EA3 tr\u1EADn.",
    actionTiming: "Ban \u0111\xEAm",
    usesLimit: "1 l\u1EA7n to\xE0n tr\u1EADn",
    validTargets: "1 ng\u01B0\u1EDDi s\u1ED1ng kh\xE1c",
    failCondition: "N\u1EBFu d\xF9ng nh\u1EA7m l\xEAn ng\u01B0\u1EDDi v\xF4 t\u1ED9i, M\u1EE5c s\u01B0 m\u1EA5t N\u01B0\u1EDBc th\xE1nh v\xE0 nh\u1EADn th\xF4ng b\xE1o ri\xEAng.",
    interactions: "N\u01B0\u1EDBc th\xE1nh thanh t\u1EA9y \u0111\u01B0\u1EE3c c\u1EA3 S\xF3i nguy\u1EC1n \u0111\xE3 h\xF3a s\xF3i v\xE0 S\xF3i tr\u1EAFng.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "Ch\u1EDD \u0111\u1EBFn khi b\u1EA1n ch\u1EAFc ch\u1EAFn \u0111\u1EBFn 90% m\u1EDBi vung b\xECnh N\u01B0\u1EDBc th\xE1nh.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 13
  },
  medium: {
    id: "medium",
    name: "G\u1ECDi h\u1ED3n",
    englishName: "Medium",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "M\u1ED7i \u0111\xEAm tri\u1EC7u h\u1ED3i linh h\u1ED3n 1 ng\u01B0\u1EDDi \u0111\xE3 ch\u1EBFt \u0111\u1EC3 bi\u1EBFt th\xE2n ph\u1EADn S\xF3i.",
    abilityDesc: "H\u1EEFu \xEDch nh\u1EA5t khi lu\u1EADt kh\xF4ng l\u1ED9 vai tr\xF2 l\xFAc ch\u1EBFt: ki\u1EC3m tra m\u1ED9t ng\u01B0\u1EDDi \u0111\xE3 khu\u1EA5t xem h\u1ECD t\u1EEBng thu\u1ED9c phe S\xF3i hay kh\xF4ng.",
    triggerCondition: "Ch\u1EC9 g\u1ECDi khi c\xF3 \xEDt nh\u1EA5t 1 ng\u01B0\u1EDDi \u0111\xE3 ch\u1EBFt.",
    actionTiming: "Ban \u0111\xEAm",
    usesLimit: "1 l\u1EA7n / \u0111\xEAm",
    validTargets: "1 ng\u01B0\u1EDDi ch\u01A1i \u0111\xE3 ch\u1EBFt",
    failCondition: "Kh\xF4ng th\u1EC3 soi ng\u01B0\u1EDDi c\xF2n s\u1ED1ng.",
    interactions: "Nh\xECn th\u1EA5u c\u1EA3 S\xF3i \u0111\u1EA7u \u0111\xE0n, S\xF3i l\u1EDBn v\xE0 S\xF3i con.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "Gi\xFAp c\u1EA3 l\xE0ng bi\u1EBFt ch\u1EAFc li\u1EC7u ng\u01B0\u1EDDi v\u1EEBa b\u1ECB treo c\u1ED5 c\xF3 th\u1EF1c s\u1EF1 l\xE0 S\xF3i.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 15
  },
  detective: {
    id: "detective",
    name: "Th\xE1m t\u1EED",
    englishName: "Detective",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "So s\xE1nh 2 ng\u01B0\u1EDDi ch\u01A1i m\u1ED7i \u0111\xEAm \u0111\u1EC3 bi\u1EBFt h\u1ECD c\xF3 c\xF9ng phe hay kh\xF4ng.",
    abilityDesc: "Ch\u1ECDn 2 ng\u01B0\u1EDDi s\u1ED1ng kh\xE1c nhau; m\xE1y ch\u1EE7 tr\u1EA3 v\u1EC1 k\u1EBFt qu\u1EA3 b\xED m\u1EADt: C\xD9NG PHE ho\u1EB7c KH\xC1C PHE (ph\xE2n nh\xF3m D\xE2n / S\xF3i / Th\u1EE9 ba).",
    triggerCondition: "C\xF2n s\u1ED1ng v\xE0 c\xF3 \xEDt nh\u1EA5t 2 ng\u01B0\u1EDDi ch\u01A1i kh\xE1c.",
    actionTiming: "Ban \u0111\xEAm",
    usesLimit: "1 l\u1EA7n / \u0111\xEAm",
    validTargets: "2 ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng kh\xE1c nhau",
    failCondition: "Ch\u1EC9 tr\u1EA3 v\u1EC1 c\xF9ng/kh\xE1c phe, kh\xF4ng ti\u1EBFt l\u1ED9 t\xEAn vai tr\xF2 c\u1EE5 th\u1EC3.",
    interactions: "Gh\xE9p 1 ng\u01B0\u1EDDi \u0111\xE3 r\xF5 v\xF4 t\u1ED9i v\u1EDBi 1 nghi ph\u1EA1m s\u1EBD cho k\u1EBFt qu\u1EA3 c\u1EF1c k\u1EF3 gi\xE1 tr\u1ECB.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "L\u1EADp s\u01A1 \u0111\u1ED3 c\xE1c c\u1EB7p \u0111\xE3 ki\u1EC3m tra \u0111\u1EC3 nhanh ch\xF3ng khoanh v\xF9ng phe S\xF3i.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 16
  },
  moon_maiden: {
    id: "moon_maiden",
    name: "Nguy\u1EC7t n\u1EEF",
    englishName: "Moon Maiden",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "M\u1ED7i \u0111\xEAm ng\u1EE7 c\xF9ng m\u1ED9t ng\u01B0\u1EDDi \u0111\u1EC3 v\xF4 hi\u1EC7u h\xF3a k\u1EF9 n\u0103ng \u0111\xEAm c\u1EE7a h\u1ECD.",
    abilityDesc: "Ch\u1ECDn m\u1ED9t ng\u01B0\u1EDDi c\xF2n s\u1ED1ng kh\xE1c. Trong \u0111\xEAm \u0111\xF3, ng\u01B0\u1EDDi \u0111\u01B0\u1EE3c ch\u1ECDn kh\xF4ng th\u1EC3 th\u1EF1c hi\u1EC7n h\xE0nh \u0111\u1ED9ng k\u1EF9 n\u0103ng ban \u0111\xEAm.",
    triggerCondition: "C\xF2n s\u1ED1ng v\xE0 c\xF3 \xEDt nh\u1EA5t m\u1ED9t ng\u01B0\u1EDDi ch\u01A1i kh\xE1c.",
    actionTiming: "Ban \u0111\xEAm",
    usesLimit: "1 ng\u01B0\u1EDDi / \u0111\xEAm",
    validTargets: "1 ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng kh\xE1c",
    failCondition: "Kh\xF4ng th\u1EC3 ch\u1ECDn ch\xEDnh m\xECnh; kh\xF4ng c\xF3 hi\u1EC7u l\u1EF1c n\u1EBFu ng\u01B0\u1EDDi ch\u01A1i \u0111\xE3 ch\u1EBFt tr\u01B0\u1EDBc khi l\u01B0\u1EE3t k\u1EF9 n\u0103ng di\u1EC5n ra.",
    interactions: "K\u1EF9 n\u0103ng c\u1EE7a m\u1EE5c ti\xEAu b\u1ECB v\xF4 hi\u1EC7u h\xF3a nh\u01B0ng s\u1ED1 ph\u1EADn, c\u1EB7p \u0111\xF4i ho\u1EB7c khi\xEAn th\u1EE5 \u0111\u1ED9ng kh\xF4ng b\u1ECB thay \u0111\u1ED5i.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "\u01AFu ti\xEAn ng\u1EE7 c\xF9ng vai tr\xF2 S\xF3i ho\u1EB7c vai tr\xF2 th\xF4ng tin m\u1EA1nh \u0111\u1EC3 ch\u1EB7n \u0111\xF2n quy\u1EBFt \u0111\u1ECBnh.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 3
  },
  jailer: {
    id: "jailer",
    name: "K\u1EBB c\u1EA7m t\xF9",
    englishName: "Jailer",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n l\xE0ng",
    shortDesc: "C\u1EA7m t\xF9 m\u1ED9t ng\u01B0\u1EDDi m\u1ED7i \u0111\xEAm \u0111\u1EC3 tra h\u1ECFi v\xE0 c\xF3 th\u1EC3 b\u1EAFn m\u1ED9t l\u1EA7n.",
    abilityDesc: "Ch\u1ECDn m\u1ED9t ng\u01B0\u1EDDi c\xF2n s\u1ED1ng \u0111\u1EC3 c\u1EA7m t\xF9 trong \u0111\xEAm. M\u1ED9t l\u1EA7n duy nh\u1EA5t trong tr\u1EADn, b\u1EA1n c\xF3 th\u1EC3 d\xF9ng k\u1EBFt qu\u1EA3 tra h\u1ECFi \u0111\u1EC3 b\u1EAFn h\u1EA1 m\u1EE5c ti\xEAu.",
    triggerCondition: "C\xF2n s\u1ED1ng v\xE0 c\xF3 \xEDt nh\u1EA5t m\u1ED9t ng\u01B0\u1EDDi ch\u01A1i kh\xE1c.",
    actionTiming: "Ban \u0111\xEAm",
    usesLimit: "C\u1EA7m t\xF9 m\u1ED7i \u0111\xEAm \xB7 B\u1EAFn t\u1ED1i \u0111a 1 l\u1EA7n c\u1EA3 tr\u1EADn",
    validTargets: "1 ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng kh\xE1c",
    failCondition: "Kh\xF4ng th\u1EC3 b\u1EAFn l\u1EA1i sau khi \u0111\xE3 d\xF9ng; m\u1EE5c ti\xEAu b\u1ECB H\u1ED9 v\u1EC7 ch\u1EB7n s\u1EBD s\u1ED1ng s\xF3t.",
    interactions: "Ph\xE1t s\xFAng c\u1EE7a K\u1EBB c\u1EA7m t\xF9 b\u1ECB H\u1ED9 v\u1EC7 ch\u1EB7n.",
    winCondition: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng.",
    usageTip: "Tra h\u1ECFi vai tr\xF2 \u0111\xE1ng ng\u1EDD tr\u01B0\u1EDBc khi d\xF9ng ph\xE1t s\xFAng duy nh\u1EA5t.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 6
  },
  // ===== WEREWOLF (7) =====
  werewolf: {
    id: "werewolf",
    name: "Ma s\xF3i",
    englishName: "Werewolf",
    faction: "WOLF",
    factionLabel: "Phe Ma s\xF3i",
    shortDesc: "S\u0103n m\u1ED3i c\xF9ng \u0111\xE0n S\xF3i m\u1ED7i \u0111\xEAm v\xE0 ng\u1EE5y trang ban ng\xE0y.",
    abilityDesc: "Th\u1EE9c d\u1EADy trong k\xEAnh ri\xEAng c\u1EE7a S\xF3i m\u1ED7i \u0111\xEAm \u0111\u1EC3 th\u1ED1ng nh\u1EA5t 1 n\u1EA1n nh\xE2n.",
    triggerCondition: "M\u1ED7i \u0111\xEAm khi c\xF2n s\u1ED1ng.",
    actionTiming: "Ban \u0111\xEAm",
    usesLimit: "1 bi\u1EC3u quy\u1EBFt / \u0111\xEAm",
    validTargets: "Ng\u01B0\u1EDDi ch\u01A1i kh\xF4ng thu\u1ED9c \u0111\xE0n S\xF3i",
    failCondition: "B\u1ECB ch\u1EB7n n\u1EBFu m\u1EE5c ti\xEAu \u0111\u01B0\u1EE3c B\u1EA3o v\u1EC7, H\u1ED9 v\u1EC7 ho\u1EB7c Ph\xF9 th\u1EE7y c\u1EE9u.",
    interactions: "C\u1EAFn S\xF3i nguy\u1EC1n s\u1EBD bi\u1EBFn ng\u01B0\u1EDDi \u0111\xF3 th\xE0nh Ma s\xF3i m\u1EDBi thay v\xEC gi\u1EBFt.",
    winCondition: "S\u1ED1 S\xF3i c\xF3 nanh \u2265 s\u1ED1 ng\u01B0\u1EDDi c\xF2n l\u1EA1i (kh\xF4ng c\xF3 S\xE1t nh\xE2n / C\u1EB7p \u0111\xF4i c\u1EA3n).",
    usageTip: "Ph\u1ED1i h\u1EE3p nh\u1ECBp nh\xE0ng nh\u01B0ng tr\xE1nh b\xEAnh v\u1EF1c \u0111\u1ED3ng b\u1ECDn qu\xE1 l\u1ED9 li\u1EC5u.",
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 4,
    maxCount: 5,
    nightOrder: 4
  },
  alpha_wolf: {
    id: "alpha_wolf",
    name: "S\xF3i \u0111\u1EA7u \u0111\xE0n",
    englishName: "Alpha Wolf",
    faction: "WOLF",
    factionLabel: "Phe Ma s\xF3i",
    shortDesc: "M\u1ED9t l\u1EA7n duy nh\u1EA5t trong tr\u1EADn c\xF3 th\u1EC3 l\xE2y nhi\u1EC5m n\u1EA1n nh\xE2n th\xE0nh Ma s\xF3i.",
    abilityDesc: "S\u0103n c\xF9ng \u0111\xE0n m\u1ED7i \u0111\xEAm. C\xF3 quy\u1EC1n k\xEDch ho\u1EA1t L\xE2y nhi\u1EC5m l\xEAn n\u1EA1n nh\xE2n ch\xEDnh c\u1EE7a S\xF3i \u0111\u1EC3 bi\u1EBFn ng\u01B0\u1EDDi \u0111\xF3 th\xE0nh Ma s\xF3i m\u1EDBi thay v\xEC h\u1EA1 s\xE1t.",
    triggerCondition: "D\xF9ng t\u1ED1i \u0111a 1 l\u1EA7n to\xE0n tr\u1EADn sau l\u01B0\u1EE3t \u0111\xE0n S\xF3i.",
    actionTiming: "Ban \u0111\xEAm (sau S\xF3i)",
    usesLimit: "1 l\u1EA7n l\xE2y nhi\u1EC5m to\xE0n tr\u1EADn",
    validTargets: "N\u1EA1n nh\xE2n S\xF3i \u0111\xEAm \u0111\xF3 (n\u1EBFu ch\u01B0a b\u1ECB B\u1EA3o v\u1EC7)",
    failCondition: "Kh\xF4ng l\xE2y nhi\u1EC5m \u0111\u01B0\u1EE3c n\u1EBFu n\u1EA1n nh\xE2n \u0111\xE3 \u0111\u01B0\u1EE3c Ph\xF9 th\u1EE7y c\u1EE9u ho\u1EB7c tr\xFAng \u0111\u1ED9c.",
    interactions: "Ng\u01B0\u1EDDi b\u1ECB l\xE2y nhi\u1EC5m gi\u1EEF b\xED m\u1EADt phe m\u1EDBi v\xE0 th\u1EE9c d\u1EADy c\xF9ng \u0111\xE0n S\xF3i t\u1EEB \u0111\xEAm sau.",
    winCondition: "Phe Ma s\xF3i chi\u1EBFn th\u1EAFng.",
    usageTip: "L\xE2y nhi\u1EC5m v\xE0o vai tr\xF2 c\xF3 uy t\xEDn cao trong l\xE0ng \u0111\u1EC3 ph\xE1 v\u1EE1 to\xE0n b\u1ED9 ni\u1EC1m tin c\u1EE7a phe D\xE2n.",
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 5
  },
  white_wolf: {
    id: "white_wolf",
    name: "S\xF3i tr\u1EAFng",
    englishName: "White Wolf",
    faction: "SOLO",
    factionLabel: "Phe Th\u1EE9 ba",
    shortDesc: "S\u0103n c\xF9ng b\u1EA7y S\xF3i nh\u01B0ng \u0111\xEAm ch\u1EB5n c\xF3 th\u1EC3 ph\u1EA3n b\u1ED9i c\u1EAFn m\u1ED9t S\xF3i kh\xE1c.",
    abilityDesc: "Tham gia bi\u1EC3u quy\u1EBFt S\xF3i m\u1ED7i \u0111\xEAm. V\xE0o \u0111\xEAm ch\u1EB5n (2, 4, 6...), c\xF3 th\u1EC3 h\u1EA1 g\u1EE5c 1 th\xE0nh vi\xEAn kh\xE1c trong \u0111\xE0n S\xF3i.",
    triggerCondition: "Ch\u1EC9 \u0111\xEAm ch\u1EB5n v\xE0 c\xF2n \xEDt nh\u1EA5t 1 S\xF3i kh\xE1c s\u1ED1ng.",
    actionTiming: "Ban \u0111\xEAm (l\u01B0\u1EE3t S\xF3i & \u0111\xEAm ch\u1EB5n)",
    usesLimit: "1 l\u1EA7n m\u1ED7i \u0111\xEAm ch\u1EB5n",
    validTargets: "1 Ma s\xF3i kh\xE1c c\xF2n s\u1ED1ng",
    failCondition: "C\xF3 th\u1EC3 b\u1ECB ch\u1EB7n b\u1EDFi B\u1EA3o v\u1EC7 / H\u1ED9 v\u1EC7.",
    interactions: "Ph\u1EA3i lo\u1EA1i s\u1EA1ch c\u1EA3 \u0111\xE0n S\xF3i l\u1EABn phe D\xE2n \u0111\u1EC3 \u0111\u1ED9c chi\u1EBFm chi\u1EBFn th\u1EAFng.",
    winCondition: "Tr\u1EDF th\xE0nh ng\u01B0\u1EDDi duy nh\u1EA5t c\xF2n s\u1ED1ng s\xF3t.",
    usageTip: "\u0110\u1EE3i phe D\xE2n y\u1EBFu \u0111i r\u1ED3i m\u1EDBi thanh tr\u1EEBng \u0111\u1ED3ng lo\u1EA1i.",
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 8
  },
  wolf_cub: {
    id: "wolf_cub",
    name: "S\xF3i con",
    englishName: "Wolf Cub",
    faction: "WOLF",
    factionLabel: "Phe Ma s\xF3i",
    shortDesc: "Khi ch\u1EBFt s\u1EBD ch\u1ECDc gi\u1EADn \u0111\xE0n S\xF3i, cho ph\xE9p c\u1EAFn 2 ng\u01B0\u1EDDi \u0111\xEAm sau.",
    abilityDesc: "H\xE0nh \u0111\u1ED9ng gi\u1ED1ng Ma s\xF3i th\u01B0\u1EDDng. Khi ch\u1EBFt (\u0111\xEAm hay ng\xE0y), c\u01A1n th\u1ECBnh n\u1ED9 gi\xFAp \u0111\xE0n S\xF3i s\u0103n 2 m\u1EE5c ti\xEAu v\xE0o \u0111\xEAm k\u1EBF ti\u1EBFp.",
    triggerCondition: "K\xEDch ho\u1EA1t 1 l\u1EA7n khi S\xF3i con ch\u1EBFt.",
    actionTiming: "Ban \u0111\xEAm & Khi ch\u1EBFt",
    usesLimit: "N\u1ED9i t\u1EA1i 1 l\u1EA7n",
    validTargets: "Ng\u01B0\u1EDDi kh\xF4ng thu\u1ED9c \u0111\xE0n S\xF3i",
    failCondition: "Kh\xF4ng c\u1ED9ng d\u1ED3n qu\xE1 2 n\u1EA1n nh\xE2n.",
    interactions: "C\u1EF1c k\u1EF3 nguy hi\u1EC3m khi k\u1EBFt h\u1EE3p v\u1EDBi S\xF3i l\u1EDBn x\u1EA5u xa.",
    winCondition: "Phe Ma s\xF3i chi\u1EBFn th\u1EAFng.",
    usageTip: "\u0110\xF4i khi s\u1EF1 hy sinh \u0111\xFAng l\xFAc gi\xFAp b\u1EA7y S\xF3i l\u1EADt ng\u01B0\u1EE3c ho\xE0n to\xE0n th\u1EBF tr\u1EADn.",
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 4
  },
  big_bad_wolf: {
    id: "big_bad_wolf",
    name: "S\xF3i l\u1EDBn x\u1EA5u xa",
    englishName: "Big Bad Wolf",
    faction: "WOLF",
    factionLabel: "Phe Ma s\xF3i",
    shortDesc: "Khi ch\u01B0a c\xF3 Ma s\xF3i n\xE0o b\u1ECB ch\u1EBFt, \u0111\u01B0\u1EE3c c\u1EAFn th\xEAm 1 n\u1EA1n nh\xE2n ri\xEAng m\u1ED7i \u0111\xEAm.",
    abilityDesc: "S\u0103n c\xF9ng \u0111\xE0n S\xF3i v\xE0 c\xF3 th\xEAm 1 l\u01B0\u1EE3t c\u1EAFn \u0111\u1ED9c l\u1EADp m\u1ED7i \u0111\xEAm mi\u1EC5n l\xE0 ch\u01B0a c\xF3 th\xE0nh vi\xEAn b\u1EA7y S\xF3i n\xE0o ng\xE3 xu\u1ED1ng.",
    triggerCondition: "T\u1EA5t c\u1EA3 th\xE0nh vi\xEAn b\u1EA7y S\xF3i g\u1ED1c v\u1EABn \u0111ang c\xF2n s\u1ED1ng.",
    actionTiming: "Ban \u0111\xEAm (sau \u0111\xE0n S\xF3i)",
    usesLimit: "1 l\u1EA7n / \u0111\xEAm (khi ch\u01B0a m\u1EA5t S\xF3i)",
    validTargets: "1 ng\u01B0\u1EDDi ch\u01A1i kh\xF4ng thu\u1ED9c \u0111\xE0n S\xF3i",
    failCondition: "M\u1EA5t k\u1EF9 n\u0103ng c\u1EAFn th\xEAm ngay khi c\xF3 1 S\xF3i b\u1EA5t k\u1EF3 t\u1EED vong.",
    interactions: "\u0110\xF2n c\u1EAFn ri\xEAng v\u1EABn b\u1ECB ch\u1EB7n b\u1EDFi B\u1EA3o v\u1EC7 / H\u1ED9 v\u1EC7.",
    winCondition: "Phe Ma s\xF3i chi\u1EBFn th\u1EAFng.",
    usageTip: "T\u1EA1o \xE1p l\u1EF1c t\u1ED1i \u0111a trong 2 \u0111\xEAm \u0111\u1EA7u tr\u01B0\u1EDBc khi d\xE2n l\xE0ng k\u1ECBp ph\u1EA3n c\xF4ng.",
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 9,
    maxCount: 1,
    nightOrder: 6
  },
  cursed_wolf: {
    id: "cursed_wolf",
    name: "S\xF3i nguy\u1EC1n",
    englishName: "Cursed Wolf",
    faction: "VILLAGE",
    factionLabel: "Phe D\xE2n (c\xF3 th\u1EC3 bi\u1EBFn \u0111\u1ED5i)",
    shortDesc: "Kh\u1EDFi \u0111\u1EA7u nh\u01B0 D\xE2n l\xE0ng; n\u1EBFu b\u1ECB S\xF3i c\u1EAFn s\u1EBD h\xF3a th\xE0nh Ma s\xF3i thay v\xEC ch\u1EBFt.",
    abilityDesc: "Ban \u0111\u1EA7u \u0111\u1EE9ng v\u1EC1 phe D\xE2n v\xE0 Ti\xEAn tri soi ra V\xF4 t\u1ED9i. N\u1EBFu tr\u1EDF th\xE0nh m\u1EE5c ti\xEAu kh\xF4ng \u0111\u01B0\u1EE3c b\u1EA3o v\u1EC7 c\u1EE7a \u0111\xE0n S\xF3i, l\u1EDDi nguy\u1EC1n th\u1EE9c t\u1EC9nh v\xE0 bi\u1EBFn b\u1EA1n th\xE0nh Ma s\xF3i th\u1EF1c th\u1EE5.",
    triggerCondition: "B\u1ECB S\xF3i c\u1EAFn m\xE0 kh\xF4ng c\xF3 khi\xEAn b\u1EA3o v\u1EC7.",
    actionTiming: "Th\u1EE5 \u0111\u1ED9ng",
    usesLimit: "Bi\u1EBFn \u0111\u1ED5i 1 l\u1EA7n duy nh\u1EA5t",
    validTargets: "Kh\xF4ng",
    failCondition: "V\u1EABn ch\u1EBFt b\xECnh th\u01B0\u1EDDng n\u1EBFu b\u1ECB treo c\u1ED5, \u0111\u1EA7u \u0111\u1ED9c ho\u1EB7c S\xE1t nh\xE2n h\u1EA1.",
    interactions: "Sau khi h\xF3a S\xF3i, Ti\xEAn tri s\u1EBD soi th\u1EA5y l\xE0 Ma s\xF3i v\xE0 b\u1EA1n gia nh\u1EADp k\xEAnh S\xF3i.",
    winCondition: "Theo phe hi\u1EC7n t\u1EA1i (D\xE2n tr\u01B0\u1EDBc khi h\xF3a, S\xF3i sau khi h\xF3a).",
    usageTip: "N\u1EBFu ch\u01B0a bi\u1EBFn h\xECnh h\xE3y ch\u01A1i h\u1EBFt m\xECnh cho phe D\xE2n!",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 8,
    maxCount: 1
  },
  lone_wolf: {
    id: "lone_wolf",
    name: "S\xF3i c\xF4 \u0111\u1ED9c",
    englishName: "Lone Wolf",
    faction: "WOLF",
    factionLabel: "Phe Ma s\xF3i (\u0111\u1ED9c l\u1EADp)",
    shortDesc: "S\u0103n c\xF9ng b\u1EA7y S\xF3i nh\u01B0ng ch\u1EC9 th\u1EAFng khi m\xECnh b\u1EA1n l\xE0 Ma s\xF3i cu\u1ED1i c\xF9ng s\u1ED1ng s\xF3t.",
    abilityDesc: "Ho\u1EA1t \u0111\u1ED9ng trong k\xEAnh \u0111\xE0n S\xF3i nh\u01B0ng \u0111\xF2i h\u1ECFi to\xE0n b\u1ED9 c\xE1c con S\xF3i kh\xE1c ph\u1EA3i ng\xE3 xu\u1ED1ng khi phe S\xF3i th\u1EAFng th\xEC m\u1EDBi \u0111\u01B0\u1EE3c t\xEDnh chi\u1EBFn th\u1EAFng.",
    triggerCondition: "Khi phe S\xF3i chi\u1EBFn th\u1EAFng.",
    actionTiming: "Ban \u0111\xEAm (c\xF9ng S\xF3i)",
    usesLimit: "1 bi\u1EC3u quy\u1EBFt / \u0111\xEAm",
    validTargets: "Ng\u01B0\u1EDDi ch\u01A1i kh\xF4ng thu\u1ED9c \u0111\xE0n S\xF3i",
    failCondition: "N\u1EBFu c\xF2n \u0111\u1ED3ng b\u1ECDn S\xF3i kh\xE1c s\u1ED1ng l\xFAc k\u1EBFt tr\u1EADn, S\xF3i c\xF4 \u0111\u1ED9c thua.",
    interactions: "C\xF3 th\u1EC3 kh\xE9o l\xE9o d\u1EABn d\u1EAFt d\xE2n l\xE0ng treo c\u1ED5 \u0111\u1ED3ng \u0111\u1ED9i \u0111\u1EC3 \u0111\u1ED9c h\u01B0\u1EDFng chi\u1EBFn th\u1EAFng.",
    winCondition: "Phe S\xF3i th\u1EAFng v\xE0 ch\u1EC9 duy nh\u1EA5t S\xF3i c\xF4 \u0111\u1ED9c c\xF2n s\u1ED1ng trong b\u1EA7y.",
    usageTip: "Ng\u1EE5y trang ho\xE0n h\u1EA3o \u0111\u1EC3 t\u1ED3n t\u1EA1i \u0111\u1EBFn cu\u1ED1i v\xE1n.",
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 4
  },
  // ===== THIRD PARTY (5) =====
  tanner: {
    id: "tanner",
    name: "Ch\xE1n \u0111\u1EDDi",
    englishName: "Jester / Tanner",
    faction: "SOLO",
    factionLabel: "Phe Th\u1EE9 ba",
    shortDesc: "Ch\u1EC9 khao kh\xE1t b\u1ECB d\xE2n l\xE0ng \u0111\u01B0a l\xEAn gi\xE1 treo c\u1ED5.",
    abilityDesc: "Kh\xF4ng c\xF3 k\u1EF9 n\u0103ng ban \u0111\xEAm. N\u1EBFu b\u1ECB bi\u1EC3u quy\u1EBFt treo c\u1ED5 v\xE0o ban ng\xE0y, Ch\xE1n \u0111\u1EDDi chi\u1EBFn th\u1EAFng ngay l\u1EADp t\u1EE9c.",
    triggerCondition: "Ch\u1EBFt b\u1EDFi VILLAGE_LYNCH.",
    actionTiming: "Ban ng\xE0y (b\u1ECF phi\u1EBFu)",
    usesLimit: "N\u1ED9i t\u1EA1i",
    validTargets: "Kh\xF4ng",
    failCondition: "B\u1ECB S\xF3i c\u1EAFn, \u0111\u1EA7u \u0111\u1ED9c ho\u1EB7c b\u1EAFn s\u1EBD kh\xF4ng t\xEDnh th\u1EAFng.",
    interactions: "\u01AFu ti\xEAn chi\u1EBFn th\u1EAFng cao nh\u1EA5t (s\u1ED1 1).",
    winCondition: "B\u1ECB d\xE2n l\xE0ng treo c\u1ED5.",
    usageTip: "Gieo nghi ng\u1EDD v\u1EEBa \u0111\u1EE7 kh\xE9o l\xE9o \u0111\u1EC3 d\xE2n l\xE0ng kh\xF4ng b\u1ECF qua b\u1EA1n nh\u01B0ng S\xF3i c\u0169ng kh\xF4ng mu\u1ED1n c\u1EAFn.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 6,
    maxCount: 1
  },
  serial_killer: {
    id: "serial_killer",
    name: "S\xE1t nh\xE2n h\xE0ng lo\u1EA1t",
    englishName: "Serial Killer",
    faction: "SOLO",
    factionLabel: "Phe Th\u1EE9 ba",
    shortDesc: "M\u1ED7i \u0111\xEAm t\u1EF1 tay s\xE1t h\u1EA1i 1 ng\u01B0\u1EDDi ch\u01A1i, l\u01B0\u1EE1i dao xuy\xEAn qua khi\xEAn B\u1EA3o v\u1EC7 th\u01B0\u1EDDng.",
    abilityDesc: "\u0110\u1ED9c l\u1EADp s\u0103n m\u1ED3i m\u1ED7i \u0111\xEAm. Ch\u1ED1ng l\u1EA1i c\u1EA3 S\xF3i l\u1EABn D\xE2n \u0111\u1EC3 tr\u1EDF th\xE0nh ng\u01B0\u1EDDi s\u1ED1ng s\xF3t duy nh\u1EA5t. B\u1EA3o v\u1EC7 th\u01B0\u1EDDng kh\xF4ng c\u1EA3n n\u1ED5i, ch\u1EC9 H\u1ED9 v\u1EC7 ho\u1EB7c Ph\xF9 th\u1EE7y c\u1EE9u m\u1EDBi \u0111\u1EE1 \u0111\u01B0\u1EE3c.",
    triggerCondition: "M\u1ED7i \u0111\xEAm khi c\xF2n s\u1ED1ng.",
    actionTiming: "Ban \u0111\xEAm",
    usesLimit: "1 n\u1EA1n nh\xE2n / \u0111\xEAm",
    validTargets: "1 ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng kh\xE1c",
    failCondition: "B\u1ECB H\u1ED9 v\u1EC7 ho\u1EB7c N\u01B0\u1EDBc th\xE1nh M\u1EE5c s\u01B0 ng\u0103n ch\u1EB7n / thanh t\u1EA9y.",
    interactions: "Ti\xEAn tri soi ra Kh\xF4ng ph\u1EA3i S\xF3i, khi\u1EBFn S\xE1t nh\xE2n d\u1EC5 ng\u1EE5y trang h\u01A1n b\u1EA7y S\xF3i.",
    winCondition: "Tr\u1EDF th\xE0nh k\u1EBB s\u1ED1ng s\xF3t cu\u1ED1i c\xF9ng (ho\u1EB7c c\xF9ng C\u1EB7p \u0111\xF4i).",
    usageTip: "Gi\u1EEF nh\u1ECBp h\u1EA1 c\u1EA3 D\xE2n l\u1EABn S\xF3i \u0111\u1EC3 hai phe t\u1EF1 ti\xEAu di\u1EC7t l\u1EABn nhau.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 9
  },
  piper: {
    id: "piper",
    name: "Ng\u01B0\u1EDDi th\u1ED5i s\xE1o",
    englishName: "Piper",
    faction: "SOLO",
    factionLabel: "Phe Th\u1EE9 ba",
    shortDesc: "M\u1ED7i \u0111\xEAm th\xF4i mi\xEAn 2 ng\u01B0\u1EDDi; th\u1EAFng ngay khi t\u1EA5t c\u1EA3 ng\u01B0\u1EDDi s\u1ED1ng \u0111\u1EC1u b\u1ECB m\xEA ho\u1EB7c.",
    abilityDesc: "M\u1ED7i \u0111\xEAm ch\u1ECDn t\u1ED1i \u0111a 2 ng\u01B0\u1EDDi ch\u01A1i ch\u01B0a b\u1ECB th\xF4i mi\xEAn. Khi kh\xF4ng c\xF2n ai c\xF2n s\u1ED1ng (ngo\xE0i b\u1EA3n th\xE2n) t\u1EC9nh t\xE1o, Ng\u01B0\u1EDDi th\u1ED5i s\xE1o chi\u1EBFn th\u1EAFng t\u1EE9c th\xEC.",
    triggerCondition: "M\u1ED7i \u0111\xEAm khi c\xF2n s\u1ED1ng.",
    actionTiming: "Ban \u0111\xEAm",
    usesLimit: "2 m\u1EE5c ti\xEAu / \u0111\xEAm",
    validTargets: "2 ng\u01B0\u1EDDi s\u1ED1ng kh\xE1c nhau",
    failCondition: "B\u1ECB treo c\u1ED5 ho\u1EB7c S\xF3i c\u1EAFn tr\u01B0\u1EDBc khi th\xF4i mi\xEAn xong.",
    interactions: "C\u1EA9n th\u1EADn v\xEC ng\u01B0\u1EDDi \u0111\xE3 b\u1ECB m\xEA ho\u1EB7c kh\xF4ng \u0111\u01B0\u1EE3c b\u1EA3o v\u1EC7 kh\u1ECFi S\xF3i.",
    winCondition: "To\xE0n b\u1ED9 ng\u01B0\u1EDDi s\u1ED1ng kh\xE1c \u0111\u1EC1u \u0111\xE3 b\u1ECB th\xF4i mi\xEAn.",
    usageTip: "\u01AFu ti\xEAn th\xF4i mi\xEAn nh\u1EEFng ng\u01B0\u1EDDi kh\xF3 ch\u1EBFt tr\u01B0\u1EDBc \u0111\u1EC3 s\u1EDBm \u0111\u1EA1t \u0111i\u1EC1u ki\u1EC7n th\u1EAFng.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 10
  },
  wild_child: {
    id: "wild_child",
    name: "\u0110\u1EE9a tr\u1EBB hoang d\xE3",
    englishName: "Wild Child",
    faction: "SOLO",
    factionLabel: "Phe Th\u1EE9 ba (bi\u1EBFn \u0111\u1ED5i)",
    shortDesc: "\u0110\xEAm 1 ch\u1ECDn 1 h\xECnh m\u1EABu; n\u1EBFu ng\u01B0\u1EDDi \u0111\xF3 ch\u1EBFt, b\u1EA1n bi\u1EBFn th\xE0nh Ma s\xF3i.",
    abilityDesc: "B\u1EAFt \u0111\u1EA7u theo phe D\xE2n l\xE0ng. N\u1EBFu H\xECnh m\u1EABu b\u1EA1n ch\u1ECDn trong \u0110\xEAm 1 ng\xE3 xu\u1ED1ng, b\u1EA1n l\u1EADp t\u1EE9c bi\u1EBFn th\xE0nh Ma s\xF3i v\xE0 gia nh\u1EADp \u0111\xE0n S\xF3i.",
    triggerCondition: "Ch\u1ECDn h\xECnh m\u1EABu \u0110\xEAm 1.",
    actionTiming: "\u0110\xEAm 1",
    usesLimit: "Ch\u1ECDn 1 l\u1EA7n duy nh\u1EA5t",
    validTargets: "1 ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng kh\xE1c",
    failCondition: "N\u1EBFu h\xECnh m\u1EABu s\u1ED1ng \u0111\u1EBFn cu\u1ED1i tr\u1EADn, b\u1EA1n th\u1EAFng c\xF9ng phe D\xE2n.",
    interactions: "Sau khi h\xF3a S\xF3i s\u1EBD xu\u1EA5t hi\u1EC7n trong k\xEAnh \u0111\xE0n S\xF3i.",
    winCondition: "Phe D\xE2n (khi h\xECnh m\u1EABu s\u1ED1ng) ho\u1EB7c phe S\xF3i (khi h\xECnh m\u1EABu ch\u1EBFt).",
    usageTip: "Ch\u1ECDn ng\u01B0\u1EDDi d\u1EC5 th\xE0nh m\u1EE5c ti\xEAu n\u1EBFu mu\u1ED1n h\xF3a S\xF3i, ho\u1EB7c ng\u01B0\u1EDDi c\u1EA9n tr\u1ECDng n\u1EBFu mu\u1ED1n theo D\xE2n.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 2
  },
  doppelganger: {
    id: "doppelganger",
    name: "K\u1EBB song tr\xF9ng",
    englishName: "Doppelganger",
    faction: "SOLO",
    factionLabel: "Phe Th\u1EE9 ba (sao ch\xE9p)",
    shortDesc: "\u0110\xEAm 1 ch\u1ECDn 1 ng\u01B0\u1EDDi \u0111\u1EC3 sao ch\xE9p; khi ng\u01B0\u1EDDi \u0111\xF3 ch\u1EBFt, b\u1EA1n k\u1EBF th\u1EEBa nguy\xEAn v\u1EB9n vai tr\xF2 c\u1EE7a h\u1ECD.",
    abilityDesc: "B\xED m\u1EADt g\u1EAFn s\u1ED1 ph\u1EADn v\u1EDBi m\u1ED9t ng\u01B0\u1EDDi ch\u01A1i v\xE0o \u0110\xEAm 1. Ngay khi ng\u01B0\u1EDDi \u0111\xF3 r\u1EDDi tr\u1EADn \u0111\u1EA5u, K\u1EBB song tr\xF9ng th\u1EEBa h\u01B0\u1EDFng \u0111\xFAng vai tr\xF2 v\xE0 phe c\u1EE7a m\u1EE5c ti\xEAu.",
    triggerCondition: "Ch\u1ECDn b\u1EA3n sao \u0110\xEAm 1.",
    actionTiming: "\u0110\xEAm 1",
    usesLimit: "Ch\u1ECDn 1 l\u1EA7n duy nh\u1EA5t",
    validTargets: "1 ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng kh\xE1c",
    failCondition: "N\u1EBFu b\u1EA3n sao s\u1ED1ng \u0111\u1EBFn h\u1EBFt tr\u1EADn, b\u1EA1n t\xEDnh phe D\xE2n l\xE0ng.",
    interactions: "C\xF3 th\u1EC3 k\u1EBF th\u1EEBa c\u1EA3 Ti\xEAn tri, Ph\xF9 th\u1EE7y, S\xF3i hay Th\u1EE3 s\u0103n.",
    winCondition: "Theo vai tr\xF2 k\u1EBF th\u1EEBa \u0111\u01B0\u1EE3c.",
    usageTip: "Quan s\xE1t k\u1EF9 b\u1EA3n sao c\u1EE7a b\u1EA1n \u0111\u1EC3 chu\u1EA9n b\u1ECB \u0111\xF3ng vai ngay khi h\u1ECD g\u1EE5c ng\xE3.",
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 3
  }
};
var AVATAR_PRESETS = [
  { id: "crow", label: "Qu\u1EA1 \u0111en", motif: "crow", primaryHex: "#1D2233", accentHex: "#7564D8" },
  { id: "lantern", label: "\u0110\xE8n l\u1ED3ng", motif: "lantern", primaryHex: "#2A221C", accentHex: "#D9B66F" },
  { id: "moon", label: "Tr\u0103ng khuy\u1EBFt", motif: "moon", primaryHex: "#182136", accentHex: "#C7CEEA" },
  { id: "rose", label: "H\u1ED3ng huy\u1EBFt", motif: "rose", primaryHex: "#2A1821", accentHex: "#B83D4B" },
  { id: "stag", label: "H\u01B0\u01A1u c\u1ED5", motif: "stag", primaryHex: "#1C2420", accentHex: "#D9B66F" },
  { id: "chalice", label: "Ch\xE9n b\u1EA1c", motif: "chalice", primaryHex: "#211C2D", accentHex: "#A78BFA" },
  { id: "owl", label: "C\xFA \u0111\xEAm", motif: "owl", primaryHex: "#1B2330", accentHex: "#E0C07C" },
  { id: "key", label: "Ch\xECa s\u1EAFt", motif: "key", primaryHex: "#232026", accentHex: "#B8A07E" },
  { id: "quill", label: "L\xF4ng v\u0169", motif: "quill", primaryHex: "#1B1F2E", accentHex: "#8E7CE6" },
  { id: "dagger", label: "Dao g\u0103m", motif: "dagger", primaryHex: "#291B1E", accentHex: "#C94D5C" },
  { id: "bell", label: "Chu\xF4ng c\u1ED5", motif: "bell", primaryHex: "#242019", accentHex: "#D9B66F" },
  { id: "moth", label: "Ng\xE0i \u0111\xEAm", motif: "moth", primaryHex: "#1D1A2C", accentHex: "#9C8BF0" }
];
function buildEmptyRoleCounts() {
  return ROLE_IDS.reduce(
    (acc, id) => {
      acc[id] = 0;
      return acc;
    },
    {}
  );
}
var DEFAULT_RULE_CONFIG = {
  roomName: "Ng\xF4i l\xE0ng S\u01B0\u01A1ng M\xF9",
  isPublic: true,
  minPlayers: 4,
  maxPlayers: 16,
  roles: {
    ...buildEmptyRoleCounts(),
    villager: 2,
    seer: 1,
    guard: 1,
    witch: 1,
    werewolf: 1
  },
  discussionDuration: 75,
  votingDuration: 45,
  nightStepDuration: 24,
  roleRevealDuration: 7,
  announcementDuration: 6,
  noConsecutiveGuard: true,
  guardCanSelfProtect: true,
  witchCanSelfSave: false,
  witchCanUseBothSameNight: false,
  witchSeesVictim: true,
  elderHasTwoLives: true,
  elderLynchDisablesPowers: true,
  littleGirlEnabled: true,
  littleGirlSpotChance: 0.35,
  littleGirlCaughtChance: 0.3,
  wolfCubTriggersDoubleKill: true,
  allowVoteChange: true,
  allowSelfVote: false,
  secretVoting: false,
  revealRoleOnDeath: true,
  tieRule: "no_lynch",
  aiNarrationEnabled: false
};
function countConfiguredRoles(roles) {
  return ROLE_IDS.reduce((sum, id) => sum + (roles[id] || 0), 0);
}
function getNightStepCallout(step) {
  switch (step) {
    case "CUPID":
      return "\u0110\u1EBFn l\u01B0\u1EE3t Cupid \u01A1i, gh\xE9p \u0111\xF4i m\u1ED9t c\u1EB7p th\u1EADt \u0111\u1EB9p n\xE0o!";
    case "WILD_CHILD":
      return "\u0110\u1EBFn l\u01B0\u1EE3t \u0110\u1EE9a tr\u1EBB hoang d\xE3, ch\u1ECDn h\xECnh m\u1EABu c\u1EE7a m\xECnh \u0111i nha!";
    case "DOPPELGANGER":
      return "\u0110\u1EBFn l\u01B0\u1EE3t K\u1EBB song tr\xF9ng, ch\u1ECDn m\u1ED9t ng\u01B0\u1EDDi \u0111\u1EC3 sao ch\xE9p nh\xE9!";
    case "WEREWOLF":
      return "\u0110\u1EBFn l\u01B0\u1EE3t Ma s\xF3i r\u1ED3i! C\u1EA3 b\u1EA7y d\u1EADy ch\u1ECDn m\u1EE5c ti\xEAu th\xF4i n\xE0o!";
    case "ALPHA_WOLF":
      return "\u0110\u1EBFn l\u01B0\u1EE3t S\xF3i \u0111\u1EA7u \u0111\xE0n, b\u1EA1n c\xF3 mu\u1ED1n l\xE2y nhi\u1EC5m ai \u0111\xEAm nay kh\xF4ng n\xE8?";
    case "BIG_BAD_WOLF":
      return "\u0110\u1EBFn l\u01B0\u1EE3t S\xF3i l\u1EDBn x\u1EA5u xa, ch\u1ECDn th\xEAm m\u1ED9t n\u1EA1n nh\xE2n n\u1EEFa nh\xE9!";
    case "LITTLE_GIRL":
      return "\u0110\u1EBFn l\u01B0\u1EE3t C\xF4 b\xE9, c\xF3 d\xE1m h\xE9 m\u1EAFt nh\xECn tr\u1ED9m \u0111\xE0n s\xF3i kh\xF4ng \u0111\xE2y?";
    case "WHITE_WOLF":
      return "\u0110\u1EBFn l\u01B0\u1EE3t S\xF3i tr\u1EAFng, \u0111\xEAm nay b\u1EA1n t\xEDnh x\u1EED l\xFD ai trong b\u1EA7y n\xE0o?";
    case "SERIAL_KILLER":
      return "\u0110\u1EBFn l\u01B0\u1EE3t S\xE1t nh\xE2n h\xE0ng lo\u1EA1t, ra tay l\u1EB7ng l\u1EBD th\xF4i n\xE0o!";
    case "PIPER":
      return "\u0110\u1EBFn l\u01B0\u1EE3t Ng\u01B0\u1EDDi th\u1ED5i s\xE1o, th\u1ED5i kh\xFAc nh\u1EA1c th\xF4i mi\xEAn hai ng\u01B0\u1EDDi nh\xE9!";
    case "GUARD":
      return "\u0110\u1EBFn l\u01B0\u1EE3t B\u1EA3o v\u1EC7 r\u1ED3i! \u0110\xEAm nay b\u1EA1n mu\u1ED1n che ch\u1EDF cho ai n\xE8?";
    case "DEFENDER":
      return "\u0110\u1EBFn l\u01B0\u1EE3t H\u1ED9 v\u1EC7, d\u1EF1ng l\xE1 ch\u1EAFn th\xE9p b\u1EA3o v\u1EC7 \u0111\u1ED3ng \u0111\u1ED9i n\xE0o!";
    case "PRIEST":
      return "\u0110\u1EBFn l\u01B0\u1EE3t M\u1EE5c s\u01B0, c\xF3 mu\u1ED1n r\u1EA3y n\u01B0\u1EDBc th\xE1nh l\xEAn ai kh\xF4ng n\xE0o?";
    case "SEER":
      return "\u0110\u1EBFn l\u01B0\u1EE3t Ti\xEAn tri \u01A1i, d\u1EADy soi th\u1EED xem ai l\xE0 s\xF3i nh\xE9!";
    case "MEDIUM":
      return "\u0110\u1EBFn l\u01B0\u1EE3t G\u1ECDi h\u1ED3n, th\u1EED tr\xF2 chuy\u1EC7n v\u1EDBi ng\u01B0\u1EDDi \u0111\xE3 khu\u1EA5t xem sao!";
    case "DETECTIVE":
      return "\u0110\u1EBFn l\u01B0\u1EE3t Th\xE1m t\u1EED, ch\u1ECDn hai ng\u01B0\u1EDDi \u0111\u1EC3 xem c\xF3 c\xF9ng phe kh\xF4ng n\xE8!";
    case "MOON_MAIDEN":
      return "\u0110\u1EBFn l\u01B0\u1EE3t Nguy\u1EC7t n\u1EEF, ch\u1ECDn ng\u01B0\u1EDDi s\u1EBD m\u1EA5t k\u1EF9 n\u0103ng \u0111\xEAm nay!";
    case "JAILER":
      return "\u0110\u1EBFn l\u01B0\u1EE3t K\u1EBB c\u1EA7m t\xF9, h\xE3y ch\u1ECDn t\xF9 nh\xE2n \u0111\u1EC3 tra h\u1ECFi ri\xEAng!";
    case "WITCH":
      return "\u0110\u1EBFn l\u01B0\u1EE3t Ph\xF9 th\u1EE7y r\u1ED3i! C\u1EE9u ng\u01B0\u1EDDi hay tung b\xECnh \u0111\u1ED9c \u0111\xE2y ta?";
    default:
      return "C\u1EA3 l\xE0ng ngh\u1EC9 ng\u01A1i m\u1ED9t ch\xFAt tr\u01B0\u1EDBc khi b\xECnh minh l\xEAn nh\xE9!";
  }
}

// server/engine/actionQueue.ts
var ACTION_PRIORITY = {
  CUPID: 10,
  WILD_CHILD: 15,
  DOPPELGANGER: 20,
  MOON_MAIDEN: 25,
  GUARD: 30,
  DEFENDER: 35,
  WEREWOLF: 40,
  ALPHA_WOLF: 45,
  BIG_BAD_WOLF: 50,
  WHITE_WOLF: 55,
  LITTLE_GIRL: 60,
  SERIAL_KILLER: 65,
  PIPER: 70,
  PRIEST: 75,
  WITCH: 80,
  SEER: 85,
  MEDIUM: 90,
  DETECTIVE: 95,
  JAILER: 100,
  SKIP: 999
};
var seq = 0;
function enqueueNightAction(room, params) {
  seq += 1;
  const item = {
    actionId: `act_${room.dayNumber}_${seq}_${Math.random().toString(36).slice(2, 6)}`,
    night: room.dayNumber,
    playerId: params.playerId,
    roleId: params.roleId,
    targetIds: [...params.targetIds],
    actionType: params.actionType,
    priority: ACTION_PRIORITY[params.actionType] ?? 500,
    timestamp: Date.now(),
    valid: params.valid,
    result: params.result
  };
  room.nightActions.queue.push(item);
  room.nightActions.queue.sort((a, b) => a.priority - b.priority || a.timestamp - b.timestamp);
  if (params.valid && params.actionType !== "SKIP") {
    room.stats.abilitiesUsed += 1;
  }
  return item;
}

// server/engine/winEngine.ts
function countsAsWolf(p) {
  if (!p.role) return false;
  return ROLE_DEFINITIONS[p.role].countsAsWolfForWin;
}
function evaluateWinCondition(room, tannerLynchedWinner) {
  if (tannerLynchedWinner) {
    return {
      faction: "SOLO",
      title: "Ch\xE1n \u0111\u1EDDi chi\u1EBFn th\u1EAFng",
      reason: `${tannerLynchedWinner.name} \u0111\xE3 \u0111\u1EA1t \u0111\u01B0\u1EE3c \u01B0\u1EDBc nguy\u1EC7n b\u1ECB d\xE2n l\xE0ng treo c\u1ED5!`,
      winnerIds: [tannerLynchedWinner.id]
    };
  }
  const alive = room.players.filter((p) => p.alive);
  const livingPiper = alive.find((p) => p.role === "piper");
  if (livingPiper && alive.length > 1) {
    const others = alive.filter((p) => p.id !== livingPiper.id);
    if (others.every((p) => p.enchantedByPiper)) {
      return {
        faction: "SOLO",
        title: "Ng\u01B0\u1EDDi th\u1ED5i s\xE1o chi\u1EBFn th\u1EAFng",
        reason: `Ti\u1EBFng s\xE1o ma m\u1ECB c\u1EE7a ${livingPiper.name} \u0111\xE3 th\xF4i mi\xEAn to\xE0n b\u1ED9 nh\u1EEFng ng\u01B0\u1EDDi c\xF2n s\u1ED1ng!`,
        winnerIds: [livingPiper.id]
      };
    }
  }
  if (alive.length === 2 && alive[0].loverId === alive[1].id && alive[1].loverId === alive[0].id) {
    const aWolf = countsAsWolf(alive[0]);
    const bWolf = countsAsWolf(alive[1]);
    const aSolo = alive[0].role === "serial_killer" || alive[0].role === "piper";
    const bSolo = alive[1].role === "serial_killer" || alive[1].role === "piper";
    if (aWolf !== bWolf || aSolo !== bSolo) {
      return {
        faction: "LOVERS",
        title: "C\u1EB7p \u0111\xF4i chi\u1EBFn th\u1EAFng",
        reason: `${alive[0].name} v\xE0 ${alive[1].name} \u0111\xE3 v\u01B0\u1EE3t qua m\u1ECDi ranh gi\u1EDBi phe ph\xE1i \u0111\u1EC3 s\u1ED1ng s\xF3t b\xEAn nhau.`,
        winnerIds: [alive[0].id, alive[1].id]
      };
    }
  }
  if (alive.length === 1 && alive[0].role === "serial_killer") {
    return {
      faction: "SOLO",
      title: "S\xE1t nh\xE2n h\xE0ng lo\u1EA1t chi\u1EBFn th\u1EAFng",
      reason: `${alive[0].name} \u0111\xE3 h\u1EA1 g\u1EE5c c\u1EA3 d\xE2n l\xE0ng l\u1EABn \u0111\xE0n S\xF3i \u0111\u1EC3 \u0111\u1EE9ng v\u1EEFng m\u1ED9t m\xECnh.`,
      winnerIds: [alive[0].id]
    };
  }
  if (alive.length === 1 && alive[0].role === "white_wolf") {
    return {
      faction: "SOLO",
      title: "S\xF3i tr\u1EAFng \u0111\u1ED9c chi\u1EBFm",
      reason: `${alive[0].name} \u0111\xE3 ph\u1EA3n b\u1ED9i c\u1EA3 b\u1EA7y S\xF3i l\u1EABn d\xE2n l\xE0ng \u0111\u1EC3 tr\u1EDF th\xE0nh k\u1EBB s\u1ED1ng s\xF3t duy nh\u1EA5t.`,
      winnerIds: [alive[0].id]
    };
  }
  const livingFangWolves = alive.filter((p) => countsAsWolf(p));
  const livingKillers = alive.filter((p) => p.role === "serial_killer");
  const livingOthers = alive.filter((p) => !countsAsWolf(p));
  if (livingFangWolves.length === 0 && livingKillers.length === 0) {
    return {
      faction: "VILLAGE",
      title: "Phe D\xE2n l\xE0ng chi\u1EBFn th\u1EAFng",
      reason: "Ng\xF4i l\xE0ng \u0111\xE3 qu\xE9t s\u1EA1ch b\xF3ng t\u1ED1i v\xE0 ti\xEAu di\u1EC7t to\xE0n b\u1ED9 m\u1ED1i \u0111e d\u1ECDa.",
      winnerIds: room.players.filter((p) => {
        if (!p.role) return false;
        const f = ROLE_DEFINITIONS[p.role].faction;
        return f === "VILLAGE" || p.role === "doppelganger" && p.originalRole === "doppelganger";
      }).map((p) => p.id)
    };
  }
  if (livingFangWolves.length >= livingOthers.length && livingKillers.length === 0 && livingFangWolves.length > 0) {
    if (livingFangWolves.length === 1 && livingFangWolves[0].role === "white_wolf" && livingOthers.length === 0) {
      return {
        faction: "SOLO",
        title: "S\xF3i tr\u1EAFng \u0111\u1ED9c chi\u1EBFm",
        reason: `${livingFangWolves[0].name} l\xE0 k\u1EBB duy nh\u1EA5t c\xF2n s\u1ED1ng.`,
        winnerIds: [livingFangWolves[0].id]
      };
    }
    const livingWolfIds = livingFangWolves.map((w) => w.id);
    const loneWolfAlive = livingFangWolves.find((w) => w.role === "lone_wolf");
    const wolfTeamWinners = room.players.filter((p) => {
      if (!p.role) return false;
      if (p.role === "lone_wolf") {
        return Boolean(loneWolfAlive && livingWolfIds.length === 1);
      }
      return ROLE_DEFINITIONS[p.role].faction === "WOLF" || p.role === "white_wolf";
    }).map((p) => p.id);
    return {
      faction: "WOLF",
      title: "Phe Ma s\xF3i chi\u1EBFn th\u1EAFng",
      reason: "S\u1ED1 l\u01B0\u1EE3ng Ma s\xF3i \u0111\xE3 \xE1p \u0111\u1EA3o ng\xF4i l\xE0ng. B\xF3ng \u0111\xEAm v\u0129nh vi\u1EC5n nu\u1ED1t ch\u1EEDng m\u1ECDi tia hy v\u1ECDng.",
      winnerIds: wolfTeamWinners
    };
  }
  return null;
}

// server/engine.ts
var logCounter = 0;
function makeId(prefix) {
  logCounter += 1;
  return `${prefix}_${Date.now()}_${logCounter}_${Math.random().toString(36).slice(2, 6)}`;
}
function createEmptyNightActions() {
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
    queue: []
  };
}
function createEmptyDayVotes() {
  return {
    votes: {},
    revoteCandidates: null,
    isRevote: false
  };
}
function createEmptyStats() {
  return {
    bittenIds: [],
    lynchedIds: [],
    savedIds: [],
    poisonedIds: [],
    hunterShotIds: [],
    heartbreakIds: [],
    infectedIds: [],
    serialKilledIds: [],
    abilitiesUsed: 0
  };
}
function addLog(room, kind, text, publicVisible = true, extra) {
  room.log.push({
    id: makeId("log"),
    timestamp: Date.now(),
    day: room.dayNumber,
    phase: room.phase,
    kind,
    text,
    publicVisible,
    ...extra
  });
}
function addPrivateIntel(player, night, kind, text, highlight = false) {
  player.privateIntel.push({ night, kind, text, highlight });
}
function shuffle(arr, rng = Math.random) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
function validateStartCondition(room) {
  const playerCount = room.players.length;
  const minP = Math.max(4, room.config.minPlayers || 4);
  if (playerCount < minP) {
    return { ok: false, error: `C\u1EA7n t\u1ED1i thi\u1EC3u ${minP} ng\u01B0\u1EDDi ch\u01A1i \u0111\u1EC3 b\u1EAFt \u0111\u1EA7u tr\u1EADn \u0111\u1EA5u.` };
  }
  const roleCount = countConfiguredRoles(room.config.roles);
  if (roleCount !== playerCount) {
    return {
      ok: false,
      error: `S\u1ED1 vai tr\xF2 (${roleCount}) ph\u1EA3i kh\u1EDBp \u0111\xFAng s\u1ED1 ng\u01B0\u1EDDi ch\u01A1i (${playerCount}).`
    };
  }
  const wolfCount = (room.config.roles.werewolf || 0) + (room.config.roles.alpha_wolf || 0) + (room.config.roles.wolf_cub || 0) + (room.config.roles.big_bad_wolf || 0) + (room.config.roles.white_wolf || 0) + (room.config.roles.lone_wolf || 0);
  const killerCount = room.config.roles.serial_killer || 0;
  if (wolfCount < 1 && killerCount < 1) {
    return { ok: false, error: "C\u1EA7n \xEDt nh\u1EA5t 1 Ma s\xF3i (ho\u1EB7c S\xE1t nh\xE2n h\xE0ng lo\u1EA1t) trong tr\u1EADn." };
  }
  if (wolfCount >= playerCount - wolfCount && wolfCount > 0) {
    return { ok: false, error: "S\u1ED1 Ma s\xF3i ph\u1EA3i \xEDt h\u01A1n phe c\xF2n l\u1EA1i khi kh\u1EDFi \u0111\u1EA7u." };
  }
  const unready = room.players.filter((p) => !p.isHost && !p.isReady);
  if (unready.length > 0) {
    return {
      ok: false,
      error: `V\u1EABn c\xF2n ${unready.length} ng\u01B0\u1EDDi ch\u01A1i ch\u01B0a s\u1EB5n s\xE0ng.`
    };
  }
  return { ok: true };
}
function isWolfPackMember(role) {
  if (!role) return false;
  return ROLE_DEFINITIONS[role].isNightWolfPack;
}
function appearsAsWolfToSeer(role) {
  if (!role) return false;
  return ROLE_DEFINITIONS[role].appearsAsWolfToSeer || getAlignmentBucket(role) !== "VILLAGE";
}
function getAlignmentBucket(role) {
  if (!role) return "VILLAGE";
  return ROLE_DEFINITIONS[role].faction;
}
function hasAnyOriginalWolfDied(room) {
  return room.players.some((p) => !p.alive && isWolfPackMember(p.originalRole));
}
function startGame(room, rng = Math.random) {
  const check = validateStartCondition(room);
  if (!check.ok) return check;
  const deck = [];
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
    p.elderLives = role === "elder" && room.config.elderHasTwoLives ? 2 : 1;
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
  room.phase = "ROLE_REVEAL";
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
  room.chat = room.chat.filter((m) => m.channel === "public" && m.isSystem).slice(-5);
  room.narrationText = "\xC1nh tr\u0103ng m\xE1u v\u1EEBa nh\xF4 l\xEAn sau \u0111\u1EC9nh gi\xE1o \u0111\u01B0\u1EDDng. H\xE3y ghi nh\u1EDB th\xE2n ph\u1EADn b\xED m\u1EADt c\u1EE7a m\xECnh.";
  addLog(room, "phase", "Tr\u1EADn \u0111\u1EA5u b\u1EAFt \u0111\u1EA7u! C\xE1c vai tr\xF2 b\xED m\u1EADt \u0111\xE3 \u0111\u01B0\u1EE3c ph\xE2n chia.");
  return { ok: true };
}
function buildNightQueue(room) {
  const queue = [];
  const alive = room.players.filter((p) => p.alive);
  const dead = room.players.filter((p) => !p.alive);
  const powersOk = !room.villagePowersDisabled;
  if (room.dayNumber === 1) {
    if (powersOk && alive.some((p) => p.role === "cupid")) queue.push("CUPID");
    if (alive.some((p) => p.role === "wild_child")) queue.push("WILD_CHILD");
    if (alive.some((p) => p.role === "doppelganger")) queue.push("DOPPELGANGER");
  }
  if (powersOk && alive.some((p) => p.role === "moon_maiden")) queue.push("MOON_MAIDEN");
  if (powersOk && alive.some((p) => p.role === "jailer")) queue.push("JAILER");
  if (alive.some((p) => isWolfPackMember(p.role))) {
    queue.push("WEREWOLF");
  }
  if (alive.some((p) => p.role === "alpha_wolf" && !p.alphaInfectUsed)) {
    queue.push("ALPHA_WOLF");
  }
  if (alive.some((p) => p.role === "big_bad_wolf") && !hasAnyOriginalWolfDied(room)) {
    queue.push("BIG_BAD_WOLF");
  }
  if (room.config.littleGirlEnabled && powersOk && alive.some((p) => p.role === "little_girl") && alive.some((p) => isWolfPackMember(p.role))) {
    queue.push("LITTLE_GIRL");
  }
  if (room.dayNumber % 2 === 0 && alive.some((p) => p.role === "white_wolf") && alive.filter((p) => isWolfPackMember(p.role) && p.role !== "white_wolf").length > 0) {
    queue.push("WHITE_WOLF");
  }
  if (alive.some((p) => p.role === "serial_killer")) {
    queue.push("SERIAL_KILLER");
  }
  if (alive.some((p) => p.role === "piper")) {
    queue.push("PIPER");
  }
  if (powersOk && alive.some((p) => p.role === "guard")) {
    queue.push("GUARD");
  }
  if (powersOk && alive.some((p) => p.role === "defender")) {
    queue.push("DEFENDER");
  }
  if (powersOk && alive.some((p) => p.role === "priest" && !p.priestWaterUsed)) {
    queue.push("PRIEST");
  }
  if (powersOk && alive.some((p) => p.role === "seer")) {
    queue.push("SEER");
  }
  if (powersOk && dead.length > 0 && alive.some((p) => p.role === "medium")) {
    queue.push("MEDIUM");
  }
  if (powersOk && alive.length >= 3 && alive.some((p) => p.role === "detective")) {
    queue.push("DETECTIVE");
  }
  if (powersOk && alive.some((p) => p.role === "witch" && (!p.witchSaveUsed || !p.witchPoisonUsed))) {
    queue.push("WITCH");
  }
  return queue;
}
function enterNight(room) {
  room.phase = "NIGHT";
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
    "phase",
    room.wolfDoubleKillActive ? `\u0110\xEAm th\u1EE9 ${room.dayNumber} bu\xF4ng xu\u1ED1ng. C\u01A1n th\u1ECBnh n\u1ED9 c\u1EE7a S\xF3i con khi\u1EBFn \u0111\xE0n S\xF3i c\xF3 th\u1EC3 ch\u1ECDn 2 n\u1EA1n nh\xE2n!` : `\u0110\xEAm th\u1EE9 ${room.dayNumber} bu\xF4ng xu\u1ED1ng. C\u1EA3 ng\xF4i l\xE0ng ch\xECm v\xE0o m\xE0n s\u01B0\u01A1ng l\u1EA1nh.`
  );
  return room.nightStep;
}
function getActivePlayersForNightStep(room, step) {
  const alive = room.players.filter((p) => p.alive);
  const active = alive.filter((p) => p.id !== room.nightActions.moonMaidenTarget);
  switch (step) {
    case "CUPID":
      return active.filter((p) => p.role === "cupid");
    case "WILD_CHILD":
      return active.filter((p) => p.role === "wild_child");
    case "DOPPELGANGER":
      return active.filter((p) => p.role === "doppelganger");
    case "WEREWOLF":
      return active.filter((p) => isWolfPackMember(p.role));
    case "ALPHA_WOLF":
      return active.filter((p) => p.role === "alpha_wolf" && !p.alphaInfectUsed);
    case "BIG_BAD_WOLF":
      return active.filter((p) => p.role === "big_bad_wolf");
    case "LITTLE_GIRL":
      return active.filter((p) => p.role === "little_girl");
    case "WHITE_WOLF":
      return active.filter((p) => p.role === "white_wolf");
    case "SERIAL_KILLER":
      return active.filter((p) => p.role === "serial_killer");
    case "PIPER":
      return active.filter((p) => p.role === "piper");
    case "GUARD":
      return active.filter((p) => p.role === "guard");
    case "DEFENDER":
      return active.filter((p) => p.role === "defender");
    case "PRIEST":
      return active.filter((p) => p.role === "priest" && !p.priestWaterUsed);
    case "SEER":
      return active.filter((p) => p.role === "seer");
    case "MEDIUM":
      return active.filter((p) => p.role === "medium");
    case "DETECTIVE":
      return active.filter((p) => p.role === "detective");
    case "MOON_MAIDEN":
      return active.filter((p) => p.role === "moon_maiden");
    case "JAILER":
      return active.filter((p) => p.role === "jailer");
    case "WITCH":
      return active.filter((p) => p.role === "witch" && (!p.witchSaveUsed || !p.witchPoisonUsed));
  }
}
function getEligibleTargetsForStep(room, player, step) {
  const alive = room.players.filter((p) => p.alive);
  const dead = room.players.filter((p) => !p.alive);
  switch (step) {
    case "CUPID":
      return alive.map((p) => p.id);
    case "WILD_CHILD":
    case "DOPPELGANGER":
    case "SERIAL_KILLER":
    case "PRIEST":
    case "SEER":
    case "DETECTIVE":
    case "MOON_MAIDEN":
    case "JAILER":
      return alive.filter((p) => p.id !== player.id).map((p) => p.id);
    case "PIPER":
      return alive.filter((p) => p.id !== player.id && !p.enchantedByPiper).map((p) => p.id);
    case "WEREWOLF":
    case "BIG_BAD_WOLF":
      return alive.filter((p) => !isWolfPackMember(p.role)).map((p) => p.id);
    case "ALPHA_WOLF":
      return room.lastNightVictimId ? [room.lastNightVictimId] : [];
    case "WHITE_WOLF":
      return alive.filter((p) => isWolfPackMember(p.role) && p.id !== player.id).map((p) => p.id);
    case "GUARD":
      return alive.filter((p) => {
        if (!room.config.guardCanSelfProtect && p.id === player.id) return false;
        if (room.config.noConsecutiveGuard && player.lastGuardedId === p.id) return false;
        return true;
      }).map((p) => p.id);
    case "DEFENDER":
      return alive.filter((p) => p.id !== player.id && p.id !== player.lastDefendedId).map((p) => p.id);
    case "MEDIUM":
      return dead.map((p) => p.id);
    case "WITCH":
      return alive.map((p) => p.id);
    case "LITTLE_GIRL":
      return [];
  }
}
function resolvePluralityTarget(votes, rng) {
  const counts = {};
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
function submitNightAction(room, playerId, payload, rng = Math.random) {
  if (room.phase !== "NIGHT" || !room.nightStep) {
    return { ok: false, error: "Hi\u1EC7n kh\xF4ng ph\u1EA3i l\xFAc th\u1EF1c hi\u1EC7n k\u1EF9 n\u0103ng ban \u0111\xEAm." };
  }
  const player = room.players.find((p) => p.id === playerId);
  if (!player || !player.alive || !player.role) {
    return { ok: false, error: "Ng\u01B0\u1EDDi ch\u01A1i kh\xF4ng c\xF2n s\u1ED1ng \u0111\u1EC3 h\xE0nh \u0111\u1ED9ng." };
  }
  const step = room.nightStep;
  const activeActors = getActivePlayersForNightStep(room, step);
  if (!activeActors.some((a) => a.id === player.id)) {
    return { ok: false, error: "Ch\u01B0a \u0111\u1EBFn l\u01B0\u1EE3t vai tr\xF2 c\u1EE7a b\u1EA1n." };
  }
  if (room.nightActions.stepSubmittedBy[player.id] && step !== "WEREWOLF") {
    return { ok: false, error: "B\u1EA1n \u0111\xE3 g\u1EEDi h\xE0nh \u0111\u1ED9ng cho l\u01B0\u1EE3t n\xE0y r\u1ED3i." };
  }
  if (step !== "MOON_MAIDEN" && room.nightActions.moonMaidenTarget === player.id) {
    return { ok: false, error: "Nguy\u1EC7t n\u1EEF \u0111\xE3 ng\u1EE7 c\xF9ng b\u1EA1n v\xE0 v\xF4 hi\u1EC7u h\xF3a k\u1EF9 n\u0103ng \u0111\xEAm nay." };
  }
  const eligible = getEligibleTargetsForStep(room, player, step);
  let seerResult;
  if (payload.action === "skip") {
    room.nightActions.stepSubmittedBy[player.id] = true;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [],
      actionType: "SKIP",
      valid: true
    });
  } else if (step === "MOON_MAIDEN") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: "Nguy\u1EC7t n\u1EEF ch\u1EC9 c\xF3 th\u1EC3 ng\u1EE7 c\xF9ng m\u1ED9t ng\u01B0\u1EDDi s\u1ED1ng kh\xE1c." };
    }
    room.nightActions.moonMaidenTarget = payload.targetId;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: "MOON_MAIDEN",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "JAILER") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: "M\u1EE5c ti\xEAu c\u1EA7m t\xF9 kh\xF4ng h\u1EE3p l\u1EC7." };
    }
    const isDecision = payload.jailerDecision === true || payload.shoot !== void 0;
    if (!isDecision) {
      room.nightActions.jailerTarget = payload.targetId;
      return { ok: true, stepCompleted: false };
    }
    if (room.nightActions.jailerTarget !== payload.targetId) {
      return { ok: false, error: "B\u1EA1n ph\u1EA3i c\u1EA7m t\xF9 m\u1EE5c ti\xEAu tr\u01B0\u1EDBc khi tra h\u1ECFi." };
    }
    const shouldShoot = payload.shoot === true;
    if (shouldShoot && player.jailerShotUsed) {
      return { ok: false, error: "B\u1EA1n \u0111\xE3 d\xF9ng ph\xE1t s\xFAng duy nh\u1EA5t c\u1EE7a K\u1EBB c\u1EA7m t\xF9." };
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
      actionType: "JAILER",
      valid: true,
      result: shouldShoot ? "SHOT" : "JAIL"
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "CUPID") {
    if (!payload.pairIds || payload.pairIds.length !== 2) {
      return { ok: false, error: "C\u1EA7n ch\u1ECDn \u0111\xFAng 2 ng\u01B0\u1EDDi \u0111\u1EC3 gh\xE9p \u0111\xF4i." };
    }
    const [a, b] = payload.pairIds;
    if (a === b || !eligible.includes(a) || !eligible.includes(b)) {
      return { ok: false, error: "Vui l\xF2ng ch\u1ECDn \u0111\xFAng 2 ng\u01B0\u1EDDi c\xF2n s\u1ED1ng kh\xE1c nhau." };
    }
    room.nightActions.cupidPair = [a, b];
    const pa = room.players.find((p) => p.id === a);
    const pb = room.players.find((p) => p.id === b);
    pa.loverId = pb.id;
    pb.loverId = pa.id;
    addLog(room, "ability", `Cupid \u0111\xE3 gh\xE9p \u0111\xF4i ${pa.name} v\xE0 ${pb.name}.`, false);
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [a, b],
      actionType: "CUPID",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "WILD_CHILD") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: "Vui l\xF2ng ch\u1ECDn 1 ng\u01B0\u1EDDi l\xE0m h\xECnh m\u1EABu." };
    }
    player.roleModelId = payload.targetId;
    const target = room.players.find((p) => p.id === payload.targetId);
    addPrivateIntel(player, room.dayNumber, "system", `B\u1EA1n \u0111\xE3 ch\u1ECDn ${target.name} l\xE0m h\xECnh m\u1EABu.`);
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [target.id],
      actionType: "WILD_CHILD",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "DOPPELGANGER") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: "Vui l\xF2ng ch\u1ECDn 1 ng\u01B0\u1EDDi \u0111\u1EC3 sao ch\xE9p." };
    }
    player.doppelgangerTargetId = payload.targetId;
    const target = room.players.find((p) => p.id === payload.targetId);
    addPrivateIntel(player, room.dayNumber, "system", `B\u1EA1n \u0111ang g\u1EAFn s\u1ED1 ph\u1EADn sao ch\xE9p v\u1EDBi ${target.name}.`);
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [target.id],
      actionType: "DOPPELGANGER",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "WEREWOLF") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: "M\u1EE5c ti\xEAu t\u1EA5n c\xF4ng kh\xF4ng h\u1EE3p l\u1EC7." };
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
      actionType: "WEREWOLF",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "ALPHA_WOLF") {
    if (payload.infect && room.lastNightVictimId && !player.alphaInfectUsed) {
      room.nightActions.alphaInfectTarget = room.lastNightVictimId;
      player.alphaInfectUsed = true;
      enqueueNightAction(room, {
        playerId: player.id,
        roleId: player.role,
        targetIds: [room.lastNightVictimId],
        actionType: "ALPHA_WOLF",
        valid: true
      });
    }
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "BIG_BAD_WOLF") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: "M\u1EE5c ti\xEAu S\xF3i l\u1EDBn kh\xF4ng h\u1EE3p l\u1EC7." };
    }
    room.nightActions.bigBadWolfTarget = payload.targetId;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: "BIG_BAD_WOLF",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "LITTLE_GIRL") {
    room.nightActions.littleGirlPeek = Boolean(payload.peek);
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [],
      actionType: "LITTLE_GIRL",
      valid: true,
      result: payload.peek ? "PEEK" : "SLEEP"
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "WHITE_WOLF") {
    if (payload.targetId && !eligible.includes(payload.targetId)) {
      return { ok: false, error: "Ch\u1EC9 c\xF3 th\u1EC3 ch\u1ECDn m\u1ED9t Ma s\xF3i kh\xE1c c\xF2n s\u1ED1ng." };
    }
    room.nightActions.whiteWolfTarget = payload.targetId ?? null;
    if (payload.targetId) {
      enqueueNightAction(room, {
        playerId: player.id,
        roleId: player.role,
        targetIds: [payload.targetId],
        actionType: "WHITE_WOLF",
        valid: true
      });
    }
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "SERIAL_KILLER") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: "M\u1EE5c ti\xEAu kh\xF4ng h\u1EE3p l\u1EC7." };
    }
    room.nightActions.serialKillerTarget = payload.targetId;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: "SERIAL_KILLER",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "PIPER") {
    const picked = payload.pairIds ? payload.pairIds.filter((id) => eligible.includes(id)) : payload.targetId && eligible.includes(payload.targetId) ? [payload.targetId] : [];
    if (picked.length === 0) {
      return { ok: false, error: "Ch\u1ECDn \xEDt nh\u1EA5t 1 ng\u01B0\u1EDDi \u0111\u1EC3 th\xF4i mi\xEAn." };
    }
    room.nightActions.piperTargets = Array.from(new Set(picked)).slice(0, 2);
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: room.nightActions.piperTargets,
      actionType: "PIPER",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "GUARD") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return {
        ok: false,
        error: room.config.noConsecutiveGuard ? "Kh\xF4ng th\u1EC3 b\u1EA3o v\u1EC7 c\xF9ng m\u1ED9t ng\u01B0\u1EDDi hai \u0111\xEAm li\xEAn ti\u1EBFp." : "M\u1EE5c ti\xEAu b\u1EA3o v\u1EC7 kh\xF4ng h\u1EE3p l\u1EC7."
      };
    }
    room.nightActions.guardTarget = payload.targetId;
    player.lastGuardedId = payload.targetId;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: "GUARD",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "DEFENDER") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: "H\u1ED9 v\u1EC7 kh\xF4ng \u0111\u01B0\u1EE3c t\u1EF1 che ch\u1EDF v\xE0 kh\xF4ng l\u1EB7p ng\u01B0\u1EDDi \u0111\xEAm tr\u01B0\u1EDBc." };
    }
    room.nightActions.defenderTarget = payload.targetId;
    player.lastDefendedId = payload.targetId;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: "DEFENDER",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "PRIEST") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: "M\u1EE5c ti\xEAu N\u01B0\u1EDBc th\xE1nh kh\xF4ng h\u1EE3p l\u1EC7." };
    }
    room.nightActions.priestTarget = payload.targetId;
    player.priestWaterUsed = true;
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [payload.targetId],
      actionType: "PRIEST",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  } else if (step === "SEER") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: "Ti\xEAn tri ch\u1EC9 \u0111\u01B0\u1EE3c soi m\u1ED9t ng\u01B0\u1EDDi c\xF2n s\u1ED1ng kh\xE1c." };
    }
    const target = room.players.find((p) => p.id === payload.targetId);
    const isWolf = appearsAsWolfToSeer(target.role);
    room.nightActions.seerTarget = target.id;
    player.seerChecks.push({ targetId: target.id, targetName: target.name, isWolf, night: room.dayNumber });
    addPrivateIntel(
      player,
      room.dayNumber,
      "seer",
      `Soi ${target.name}: ${isWolf ? "PHE KH\xC1C (\u0111\u1ECF)" : "PHE D\xC2N (xanh)"}.`,
      isWolf
    );
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [target.id],
      actionType: "SEER",
      valid: true,
      result: isWolf ? "WOLF" : "NOT_WOLF"
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
    seerResult = { targetName: target.name, isWolf, title: "Th\u1ECB ki\u1EBFn Ti\xEAn tri" };
  } else if (step === "MEDIUM") {
    if (!payload.targetId || !eligible.includes(payload.targetId)) {
      return { ok: false, error: "Ch\u1EC9 c\xF3 th\u1EC3 g\u1ECDi h\u1ED3n ng\u01B0\u1EDDi \u0111\xE3 khu\u1EA5t." };
    }
    const target = room.players.find((p) => p.id === payload.targetId);
    const isWolf = isWolfPackMember(target.role);
    room.nightActions.mediumTarget = target.id;
    addPrivateIntel(
      player,
      room.dayNumber,
      "medium",
      `Linh h\u1ED3n ${target.name}: ${isWolf ? "Thu\u1ED9c phe Ma s\xF3i" : "Kh\xF4ng thu\u1ED9c phe Ma s\xF3i"}.`,
      isWolf
    );
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [target.id],
      actionType: "MEDIUM",
      valid: true,
      result: isWolf ? "WOLF" : "NOT_WOLF"
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
    seerResult = { targetName: target.name, isWolf, title: "Ti\u1EBFng v\u1ECDng G\u1ECDi h\u1ED3n" };
  } else if (step === "DETECTIVE") {
    if (!payload.pairIds || payload.pairIds.length !== 2) {
      return { ok: false, error: "Th\xE1m t\u1EED c\u1EA7n ch\u1ECDn \u0111\xFAng 2 ng\u01B0\u1EDDi ch\u01A1i c\xF2n s\u1ED1ng." };
    }
    const [a, b] = payload.pairIds;
    if (a === b || !eligible.includes(a) || !eligible.includes(b)) {
      return { ok: false, error: "Hai m\u1EE5c ti\xEAu ph\u1EA3i h\u1EE3p l\u1EC7 v\xE0 kh\xE1c nhau." };
    }
    const pa = room.players.find((p) => p.id === a);
    const pb = room.players.find((p) => p.id === b);
    const same = getAlignmentBucket(pa.role) === getAlignmentBucket(pb.role);
    room.nightActions.detectivePair = [a, b];
    addPrivateIntel(
      player,
      room.dayNumber,
      "detective",
      `So s\xE1nh ${pa.name} & ${pb.name}: ${same ? "C\xD9NG PHE" : "KH\xC1C PHE"}.`,
      !same
    );
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: [a, b],
      actionType: "DETECTIVE",
      valid: true,
      result: same ? "SAME" : "DIFF"
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
    seerResult = {
      targetName: `${pa.name} & ${pb.name}`,
      isWolf: !same,
      title: same ? "K\u1EBFt qu\u1EA3: C\xD9NG PHE" : "K\u1EBFt qu\u1EA3: KH\xC1C PHE"
    };
  } else if (step === "WITCH") {
    const wantsSave = Boolean(payload.save);
    const wantsPoison = Boolean(payload.poisonTargetId);
    if (wantsSave && player.witchSaveUsed) {
      return { ok: false, error: "B\u1EA1n \u0111\xE3 s\u1EED d\u1EE5ng b\xECnh c\u1EE9u r\u1ED3i." };
    }
    if (wantsPoison && player.witchPoisonUsed) {
      return { ok: false, error: "B\u1EA1n \u0111\xE3 s\u1EED d\u1EE5ng b\xECnh \u0111\u1ED9c r\u1ED3i." };
    }
    if (wantsSave && wantsPoison && !room.config.witchCanUseBothSameNight) {
      return { ok: false, error: "Lu\u1EADt ph\xF2ng hi\u1EC7n t\u1EA1i kh\xF4ng cho d\xF9ng c\u1EA3 2 b\xECnh trong c\xF9ng m\u1ED9t \u0111\xEAm." };
    }
    if (wantsSave) {
      const victimId = room.lastNightVictimId;
      if (!victimId) return { ok: false, error: "Kh\xF4ng c\xF3 n\u1EA1n nh\xE2n n\xE0o c\u1EE7a S\xF3i \u0111\u1EC3 c\u1EE9u." };
      if (!room.config.witchCanSelfSave && victimId === player.id) {
        return { ok: false, error: "Lu\u1EADt ph\xF2ng kh\xF4ng cho Ph\xF9 th\u1EE7y t\u1EF1 c\u1EE9u ch\xEDnh m\xECnh." };
      }
      room.nightActions.witchSave = true;
      player.witchSaveUsed = true;
    }
    if (wantsPoison && payload.poisonTargetId) {
      if (!eligible.includes(payload.poisonTargetId)) {
        return { ok: false, error: "M\u1EE5c ti\xEAu \u0111\u1EA7u \u0111\u1ED9c kh\xF4ng h\u1EE3p l\u1EC7." };
      }
      room.nightActions.witchPoisonTarget = payload.poisonTargetId;
      player.witchPoisonUsed = true;
    }
    enqueueNightAction(room, {
      playerId: player.id,
      roleId: player.role,
      targetIds: payload.poisonTargetId ? [payload.poisonTargetId] : [],
      actionType: "WITCH",
      valid: true
    });
    room.nightActions.stepSubmittedBy[player.id] = true;
  }
  void rng;
  const stepCompleted = activeActors.every((a) => room.nightActions.stepSubmittedBy[a.id]);
  return { ok: true, seerResult, stepCompleted };
}
function advanceNightStep(room, rng = Math.random) {
  const currentIdx = room.nightStep ? room.nightQueue.indexOf(room.nightStep) : -1;
  if (room.nightStep === "WEREWOLF") {
    room.lastNightVictimId = resolvePluralityTarget(room.nightActions.wolfVotes, rng);
  }
  if (room.nightStep === "LITTLE_GIRL" && room.nightActions.littleGirlPeek) {
    const girl = room.players.find((p) => p.alive && p.role === "little_girl");
    const wolves = room.players.filter((p) => p.alive && isWolfPackMember(p.role));
    if (girl && wolves.length > 0) {
      const spotted = rng() < room.config.littleGirlSpotChance;
      const caught = rng() < room.config.littleGirlCaughtChance;
      let text = "\u0110\xEAm qu\xE1 t\u1ED1i, b\u1EA1n kh\xF4ng nh\xECn r\xF5 b\xF3ng d\xE1ng n\xE0o qua khe c\u1EEDa.";
      if (spotted) {
        const seenWolf = wolves[Math.floor(rng() * wolves.length)];
        text = `Qua khe c\u1EEDa, b\u1EA1n tho\xE1ng th\u1EA5y b\xF3ng c\u1EE7a ${seenWolf.name} v\u1EDBi \xE1nh m\u1EAFt \u0111\u1ECF r\u1EF1c!`;
      }
      if (caught) {
        text += " Nguy hi\u1EC3m! \u0110\xE0n S\xF3i \u0111\xE3 ph\xE1t hi\u1EC7n \xE1nh m\u1EAFt c\u1EE7a b\u1EA1n...";
      }
      girl.littleGirlClues.push({ night: room.dayNumber, text, caught });
      addPrivateIntel(girl, room.dayNumber, "little_girl", text, caught);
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
function applyDeathWithCascades(room, initialTargets, inPhase) {
  const reports = [];
  const pendingHunters = [];
  const queue = [...initialTargets];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (seen.has(current.playerId)) continue;
    const target = room.players.find((p) => p.id === current.playerId);
    if (!target || !target.alive) continue;
    seen.add(target.id);
    target.alive = false;
    target.deathCause = current.cause;
    target.diedOnDay = room.dayNumber;
    target.diedInPhase = inPhase;
    if (current.cause === "WEREWOLF_ATTACK" || current.cause === "WHITE_WOLF_ATTACK" || current.cause === "BIG_BAD_WOLF_ATTACK" || current.cause === "LITTLE_GIRL_CAUGHT") {
      room.stats.bittenIds.push(target.id);
    } else if (current.cause === "SERIAL_KILLER_ATTACK") {
      room.stats.serialKilledIds.push(target.id);
    } else if (current.cause === "WITCH_POISON") {
      room.stats.poisonedIds.push(target.id);
    } else if (current.cause === "VILLAGE_LYNCH") {
      room.stats.lynchedIds.push(target.id);
    } else if (current.cause === "HUNTER_SHOT") {
      room.stats.hunterShotIds.push(target.id);
    } else if (current.cause === "LOVER_HEARTBREAK") {
      room.stats.heartbreakIds.push(target.id);
    }
    reports.push({
      playerId: target.id,
      playerName: target.name,
      cause: current.cause,
      roleRevealed: room.config.revealRoleOnDeath ? target.role : null
    });
    if (target.role === "wolf_cub" && room.config.wolfCubTriggersDoubleKill) {
      room.pendingDoubleKill = true;
      addLog(room, "ability", "S\xF3i con \u0111\xE3 ng\xE3 xu\u1ED1ng! \u0110\xE0n S\xF3i s\u1EBD cu\u1ED3ng n\u1ED9 s\u0103n 2 m\u1EE5c ti\xEAu \u0111\xEAm k\u1EBF ti\u1EBFp.", true);
    }
    if (target.role === "hunter" && !target.hunterFired) {
      pendingHunters.push(target.id);
    }
    for (const wc of room.players) {
      if (wc.alive && wc.role === "wild_child" && wc.roleModelId === target.id) {
        wc.role = "werewolf";
        wc.infected = true;
        room.stats.infectedIds.push(wc.id);
        addPrivateIntel(
          wc,
          room.dayNumber,
          "system",
          `H\xECnh m\u1EABu ${target.name} \u0111\xE3 ng\xE3 xu\u1ED1ng! B\u1EA3n n\u0103ng hoang d\xE3 tr\u1ED7i d\u1EADy \u2014 b\u1EA1n \u0111\xE3 tr\u1EDF th\xE0nh Ma s\xF3i.`,
          true
        );
      }
    }
    for (const dg of room.players) {
      if (dg.alive && dg.role === "doppelganger" && dg.doppelgangerTargetId === target.id && target.role) {
        dg.role = target.role;
        addPrivateIntel(
          dg,
          room.dayNumber,
          "system",
          `B\u1EA3n sao ${target.name} \u0111\xE3 ch\u1EBFt! B\u1EA1n k\u1EBF th\u1EEBa vai tr\xF2 ${ROLE_DEFINITIONS[target.role].name}.`,
          true
        );
      }
    }
    if (target.loverId) {
      const partner = room.players.find((p) => p.id === target.loverId && p.alive);
      if (partner) {
        queue.push({ playerId: partner.id, cause: "LOVER_HEARTBREAK" });
      }
    }
  }
  return { reports, pendingHunters };
}
function resolveNight(room, rng = Math.random) {
  const actions = room.nightActions;
  const primaryWolfTarget = room.lastNightVictimId ?? resolvePluralityTarget(actions.wolfVotes, rng);
  const secondaryWolfTarget = room.wolfDoubleKillActive ? resolvePluralityTarget(
    Object.fromEntries(
      Object.entries(actions.wolfSecondaryVotes).filter(([, tid]) => tid !== primaryWolfTarget)
    ),
    rng
  ) : null;
  const guardId = actions.guardTarget;
  const defenderId = actions.defenderTarget;
  const witchSavedId = actions.witchSave ? primaryWolfTarget : null;
  let savedCount = 0;
  for (const tid of actions.piperTargets) {
    const p = room.players.find((pl) => pl.id === tid && pl.alive);
    if (p) p.enchantedByPiper = true;
  }
  const pendingKills = [];
  const handleWolfAttack = (targetId, cause, allowConvert = false) => {
    if (!targetId) return;
    const victim = room.players.find((p) => p.id === targetId && p.alive);
    if (!victim) return;
    if (guardId === victim.id || defenderId === victim.id || witchSavedId === victim.id) {
      savedCount += 1;
      room.stats.savedIds.push(victim.id);
      addLog(room, "save", `${victim.name} \u0111\xE3 tho\xE1t kh\u1ECFi \u0111\xF2n t\u1EA5n c\xF4ng \u0111\xEAm qua.`, false);
      return;
    }
    if (allowConvert && actions.alphaInfectTarget === victim.id && !isWolfPackMember(victim.role)) {
      victim.role = "werewolf";
      victim.infected = true;
      room.stats.infectedIds.push(victim.id);
      addPrivateIntel(
        victim,
        room.dayNumber,
        "system",
        "B\u1EA1n \u0111\xE3 b\u1ECB S\xF3i \u0111\u1EA7u \u0111\xE0n c\u1EAFn tr\xFAng v\xE0 l\xE2y nhi\u1EC5m! T\u1EEB nay b\u1EA1n thu\u1ED9c phe Ma s\xF3i.",
        true
      );
      addLog(room, "ability", `S\xF3i \u0111\u1EA7u \u0111\xE0n \u0111\xE3 l\xE2y nhi\u1EC5m ${victim.name}.`, false);
      return;
    }
    if (victim.role === "cursed_wolf") {
      victim.role = "werewolf";
      victim.infected = true;
      room.stats.infectedIds.push(victim.id);
      addPrivateIntel(
        victim,
        room.dayNumber,
        "system",
        "L\u1EDDi nguy\u1EC1n th\u1EE9c t\u1EC9nh! B\u1EA1n \u0111\xE3 s\u1ED1ng s\xF3t sau v\u1EBFt c\u1EAFn v\xE0 h\xF3a th\xE0nh Ma s\xF3i.",
        true
      );
      addLog(room, "ability", `S\xF3i nguy\u1EC1n ${victim.name} \u0111\xE3 h\xF3a th\xE0nh Ma s\xF3i.`, false);
      return;
    }
    if (victim.role === "elder" && victim.elderLives > 1) {
      victim.elderLives -= 1;
      savedCount += 1;
      room.stats.savedIds.push(victim.id);
      addLog(room, "save", `Gi\xE0 l\xE0ng ${victim.name} s\u1ED1ng s\xF3t nh\u1EDD l\u1EDBp khi\xEAn sinh m\u1EC7nh.`, false);
      return;
    }
    pendingKills.push({ playerId: victim.id, cause });
  };
  handleWolfAttack(primaryWolfTarget, "WEREWOLF_ATTACK", true);
  handleWolfAttack(secondaryWolfTarget, "WEREWOLF_ATTACK", false);
  handleWolfAttack(actions.bigBadWolfTarget, "BIG_BAD_WOLF_ATTACK", false);
  handleWolfAttack(actions.whiteWolfTarget, "WHITE_WOLF_ATTACK", false);
  if (actions.serialKillerTarget) {
    const victim = room.players.find((p) => p.id === actions.serialKillerTarget && p.alive);
    if (victim) {
      if (defenderId === victim.id) {
        savedCount += 1;
        room.stats.savedIds.push(victim.id);
        addLog(room, "save", `H\u1ED9 v\u1EC7 \u0111\xE3 ch\u1EB7n \u0111\u1EE9ng l\u01B0\u1EE1i dao c\u1EE7a S\xE1t nh\xE2n nh\u1EAFm v\xE0o ${victim.name}.`, false);
      } else {
        pendingKills.push({ playerId: victim.id, cause: "SERIAL_KILLER_ATTACK" });
      }
    }
  }
  if (actions.jailerShootTarget) {
    const target = room.players.find((p) => p.id === actions.jailerShootTarget && p.alive);
    if (target) {
      if (defenderId === target.id) {
        savedCount += 1;
        room.stats.savedIds.push(target.id);
        addLog(room, "save", `H\u1ED9 v\u1EC7 \u0111\xE3 ch\u1EB7n ph\xE1t s\xFAng c\u1EE7a K\u1EBB c\u1EA7m t\xF9 nh\u1EAFm v\xE0o ${target.name}.`, false);
      } else {
        pendingKills.push({ playerId: target.id, cause: "JAILER_SHOT" });
      }
    }
  }
  if (actions.priestTarget) {
    const target = room.players.find((p) => p.id === actions.priestTarget && p.alive);
    const priest = room.players.find((p) => p.role === "priest");
    if (target) {
      if (isWolfPackMember(target.role)) {
        pendingKills.push({ playerId: target.id, cause: "PRIEST_HOLY_WATER" });
        if (priest) addPrivateIntel(priest, room.dayNumber, "priest", `N\u01B0\u1EDBc th\xE1nh \u0111\xE3 thanh t\u1EA9y Ma s\xF3i ${target.name}!`, true);
      } else if (priest) {
        addPrivateIntel(priest, room.dayNumber, "priest", `${target.name} v\xF4 t\u1ED9i. B\xECnh N\u01B0\u1EDBc th\xE1nh \u0111\xE3 c\u1EA1n.`, false);
      }
    }
  }
  const caughtGirl = room.players.find(
    (p) => p.alive && p.role === "little_girl" && p.littleGirlClues.some((c) => c.night === room.dayNumber && c.caught)
  );
  if (caughtGirl && !pendingKills.some((k) => k.playerId === caughtGirl.id)) {
    handleWolfAttack(caughtGirl.id, "LITTLE_GIRL_CAUGHT", false);
  }
  if (actions.witchPoisonTarget) {
    const poisoned = room.players.find((p) => p.id === actions.witchPoisonTarget && p.alive);
    if (poisoned) {
      pendingKills.push({ playerId: poisoned.id, cause: "WITCH_POISON" });
    }
  }
  const dedupMap = /* @__PURE__ */ new Map();
  for (const item of pendingKills) {
    const existing = dedupMap.get(item.playerId);
    if (!existing || item.cause === "WITCH_POISON" || item.cause === "PRIEST_HOLY_WATER") {
      dedupMap.set(item.playerId, item.cause);
    }
  }
  const finalKills = Array.from(dedupMap.entries()).map(([playerId, cause]) => ({ playerId, cause }));
  const { reports, pendingHunters } = applyDeathWithCascades(room, finalKills, "NIGHT");
  room.lastNightDeaths = reports;
  room.lastNightSavedCount = savedCount;
  room.phase = "DAY_ANNOUNCEMENT";
  room.nightStep = null;
  room.nightHistory.push({
    night: room.dayNumber,
    stepsOrder: [...room.nightQueue],
    deaths: reports.map((r) => ({ name: r.playerName, cause: r.cause })),
    savedCount,
    actionsCount: room.nightActions.queue.length
  });
  if (reports.length === 0) {
    addLog(room, "phase", `B\xECnh minh ng\xE0y ${room.dayNumber}: M\u1ED9t \u0111\xEAm y\xEAn b\xECnh, kh\xF4ng ai thi\u1EC7t m\u1EA1ng.`);
    room.narrationText = `S\u01B0\u01A1ng tan tr\xEAn qu\u1EA3ng tr\u01B0\u1EDDng. \u0110\xEAm th\u1EE9 ${room.dayNumber} tr\xF4i qua m\xE0 kh\xF4ng c\xF3 ti\u1EBFng k\xEAu c\u1EE9u n\xE0o.`;
  } else {
    const names = reports.map((r) => r.playerName).join(", ");
    addLog(room, "death", `B\xECnh minh ng\xE0y ${room.dayNumber}: Ng\u01B0\u1EDDi \u0111\xE3 ng\xE3 xu\u1ED1ng \u2014 ${names}.`);
    room.narrationText = `\xC1nh n\u1EAFng nh\u1EE3t nh\u1EA1t chi\u1EBFu xu\u1ED1ng ng\xF4i l\xE0ng... \u0110\xEAm qua \u0111\xE3 c\u01B0\u1EDBp \u0111i sinh m\u1EA1ng c\u1EE7a ${names}.`;
  }
  return { reports, pendingHunters, savedCount };
}
function submitDayVote(room, voterId, targetId) {
  if (room.phase !== "VOTING") {
    return { ok: false, error: "Hi\u1EC7n ch\u01B0a \u0111\u1EBFn giai \u0111o\u1EA1n b\u1ECF phi\u1EBFu." };
  }
  const voter = room.players.find((p) => p.id === voterId);
  if (!voter || !voter.alive) {
    return { ok: false, error: "Ng\u01B0\u1EDDi \u0111\xE3 ch\u1EBFt kh\xF4ng th\u1EC3 b\u1ECF phi\u1EBFu." };
  }
  if (!room.config.allowVoteChange && room.dayVotes.votes[voterId]) {
    return { ok: false, error: "Lu\u1EADt ph\xF2ng kh\xF4ng cho ph\xE9p thay \u0111\u1ED5i phi\u1EBFu b\u1EA7u." };
  }
  if (targetId !== "skip") {
    if (!room.config.allowSelfVote && targetId === voterId) {
      return { ok: false, error: "Lu\u1EADt ph\xF2ng kh\xF4ng cho ph\xE9p t\u1EF1 b\u1ECF phi\u1EBFu cho b\u1EA3n th\xE2n." };
    }
    const target = room.players.find((p) => p.id === targetId);
    if (!target || !target.alive) {
      return { ok: false, error: "M\u1EE5c ti\xEAu b\u1ECF phi\u1EBFu kh\xF4ng h\u1EE3p l\u1EC7 ho\u1EB7c \u0111\xE3 ch\u1EBFt." };
    }
    if (room.dayVotes.revoteCandidates && !room.dayVotes.revoteCandidates.includes(targetId)) {
      return { ok: false, error: "Trong l\u01B0\u1EE3t b\u1ECF phi\u1EBFu l\u1EA1i ch\u1EC9 \u0111\u01B0\u1EE3c ch\u1ECDn ng\u01B0\u1EDDi trong nh\xF3m h\xF2a." };
    }
  }
  room.dayVotes.votes[voterId] = targetId;
  const aliveCount = room.players.filter((p) => p.alive).length;
  const allVoted = Object.keys(room.dayVotes.votes).length >= aliveCount;
  return { ok: true, allVoted };
}
function resolveDayVote(room, rng = Math.random, options) {
  const tally = {};
  let skipCount = 0;
  const recordedVotes = [];
  for (const [voterId, targetId] of Object.entries(room.dayVotes.votes)) {
    const voter = room.players.find((p) => p.id === voterId && p.alive);
    if (!voter) continue;
    if (targetId === "skip") {
      skipCount += 1;
      recordedVotes.push({ voterName: voter.name, targetName: "Phi\u1EBFu tr\u1EAFng" });
      continue;
    }
    const target = room.players.find((p) => p.id === targetId);
    recordedVotes.push({ voterName: voter.name, targetName: target?.name ?? targetId });
    tally[targetId] = (tally[targetId] || 0) + 1;
  }
  const entries = Object.entries(tally);
  const maxVotes = entries.length > 0 ? Math.max(...entries.map(([, c]) => c)) : 0;
  const topIds = maxVotes > 0 ? entries.filter(([, c]) => c === maxVotes).map(([id]) => id) : [];
  let lynchedPlayer = null;
  let tiedIds = [];
  let message = "";
  if (maxVotes === 0 || skipCount >= maxVotes) {
    message = "Ng\xF4i l\xE0ng kh\xF4ng \u0111\u1EA1t \u0111\u01B0\u1EE3c \u0111a s\u1ED1 \u0111\u1EC3 treo c\u1ED5 ai trong ng\xE0y h\xF4m nay.";
  } else if (topIds.length > 1) {
    tiedIds = topIds;
    if (room.config.tieRule === "revote" && !room.dayVotes.isRevote) {
      room.voteHistory.push({
        day: room.dayNumber,
        isRevote: false,
        lynchedName: null,
        skipCount,
        votes: recordedVotes
      });
      room.dayVotes = {
        votes: {},
        revoteCandidates: topIds,
        isRevote: true
      };
      const names = topIds.map((id) => room.players.find((p) => p.id === id)?.name ?? id).join(", ");
      room.lastVoteResult = {
        lynchedId: null,
        lynchedName: null,
        tiedIds,
        tally,
        skipCount,
        message: `H\xF2a phi\u1EBFu gi\u1EEFa ${names}! M\u1EDF l\u01B0\u1EE3t b\u1ECF phi\u1EBFu l\u1EA1i nhanh.`
      };
      addLog(room, "vote", room.lastVoteResult.message);
      return { outcome: "REVOTE", reports: [], pendingHunters: [], tannerWon: null };
    }
    if (room.config.tieRule === "random") {
      const chosenId = topIds[Math.floor(rng() * topIds.length)];
      lynchedPlayer = room.players.find((p) => p.id === chosenId && p.alive) ?? null;
      message = `H\xF2a phi\u1EBFu! V\u1EADn m\u1EC7nh \u0111\xE3 ch\u1ECDn ng\u1EABu nhi\xEAn ${lynchedPlayer?.name ?? ""}.`;
    } else {
      message = "H\xF2a phi\u1EBFu! Theo lu\u1EADt ph\xF2ng, kh\xF4ng ai b\u1ECB treo c\u1ED5 h\xF4m nay.";
    }
  } else {
    lynchedPlayer = room.players.find((p) => p.id === topIds[0] && p.alive) ?? null;
    if (lynchedPlayer) {
      message = `Ng\xF4i l\xE0ng \u0111\xE3 ch\u1ECDn \u0111\u01B0a ${lynchedPlayer.name} ra b\u1ECF phi\u1EBFu cu\u1ED1i (${maxVotes} phi\u1EBFu).`;
    }
  }
  if (options?.deferExecution && lynchedPlayer) {
    room.phase = "DEFENSE";
    room.pendingVerdict = {
      nomineeId: lynchedPlayer.id,
      nomineeName: lynchedPlayer.name,
      nomineeAvatarId: lynchedPlayer.avatarId,
      votes: {},
      tally,
      skipCount,
      recordedVotes
    };
    room.lastVoteResult = {
      lynchedId: lynchedPlayer.id,
      lynchedName: lynchedPlayer.name,
      tiedIds,
      tally,
      skipCount,
      message
    };
    room.narrationText = `Khoan \u0111\xE3! ${lynchedPlayer.name} c\xF3 10 gi\xE2y ph\u1EA3n bi\u1EC7n cu\u1ED1i nha!`;
    addLog(room, "vote", `${message} B\u1EAFt \u0111\u1EA7u 10 gi\xE2y ph\u1EA3n bi\u1EC7n.`);
    return { outcome: "LYNCH_DEFENSE", reports: [], pendingHunters: [], tannerWon: null };
  }
  if (lynchedPlayer) {
    message = `Ng\xF4i l\xE0ng \u0111\xE3 ph\xE1n quy\u1EBFt treo c\u1ED5 ${lynchedPlayer.name} (${maxVotes} phi\u1EBFu).`;
  }
  room.voteHistory.push({
    day: room.dayNumber,
    isRevote: room.dayVotes.isRevote,
    lynchedName: lynchedPlayer?.name ?? null,
    skipCount,
    votes: recordedVotes
  });
  room.phase = "VOTE_RESULT";
  room.lastVoteResult = {
    lynchedId: lynchedPlayer?.id ?? null,
    lynchedName: lynchedPlayer?.name ?? null,
    tiedIds,
    tally,
    skipCount,
    message
  };
  addLog(room, "vote", message);
  if (!lynchedPlayer) {
    room.narrationText = message;
    return { outcome: "NO_LYNCH", reports: [], pendingHunters: [], tannerWon: null };
  }
  if (lynchedPlayer.role === "elder" && room.config.elderLynchDisablesPowers) {
    room.villagePowersDisabled = true;
    addLog(room, "ability", `Gi\xE0 l\xE0ng ${lynchedPlayer.name} b\u1ECB treo c\u1ED5 oan u\u1ED5ng! N\u0103ng l\u1EF1c \u0111\u1EB7c bi\u1EC7t c\u1EE7a phe D\xE2n \u0111\xE3 b\u1ECB phong \u1EA5n.`);
  }
  const { reports, pendingHunters } = applyDeathWithCascades(
    room,
    [{ playerId: lynchedPlayer.id, cause: "VILLAGE_LYNCH" }],
    "DAY"
  );
  const tannerWon = lynchedPlayer.role === "tanner" ? lynchedPlayer : null;
  room.narrationText = message;
  return { outcome: "LYNCHED", reports, pendingHunters, tannerWon };
}
function submitVerdictVote(room, voterId, choice) {
  if (room.phase !== "VERDICT_VOTE" || !room.pendingVerdict) {
    return { ok: false, error: "Hi\u1EC7n kh\xF4ng \u1EDF l\u01B0\u1EE3t ph\xE1n quy\u1EBFt S\u1ED1ng / Ch\u1EBFt." };
  }
  const voter = room.players.find((p) => p.id === voterId && p.alive);
  if (!voter) {
    return { ok: false, error: "B\u1EA1n kh\xF4ng th\u1EC3 tham gia ph\xE1n quy\u1EBFt." };
  }
  if (voter.id === room.pendingVerdict.nomineeId) {
    return { ok: false, error: "Ng\u01B0\u1EDDi \u0111ang b\u1ECB \u0111\u01B0a ra ph\xE1n quy\u1EBFt kh\xF4ng th\u1EC3 t\u1EF1 b\u1ECF phi\u1EBFu." };
  }
  room.pendingVerdict.votes[voterId] = choice;
  const eligibleCount = room.players.filter(
    (p) => p.alive && p.id !== room.pendingVerdict.nomineeId
  ).length;
  const allVoted = Object.keys(room.pendingVerdict.votes).length >= eligibleCount;
  return { ok: true, allVoted };
}
function resolveVerdictVote(room) {
  const pv = room.pendingVerdict;
  if (!pv) {
    room.phase = "VOTE_RESULT";
    return {
      outcome: "NO_LYNCH",
      reports: [],
      pendingHunters: [],
      tannerWon: null,
      spareCount: 0,
      executeCount: 0,
      nomineeName: ""
    };
  }
  let executeCount = 0;
  let spareCount = 0;
  for (const [voterId, choice] of Object.entries(pv.votes)) {
    const voter = room.players.find((p) => p.id === voterId && p.alive && p.id !== pv.nomineeId);
    if (!voter) continue;
    if (choice === "execute") executeCount += 1;
    else spareCount += 1;
  }
  const nominee = room.players.find((p) => p.id === pv.nomineeId && p.alive) ?? null;
  const shouldExecute = Boolean(nominee) && executeCount > spareCount;
  room.voteHistory.push({
    day: room.dayNumber,
    isRevote: room.dayVotes.isRevote,
    lynchedName: shouldExecute && nominee ? nominee.name : null,
    skipCount: pv.skipCount,
    votes: pv.recordedVotes
  });
  room.phase = "VOTE_RESULT";
  room.pendingVerdict = null;
  if (!shouldExecute || !nominee) {
    const message2 = `C\u1EA3 l\xE0ng \u0111\xE3 ch\u1ECDn tha m\u1EA1ng cho ${pv.nomineeName}! (S\u1ED1ng: ${spareCount} \xB7 Ch\u1EBFt: ${executeCount})`;
    room.lastVoteResult = {
      lynchedId: null,
      lynchedName: null,
      tiedIds: [],
      tally: pv.tally,
      skipCount: pv.skipCount,
      message: message2
    };
    room.narrationText = message2;
    addLog(room, "vote", message2);
    return {
      outcome: "NO_LYNCH",
      reports: [],
      pendingHunters: [],
      tannerWon: null,
      spareCount,
      executeCount,
      nomineeName: pv.nomineeName
    };
  }
  const message = `Ph\xE1n quy\u1EBFt cu\u1ED1i c\xF9ng: treo c\u1ED5 ${nominee.name}! (Ch\u1EBFt: ${executeCount} \xB7 S\u1ED1ng: ${spareCount})`;
  room.lastVoteResult = {
    lynchedId: nominee.id,
    lynchedName: nominee.name,
    tiedIds: [],
    tally: pv.tally,
    skipCount: pv.skipCount,
    message
  };
  room.narrationText = message;
  addLog(room, "vote", message);
  if (nominee.role === "elder" && room.config.elderLynchDisablesPowers) {
    room.villagePowersDisabled = true;
    addLog(
      room,
      "ability",
      `Gi\xE0 l\xE0ng ${nominee.name} b\u1ECB treo c\u1ED5 oan u\u1ED5ng! N\u0103ng l\u1EF1c \u0111\u1EB7c bi\u1EC7t c\u1EE7a phe D\xE2n \u0111\xE3 b\u1ECB phong \u1EA5n.`
    );
  }
  const { reports, pendingHunters } = applyDeathWithCascades(
    room,
    [{ playerId: nominee.id, cause: "VILLAGE_LYNCH" }],
    "DAY"
  );
  const tannerWon = nominee.role === "tanner" ? nominee : null;
  return {
    outcome: "LYNCHED",
    reports,
    pendingHunters,
    tannerWon,
    spareCount,
    executeCount,
    nomineeName: nominee.name
  };
}
function submitHunterShot(room, hunterId, targetId) {
  if (room.phase !== "DEATH_RESOLUTION" || !room.pendingDeathResolution) {
    return { ok: false, error: "Hi\u1EC7n kh\xF4ng \u1EDF pha b\u1EAFn c\u1EE7a Th\u1EE3 s\u0103n." };
  }
  const activeHunterId = room.pendingDeathResolution.queue[0];
  if (activeHunterId !== hunterId) {
    return { ok: false, error: "Kh\xF4ng ph\u1EA3i l\u01B0\u1EE3t b\u1EAFn c\u1EE7a b\u1EA1n." };
  }
  const hunter = room.players.find((p) => p.id === hunterId);
  if (!hunter || hunter.role !== "hunter" || hunter.hunterFired) {
    return { ok: false, error: "Th\u1EE3 s\u0103n \u0111\xE3 s\u1EED d\u1EE5ng ph\xE1t \u0111\u1EA1n." };
  }
  hunter.hunterFired = true;
  room.pendingDeathResolution.queue.shift();
  if (targetId === "skip") {
    addLog(room, "ability", `Th\u1EE3 s\u0103n ${hunter.name} ch\u1ECDn bu\xF4ng s\xFAng trong im l\u1EB7ng.`);
    return { ok: true, reports: [], extraHunters: [] };
  }
  const target = room.players.find((p) => p.id === targetId && p.alive);
  if (!target) {
    return { ok: false, error: "M\u1EE5c ti\xEAu b\u1EAFn kh\xF4ng h\u1EE3p l\u1EC7 ho\u1EB7c \u0111\xE3 ch\u1EBFt." };
  }
  addLog(room, "death", `Ti\u1EBFng s\xFAng vang l\xEAn! Th\u1EE3 s\u0103n ${hunter.name} k\xE9o theo ${target.name}.`);
  const { reports, pendingHunters } = applyDeathWithCascades(
    room,
    [{ playerId: target.id, cause: "HUNTER_SHOT" }],
    room.lastNightDeaths.some((d) => d.playerId === hunterId) ? "NIGHT" : "DAY"
  );
  room.pendingDeathResolution.queue.push(...pendingHunters);
  room.pendingDeathResolution.summaryDeaths.push(...reports);
  return { ok: true, reports, extraHunters: pendingHunters };
}
function checkWinCondition(room, tannerLynchedWinner) {
  return evaluateWinCondition(room, tannerLynchedWinner);
}
function getAllowedChannels(room, viewer) {
  if (!viewer) return ["narrator"];
  if (room.phase === "LOBBY" || room.phase === "GAME_OVER") {
    return ["public", "narrator"];
  }
  const channels = ["public", "narrator"];
  if (!viewer.alive) {
    channels.push("dead");
  }
  const isJailed = room.phase === "NIGHT" && room.nightActions.jailerTarget === viewer.id;
  if (viewer.alive && isWolfPackMember(viewer.role) && !isJailed) {
    channels.push("wolf");
  }
  if (viewer.loverId && room.players.some((player) => player.id === viewer.loverId && player.loverId === viewer.id)) {
    channels.push("lovers");
  }
  const jailedPlayerId = room.nightActions.jailerTarget;
  if (room.phase === "NIGHT" && viewer.alive && jailedPlayerId && room.players.some((player) => player.id === jailedPlayerId && player.alive) && (viewer.role === "jailer" || viewer.id === jailedPlayerId)) {
    channels.push("jailer");
  }
  return channels;
}
function canUseVoiceChannel(room, player, channel) {
  if (!player?.alive) return false;
  if (channel === "public") return getAllowedChannels(room, player).includes("public");
  if (channel === "wolf") return canSendChatMessage(room, player, "wolf").ok;
  return canSendChatMessage(room, player, "jailer").ok;
}
function canSendChatMessage(room, player, channel) {
  if (!player) return { ok: false, error: "Kh\xF4ng t\xECm th\u1EA5y ng\u01B0\u1EDDi ch\u01A1i." };
  if (channel === "narrator") {
    return { ok: false, error: "Ch\u1EC9 qu\u1EA3n tr\xF2 \u0111\u01B0\u1EE3c g\u1EEDi v\xE0o k\xEAnh n\xE0y." };
  }
  if (room.phase === "LOBBY" || room.phase === "GAME_OVER") {
    return channel === "public" ? { ok: true } : { ok: false, error: "K\xEAnh n\xE0y ch\u1EC9 d\xF9ng trong tr\u1EADn \u0111\u1EA5u." };
  }
  if (channel === "lovers") {
    const hasLover = Boolean(player.loverId) && room.players.some((lover) => lover.id === player.loverId && lover.loverId === player.id);
    return hasLover ? { ok: true } : { ok: false, error: "Ch\u1EC9 hai ng\u01B0\u1EDDi y\xEAu nhau m\u1EDBi d\xF9ng \u0111\u01B0\u1EE3c k\xEAnh n\xE0y." };
  }
  if (channel === "jailer") {
    const jailedPlayerId = room.nightActions.jailerTarget;
    const validJailerChat = room.phase === "NIGHT" && player.alive && Boolean(jailedPlayerId) && room.players.some((jailed) => jailed.id === jailedPlayerId && jailed.alive) && (player.role === "jailer" || player.id === jailedPlayerId);
    return validJailerChat ? { ok: true } : { ok: false, error: "K\xEAnh ph\xF2ng giam ch\u1EC9 m\u1EDF cho K\u1EBB c\u1EA7m t\xF9 v\xE0 ng\u01B0\u1EDDi b\u1ECB c\u1EA7m t\xF9 trong \u0111\xEAm." };
  }
  if (channel === "dead") {
    return !player.alive ? { ok: true } : { ok: false, error: "Ch\u1EC9 ng\u01B0\u1EDDi \u0111\xE3 ch\u1EBFt m\u1EDBi d\xF9ng \u0111\u01B0\u1EE3c k\xEAnh linh h\u1ED3n." };
  }
  if (channel === "wolf") {
    if (!player.alive || !isWolfPackMember(player.role)) {
      return { ok: false, error: "B\u1EA1n kh\xF4ng thu\u1ED9c \u0111\xE0n S\xF3i." };
    }
    if (room.phase !== "NIGHT") return { ok: false, error: "K\xEAnh S\xF3i ch\u1EC9 m\u1EDF v\xE0o ban \u0111\xEAm." };
    if (room.nightActions.jailerTarget === player.id) {
      return { ok: false, error: "Ng\u01B0\u1EDDi b\u1ECB c\u1EA7m t\xF9 kh\xF4ng th\u1EC3 d\xF9ng k\xEAnh \u0110\xE0n S\xF3i." };
    }
    return { ok: true };
  }
  if (!player.alive) {
    return { ok: false, error: "Ng\u01B0\u1EDDi \u0111\xE3 ch\u1EBFt kh\xF4ng th\u1EC3 tr\xF2 chuy\u1EC7n trong k\xEAnh ng\u01B0\u1EDDi s\u1ED1ng." };
  }
  if (room.phase === "DEFENSE") {
    if (player.id === room.pendingVerdict?.nomineeId) return { ok: true };
    return { ok: false, error: "\u0110ang trong 10 gi\xE2y ph\u1EA3n bi\u1EC7n c\u1EE7a ng\u01B0\u1EDDi b\u1ECB nghi ng\u1EDD." };
  }
  if (room.phase !== "DISCUSSION" && room.phase !== "VOTING") {
    return { ok: false, error: "Ch\u1EC9 \u0111\u01B0\u1EE3c th\u1EA3o lu\u1EADn c\xF4ng khai v\xE0o ban ng\xE0y." };
  }
  return { ok: true };
}
function buildPlayerView(room, viewerId) {
  const viewer = room.players.find((p) => p.id === viewerId);
  const viewerIsWolf = viewer ? isWolfPackMember(viewer.role) : false;
  const voteCounts = {};
  const alivePlayers = room.players.filter((p) => p.alive);
  const votedCount = alivePlayers.filter((p) => Boolean(room.dayVotes.votes[p.id])).length;
  const hideVotesLive = room.config.secretVoting && room.phase === "VOTING";
  if (room.phase === "VOTING" || room.phase === "VOTE_RESULT") {
    if (!hideVotesLive) {
      for (const [voterId, targetId] of Object.entries(room.dayVotes.votes)) {
        const voter = room.players.find((p) => p.id === voterId && p.alive);
        if (voter && targetId !== "skip") {
          voteCounts[targetId] = (voteCounts[targetId] || 0) + 1;
        }
      }
    }
  }
  const players = room.players.map((p) => {
    let visibleRole = null;
    let roleTag;
    if (room.phase === "GAME_OVER") {
      visibleRole = p.role;
      roleTag = p.id === viewerId ? "SELF" : "REVEALED";
    } else if (p.id === viewerId) {
      visibleRole = p.role;
      roleTag = "SELF";
    } else if (!p.alive && room.config.revealRoleOnDeath) {
      visibleRole = p.role;
      roleTag = "REVEALED";
    } else if (viewerIsWolf && isWolfPackMember(p.role)) {
      visibleRole = p.role;
      roleTag = "WOLF_ALLY";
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
      enchantedByMe: Boolean(viewer?.role === "piper" && p.enchantedByPiper),
      hasVoted: Boolean(room.dayVotes.votes[p.id]),
      voteCount: hideVotesLive ? 0 : voteCounts[p.id] || 0,
      votedForId: room.phase === "VOTING" && !hideVotesLive || room.phase === "VOTE_RESULT" ? room.dayVotes.votes[p.id] ?? null : p.id === viewerId ? room.dayVotes.votes[p.id] ?? null : null
    };
  });
  let nightPrompt = null;
  if (room.phase === "NIGHT" && room.nightStep && viewer && viewer.alive) {
    const step = room.nightStep;
    const isActive = getActivePlayersForNightStep(room, step).some((a) => a.id === viewer.id);
    if (isActive) {
      const eligibleTargetIds = getEligibleTargetsForStep(room, viewer, step);
      const submitted = Boolean(room.nightActions.stepSubmittedBy[viewer.id]);
      const base = {
        step,
        active: true,
        submitted,
        eligibleTargetIds,
        selectCount: step === "CUPID" || step === "DETECTIVE" || step === "PIPER" ? 2 : step === "LITTLE_GIRL" || step === "ALPHA_WOLF" ? 0 : 1,
        title: "",
        instruction: ""
      };
      switch (step) {
        case "CUPID":
          base.title = "Cupid th\u1EE9c gi\u1EA5c";
          base.instruction = "Ch\u1ECDn 2 ng\u01B0\u1EDDi ch\u01A1i \u0111\u1EC3 g\u1EAFn k\u1EBFt s\u1ED1 m\u1EC7nh c\u1EB7p \u0111\xF4i (ch\u1EC9 \u0110\xEAm 1).";
          break;
        case "WILD_CHILD":
          base.title = "\u0110\u1EE9a tr\u1EBB hoang d\xE3";
          base.instruction = "Ch\u1ECDn 1 ng\u01B0\u1EDDi l\xE0m h\xECnh m\u1EABu. N\u1EBFu h\u1ECD ch\u1EBFt, b\u1EA1n s\u1EBD h\xF3a th\xE0nh Ma s\xF3i.";
          break;
        case "DOPPELGANGER":
          base.title = "K\u1EBB song tr\xF9ng";
          base.instruction = "Ch\u1ECDn 1 ng\u01B0\u1EDDi \u0111\u1EC3 sao ch\xE9p vai tr\xF2 khi h\u1ECD ng\xE3 xu\u1ED1ng.";
          break;
        case "WEREWOLF":
          base.title = "\u0110\xE0n S\xF3i s\u0103n m\u1ED3i";
          base.instruction = room.wolfDoubleKillActive ? "S\xF3i con \u0111\xE3 ng\xE3 xu\u1ED1ng! Ch\u1ECDn t\u1ED1i \u0111a 2 m\u1EE5c ti\xEAu \u0111\u1EC3 s\u0103n trong \u0111\xEAm nay." : "C\xF9ng \u0111\xE0n S\xF3i ch\u1ECDn 1 ng\u01B0\u1EDDi \u0111\u1EC3 t\u1EA5n c\xF4ng \u0111\xEAm nay.";
          base.wolfDoubleKill = room.wolfDoubleKillActive;
          base.wolfPackSelections = { ...room.nightActions.wolfVotes };
          base.wolfPackSecondarySelections = { ...room.nightActions.wolfSecondaryVotes };
          break;
        case "ALPHA_WOLF": {
          const victim = room.lastNightVictimId ? room.players.find((p) => p.id === room.lastNightVictimId) : null;
          base.title = "S\xF3i \u0111\u1EA7u \u0111\xE0n l\xE2y nhi\u1EC5m";
          base.instruction = victim ? `B\u1EA1n mu\u1ED1n l\xE2y nhi\u1EC5m ${victim.name} th\xE0nh Ma s\xF3i thay v\xEC gi\u1EBFt? (1 l\u1EA7n c\u1EA3 tr\u1EADn)` : "Ch\u01B0a c\xF3 n\u1EA1n nh\xE2n S\xF3i \u0111\u1EC3 l\xE2y nhi\u1EC5m.";
          base.wolfVictimPreview = victim ? { id: victim.id, name: victim.name } : null;
          base.alphaInfectAvailable = !viewer.alphaInfectUsed;
          break;
        }
        case "BIG_BAD_WOLF":
          base.title = "S\xF3i l\u1EDBn x\u1EA5u xa";
          base.instruction = "Ch\u01B0a c\xF3 S\xF3i n\xE0o ch\u1EBFt! Ch\u1ECDn th\xEAm 1 n\u1EA1n nh\xE2n ri\xEAng cho ri\xEAng b\u1EA1n.";
          break;
        case "LITTLE_GIRL":
          base.title = "C\xF4 b\xE9 h\xE9 m\u1EAFt";
          base.instruction = `Quy\u1EBFt \u0111\u1ECBnh ng\u1EE7 y\xEAn hay h\xE9 m\u1EAFt nh\xECn \u0111\xE0n S\xF3i (${Math.round(room.config.littleGirlSpotChance * 100)}% th\u1EA5y b\xF3ng S\xF3i \xB7 ${Math.round(room.config.littleGirlCaughtChance * 100)}% r\u1EE7i ro).`;
          break;
        case "WHITE_WOLF":
          base.title = "S\xF3i tr\u1EAFng th\u1EE9c gi\u1EA5c";
          base.instruction = "\u0110\xEAm ch\u1EB5n: b\u1EA1n c\xF3 th\u1EC3 c\u1EAFn h\u1EA1 1 Ma s\xF3i kh\xE1c ho\u1EB7c b\u1ECF qua.";
          break;
        case "SERIAL_KILLER":
          base.title = "S\xE1t nh\xE2n h\xE0ng lo\u1EA1t";
          base.instruction = "Ch\u1ECDn 1 ng\u01B0\u1EDDi \u0111\u1EC3 h\u1EA1 s\xE1t. Dao xuy\xEAn qua B\u1EA3o v\u1EC7 th\u01B0\u1EDDng (ch\u1EC9 H\u1ED9 v\u1EC7 ch\u1EB7n \u0111\u01B0\u1EE3c).";
          break;
        case "PIPER":
          base.title = "Ng\u01B0\u1EDDi th\u1ED5i s\xE1o";
          base.instruction = "Ch\u1ECDn t\u1ED1i \u0111a 2 ng\u01B0\u1EDDi ch\u01B0a b\u1ECB th\xF4i mi\xEAn \u0111\u1EC3 m\xEA ho\u1EB7c trong \u0111\xEAm nay.";
          break;
        case "GUARD":
          base.title = "B\u1EA3o v\u1EC7 d\u1EF1ng khi\xEAn";
          base.instruction = room.config.noConsecutiveGuard ? "Ch\u1ECDn 1 ng\u01B0\u1EDDi \u0111\u1EC3 b\u1EA3o v\u1EC7 kh\u1ECFi S\xF3i (kh\xF4ng tr\xF9ng \u0111\xEAm tr\u01B0\u1EDBc)." : "Ch\u1ECDn 1 ng\u01B0\u1EDDi \u0111\u1EC3 b\u1EA3o v\u1EC7 kh\u1ECFi r\u0103ng nanh S\xF3i.";
          break;
        case "DEFENDER":
          base.title = "H\u1ED9 v\u1EC7 k\u1EBFt gi\u1EDBi th\xE9p";
          base.instruction = "B\u1EA3o v\u1EC7 1 ng\u01B0\u1EDDi kh\xE1c kh\u1ECFi c\u1EA3 S\xF3i l\u1EABn S\xE1t nh\xE2n (kh\xF4ng l\u1EB7p \u0111\xEAm tr\u01B0\u1EDBc).";
          break;
        case "PRIEST":
          base.title = "M\u1EE5c s\u01B0 r\u1EA3y N\u01B0\u1EDBc th\xE1nh";
          base.instruction = "Ch\u1ECDn 1 ng\u01B0\u1EDDi s\u1ED1ng \u0111\u1EC3 thanh t\u1EA9y Ma s\xF3i (1 l\u1EA7n duy nh\u1EA5t to\xE0n tr\u1EADn).";
          base.priestWaterAvailable = !viewer.priestWaterUsed;
          break;
        case "SEER":
          base.title = "Ti\xEAn tri soi s\xE1ng";
          base.instruction = "Ch\u1ECDn 1 ng\u01B0\u1EDDi c\xF2n s\u1ED1ng \u0111\u1EC3 nh\xECn th\u1EA5u b\u1EA3n ch\u1EA5t th\u1EADt s\u1EF1.";
          break;
        case "MEDIUM":
          base.title = "G\u1ECDi h\u1ED3n linh \u1EA3nh";
          base.instruction = "Ch\u1ECDn 1 ng\u01B0\u1EDDi \u0110\xC3 CH\u1EBET \u0111\u1EC3 ki\u1EC3m tra xem h\u1ECD t\u1EEBng l\xE0 Ma s\xF3i hay kh\xF4ng.";
          break;
        case "DETECTIVE":
          base.title = "Th\xE1m t\u1EED \u0111\u1ED1i chi\u1EBFu";
          base.instruction = "Ch\u1ECDn \u0111\xFAng 2 ng\u01B0\u1EDDi c\xF2n s\u1ED1ng \u0111\u1EC3 bi\u1EBFt h\u1ECD C\xD9NG PHE hay KH\xC1C PHE.";
          break;
        case "MOON_MAIDEN":
          base.title = "Nguy\u1EC7t n\u1EEF ng\u1EE7 c\xF9ng";
          base.instruction = "Ch\u1ECDn 1 ng\u01B0\u1EDDi c\xF2n s\u1ED1ng kh\xE1c \u0111\u1EC3 v\xF4 hi\u1EC7u h\xF3a k\u1EF9 n\u0103ng ban \u0111\xEAm c\u1EE7a h\u1ECD.";
          break;
        case "JAILER":
          base.title = "K\u1EBB c\u1EA7m t\xF9 tra h\u1ECFi";
          base.instruction = "Ch\u1ECDn 1 t\xF9 nh\xE2n \u0111\u1EC3 tra h\u1ECFi. B\u1EA1n c\xF3 th\u1EC3 b\u1EAFn h\u1ECD m\u1ED9t l\u1EA7n duy nh\u1EA5t trong tr\u1EADn.";
          base.jailerShotAvailable = !viewer.jailerShotUsed;
          break;
        case "WITCH": {
          const victim = room.config.witchSeesVictim && !viewer.witchSaveUsed && room.lastNightVictimId ? room.players.find((p) => p.id === room.lastNightVictimId) : null;
          base.title = "Ph\xF9 th\u1EE7y luy\u1EC7n thu\u1ED1c";
          base.instruction = "Quy\u1EBFt \u0111\u1ECBnh d\xF9ng b\xECnh c\u1EE9u (n\u1EBFu c\xF2n) ho\u1EB7c b\xECnh \u0111\u1ED9c (xuy\xEAn m\u1ECDi l\u1EDBp khi\xEAn).";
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
    if (m.channel === "narrator" || m.channel === "public") return true;
    return allowedChannels.includes(m.channel);
  });
  const filteredLog = room.log.filter((l) => l.publicVisible || room.phase === "GAME_OVER");
  const myLover = viewer?.loverId ? room.players.find((p) => p.id === viewer.loverId) : null;
  const jailerTargetId = room.phase === "NIGHT" && room.nightActions.jailerTarget && (viewer?.role === "jailer" || room.nightActions.jailerTarget === viewerId) ? room.nightActions.jailerTarget : null;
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
    canVote: room.phase === "VOTING" && Boolean(viewer?.alive),
    myVoteTarget: room.dayVotes.votes[viewerId] ?? null,
    voteProgress: { voted: votedCount, total: alivePlayers.length },
    revoteCandidates: room.dayVotes.revoteCandidates,
    isRevote: room.dayVotes.isRevote,
    isHunterResolving: room.phase === "DEATH_RESOLUTION" && room.pendingDeathResolution?.queue[0] === viewerId,
    verdict: room.pendingVerdict && (room.phase === "DEFENSE" || room.phase === "VERDICT_VOTE") ? (() => {
      const pv = room.pendingVerdict;
      const eligible = alivePlayers.filter((p) => p.id !== pv.nomineeId);
      let executeCount = 0;
      let spareCount = 0;
      for (const p of eligible) {
        const c = pv.votes[p.id];
        if (c === "execute") executeCount += 1;
        else if (c === "spare") spareCount += 1;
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
        canVote: room.phase === "VERDICT_VOTE" && Boolean(viewer?.alive) && viewerId !== pv.nomineeId
      };
    })() : null,
    lastNightDeaths: room.lastNightDeaths,
    lastNightSavedCount: room.lastNightSavedCount,
    lastVoteResult: room.lastVoteResult,
    narrationText: room.narrationText,
    wolfDoubleKillActive: room.wolfDoubleKillActive,
    pendingDoubleKill: room.pendingDoubleKill,
    winner: room.winner,
    stats: room.stats,
    nightHistory: room.phase === "GAME_OVER" ? room.nightHistory : [],
    voteHistory: room.phase === "GAME_OVER" || !room.config.secretVoting ? room.voteHistory : [],
    log: filteredLog.slice(-80),
    chat: filteredChat.slice(-140),
    allowedChannels
  };
}
function formatMatchHighlights(room) {
  const highlights = [];
  if (room.stats.savedIds.length > 0) {
    highlights.push(`${room.stats.savedIds.length} l\u1EA7n tho\xE1t ch\u1EBFt ngo\u1EA1n m\u1EE5c trong \u0111\xEAm.`);
  }
  if (room.stats.infectedIds.length > 0) {
    highlights.push(`${room.stats.infectedIds.length} ng\u01B0\u1EDDi \u0111\xE3 bi\u1EBFn \u0111\u1ED5i th\xE0nh Ma s\xF3i.`);
  }
  if (room.stats.poisonedIds.length > 0) {
    highlights.push(`Ph\xF9 th\u1EE7y \u0111\xE3 h\u1EA1 \u0111\u1ED9c ${room.stats.poisonedIds.length} ng\u01B0\u1EDDi.`);
  }
  if (room.stats.serialKilledIds.length > 0) {
    highlights.push(`S\xE1t nh\xE2n h\xE0ng lo\u1EA1t \u0111\xE3 ra tay ${room.stats.serialKilledIds.length} l\u1EA7n.`);
  }
  if (room.stats.hunterShotIds.length > 0) {
    highlights.push(`Th\u1EE3 s\u0103n \u0111\xE3 n\u1ED5 ${room.stats.hunterShotIds.length} ph\xE1t s\xFAng ph\u1EE5c th\xF9.`);
  }
  if (room.stats.heartbreakIds.length > 0) {
    highlights.push(`L\u1EDDi nguy\u1EC1n c\u1EB7p \u0111\xF4i \u0111\xE3 k\xE9o theo ${room.stats.heartbreakIds.length} sinh m\u1EA1ng.`);
  }
  if (room.stats.lynchedIds.length > 0) {
    highlights.push(`Ng\xF4i l\xE0ng \u0111\xE3 treo c\u1ED5 t\u1ED5ng c\u1ED9ng ${room.stats.lynchedIds.length} nghi ph\u1EA1m.`);
  }
  if (highlights.length === 0) {
    highlights.push("M\u1ED9t v\xE1n \u0111\u1EA5u \u0111\u1EA7y c\xE2n n\xE3o trong s\u01B0\u01A1ng m\xF9.");
  }
  return highlights;
}

// server/botAI.ts
var BOT_NAMES = [
  "L\xE2m",
  "Th\u1EA3o",
  "Khang",
  "Vy",
  "H\u1EA3i",
  "Ng\u1ECDc",
  "Ph\xFAc",
  "Tr\xE2m",
  "\u0110\u1EA1t",
  "Qu\u1EF3nh",
  "T\xF9ng",
  "H\xE2n",
  "Long",
  "Ch\xE2u",
  "S\u01A1n",
  "Minh"
];
var DISCUSSION_LINES_DAY_1 = [
  "\u0110\xEAm qua h\u01A1i l\u1EA1, m\u1ECDi ng\u01B0\u1EDDi nh\u1EDB l\u1EA1i xem ai im l\u1EB7ng nh\u1EA5t nh\xE9.",
  "M\xECnh l\xE0 d\xE2n th\u01B0\u1EDDng th\xF4i, ai c\xF3 manh m\u1ED1i g\xEC c\u1EE9 l\xEAn ti\u1EBFng s\u1EDBm.",
  "Khoan h\xE3y v\u1ED9i treo c\u1ED5, \u0111\u1EC3 nghe th\xEAm v\xE0i \xFD ki\u1EBFn \u0111\xE3.",
  "N\u1EBFu Ti\xEAn tri soi \u0111\u01B0\u1EE3c ai th\xEC b\xE1o kh\xE9o \u0111\u1EC3 B\u1EA3o v\u1EC7 c\xF2n bi\u1EBFt \u0111\u01B0\u1EDDng.",
  "Kh\xF4ng kh\xED l\xE0ng h\xF4m nay c\u0103ng th\u1EADt, c\xF3 v\u1EBB b\u1EA7y S\xF3i gi\u1EA5u m\xECnh k\u1EF9 \u0111\u1EA5y."
];
var DISCUSSION_LINES_LATER = [
  "M\u1ECDi ng\u01B0\u1EDDi xem l\u1EA1i l\u01B0\u1EE3t b\u1ECF phi\u1EBFu h\xF4m tr\u01B0\u1EDBc \u0111i, c\xF3 d\u1EA5u hi\u1EC7u b\xEAnh nhau \u0111\u1EA5y.",
  "T\xF4i nghi ng\u1EDD ai hay \u0111\u1ED5i gi\u1ECDng gi\u1EEFa l\xFAc th\u1EA3o lu\u1EADn.",
  "H\xF4m nay n\xEAn ch\u1ED1t s\u1EDBm m\u1ED9t c\xE1i t\xEAn r\xF5 r\xE0ng ch\u1EE9 \u0111\u1EEBng h\xF2a phi\u1EBFu n\u1EEFa.",
  "Gi\u1EEF b\xECnh t\u0129nh n\xE0o, ch\u1EC9 c\u1EA7n b\u1EAFt tr\xFAng m\u1ED9t con S\xF3i l\xE0 th\u1EBF tr\u1EADn xoay ngay.",
  "Ai ch\u01B0a gi\u1EA3i tr\xECnh h\xE0nh \u0111\u1ED9ng \u0111\xEAm qua th\xEC n\xF3i ng\u1EAFn g\u1ECDn xem n\xE0o."
];
function pickRandom(arr) {
  if (arr.length === 0) return null;
  return arr[Math.floor(Math.random() * arr.length)] ?? null;
}
function pickBotIdentity(existingPlayers) {
  const usedNames = new Set(existingPlayers.map((p) => p.name.toLowerCase()));
  const usedAvatars = new Set(existingPlayers.map((p) => p.avatarId));
  let name = BOT_NAMES.find((n) => !usedNames.has(`bot ${n}`.toLowerCase()));
  if (!name) {
    name = `Kh\xE1ch ${existingPlayers.filter((p) => p.isBot).length + 1}`;
  }
  const avatar = AVATAR_PRESETS.find((a) => !usedAvatars.has(a.id))?.id ?? AVATAR_PRESETS[Math.floor(Math.random() * AVATAR_PRESETS.length)].id;
  return { name: `Bot ${name}`, avatarId: avatar };
}
function chooseBotNightAction(room, bot, step) {
  const eligible = getEligibleTargetsForStep(room, bot, step);
  if (eligible.length === 0 && step !== "LITTLE_GIRL" && step !== "ALPHA_WOLF" && step !== "WITCH") {
    return { action: "skip" };
  }
  const pickNonWolf = (ids) => {
    const nonWolves = ids.filter((id) => {
      const target = room.players.find((p) => p.id === id);
      return target && !isWolfPackMember(target.role);
    });
    return pickRandom(nonWolves.length > 0 ? nonWolves : ids);
  };
  switch (step) {
    case "CUPID": {
      if (eligible.length < 2) return { action: "skip" };
      const pool = [...eligible];
      const a = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      const b = pool[Math.floor(Math.random() * pool.length)];
      return { action: "cupid", pairIds: [a, b] };
    }
    case "WILD_CHILD": {
      const t = pickRandom(eligible);
      return t ? { action: "wild_child", targetId: t } : { action: "skip" };
    }
    case "DOPPELGANGER": {
      const t = pickRandom(eligible);
      return t ? { action: "doppelganger", targetId: t } : { action: "skip" };
    }
    case "WEREWOLF": {
      const first = pickNonWolf(eligible);
      if (!first) return { action: "skip" };
      let second;
      if (room.wolfDoubleKillActive) {
        second = pickNonWolf(eligible.filter((id) => id !== first)) ?? void 0;
      }
      return { action: "wolf_bite", targetId: first, secondaryTargetId: second };
    }
    case "ALPHA_WOLF": {
      if (!bot.alphaInfectUsed && room.lastNightVictimId && Math.random() < 0.35) {
        return { action: "alpha_infect", infect: true };
      }
      return { action: "skip" };
    }
    case "BIG_BAD_WOLF": {
      const t = pickNonWolf(eligible);
      return t ? { action: "big_bad_wolf", targetId: t } : { action: "skip" };
    }
    case "LITTLE_GIRL": {
      return { action: "little_girl", peek: Math.random() < 0.4 };
    }
    case "WHITE_WOLF": {
      if (Math.random() < 0.35) {
        const t = pickRandom(eligible);
        if (t) return { action: "white_wolf", targetId: t };
      }
      return { action: "skip" };
    }
    case "SERIAL_KILLER": {
      const t = pickRandom(eligible);
      return t ? { action: "serial_killer", targetId: t } : { action: "skip" };
    }
    case "PIPER": {
      if (eligible.length === 0) return { action: "skip" };
      const pool = [...eligible];
      const picks = [];
      for (let i = 0; i < 2 && pool.length > 0; i += 1) {
        picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      }
      if (picks.length === 2) {
        return { action: "piper", pairIds: [picks[0], picks[1]] };
      }
      return { action: "piper", targetId: picks[0] };
    }
    case "GUARD": {
      const t = pickRandom(eligible);
      return t ? { action: "guard", targetId: t } : { action: "skip" };
    }
    case "DEFENDER": {
      const t = pickRandom(eligible);
      return t ? { action: "defender", targetId: t } : { action: "skip" };
    }
    case "PRIEST": {
      if (!bot.priestWaterUsed && Math.random() < 0.45) {
        const t = pickRandom(eligible);
        if (t) return { action: "priest", targetId: t };
      }
      return { action: "skip" };
    }
    case "SEER": {
      const unchecked = eligible.filter((id) => !bot.seerChecks.some((c) => c.targetId === id));
      const t = pickRandom(unchecked.length > 0 ? unchecked : eligible);
      return t ? { action: "seer", targetId: t } : { action: "skip" };
    }
    case "MEDIUM": {
      const t = pickRandom(eligible);
      return t ? { action: "medium", targetId: t } : { action: "skip" };
    }
    case "DETECTIVE": {
      if (eligible.length < 2) return { action: "skip" };
      const pool = [...eligible];
      const a = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      const b = pool[Math.floor(Math.random() * pool.length)];
      return { action: "detective", pairIds: [a, b] };
    }
    case "MOON_MAIDEN": {
      const t = pickRandom(eligible);
      return t ? { action: "moon_maiden", targetId: t } : { action: "skip" };
    }
    case "JAILER": {
      const t = pickNonWolf(eligible);
      return t ? { action: "jailer", targetId: t, shoot: !bot.jailerShotUsed && Math.random() < 0.1 } : { action: "skip" };
    }
    case "WITCH": {
      const victimId = room.lastNightVictimId;
      const canSave = !bot.witchSaveUsed && Boolean(victimId) && (room.config.witchCanSelfSave || victimId !== bot.id);
      const save = canSave && Math.random() < 0.55;
      let poisonTargetId = null;
      const canPoison = !bot.witchPoisonUsed && eligible.length > 0 && (!save || room.config.witchCanUseBothSameNight);
      if (canPoison && Math.random() < 0.25) {
        poisonTargetId = pickRandom(eligible);
      }
      return { action: "witch", save, poisonTargetId };
    }
    default:
      return { action: "skip" };
  }
}
function chooseBotVoteTarget(room, bot) {
  const candidates = room.players.filter((p) => {
    if (!p.alive) return false;
    if (!room.config.allowSelfVote && p.id === bot.id) return false;
    if (room.dayVotes.revoteCandidates && !room.dayVotes.revoteCandidates.includes(p.id)) {
      return false;
    }
    return true;
  });
  if (candidates.length === 0) return "skip";
  if (Math.random() < 0.12) return "skip";
  if (isWolfPackMember(bot.role)) {
    const outsiders = candidates.filter((p) => !isWolfPackMember(p.role));
    if (outsiders.length > 0 && Math.random() < 0.85) {
      return pickRandom(outsiders).id;
    }
  }
  if (bot.role === "seer") {
    const spotted = candidates.find(
      (p) => bot.seerChecks.some((c) => c.targetId === p.id && c.isWolf)
    );
    if (spotted && Math.random() < 0.8) {
      return spotted.id;
    }
  }
  return pickRandom(candidates).id;
}
function chooseBotHunterTarget(room, bot) {
  const aliveOthers = room.players.filter((p) => p.alive && p.id !== bot.id);
  if (aliveOthers.length === 0) return "skip";
  if (isWolfPackMember(bot.role)) {
    const outsiders = aliveOthers.filter((p) => !isWolfPackMember(p.role));
    if (outsiders.length > 0) return pickRandom(outsiders).id;
  }
  return pickRandom(aliveOthers).id;
}
function pickBotDiscussionLine(room, bot) {
  if (bot.role === "seer") {
    const spottedOutsider = bot.seerChecks.find((c) => {
      if (!c.isWolf) return false;
      return room.players.some((p) => p.id === c.targetId && p.alive);
    });
    if (spottedOutsider && Math.random() < 0.65) {
      return `M\u1ECDi ng\u01B0\u1EDDi ch\xFA \xFD gi\xFAp m\xECnh: t\xF4i th\u1EA5y ${spottedOutsider.targetName} r\u1EA5t \u0111\xE1ng ng\u1EDD!`;
    }
  }
  const pool = room.dayNumber <= 1 ? DISCUSSION_LINES_DAY_1 : DISCUSSION_LINES_LATER;
  return pickRandom(pool) ?? DISCUSSION_LINES_DAY_1[0];
}
var DEFENSE_LINES = [
  "Khoan \u0111\xE3 m\u1ECDi ng\u01B0\u1EDDi \u01A1i! T\xF4i th\u1EADt s\u1EF1 kh\xF4ng ph\u1EA3i S\xF3i \u0111\xE2u, tha cho t\xF4i l\u1EA7n n\xE0y \u0111i!",
  "N\u1EBFu treo c\u1ED5 t\xF4i b\xE2y gi\u1EDD l\xE0 c\u1EA3 l\xE0ng m\u1EAFc b\u1EABy \u0111\xE0n S\xF3i \u0111\xF3! Tin t\xF4i m\u1ED9t \u0111\xEAm n\u1EEFa th\xF4i!",
  "T\xF4i v\u1EABn lu\xF4n gi\xFAp l\xE0ng ph\xE2n t\xEDch t\u1EEB \u0111\u1EA7u m\xE0, xin m\u1ECDi ng\u01B0\u1EDDi ch\u1ECDn S\u1ED0NG cho t\xF4i!",
  "M\u1ECDi ng\u01B0\u1EDDi xem k\u1EF9 l\u1EA1i ng\u01B0\u1EDDi k\xEDch \u0111\u1ED9ng phi\u1EBFu v\u1EEBa r\u1ED3i \u0111i, \u0111\u1EEBng v\u1ED9i k\u1EBFt t\u1ED9i oan t\xF4i!"
];
function pickBotDefenseLine(_room, bot) {
  if (bot.role === "seer") {
    return "D\u1EEBng l\u1EA1i! T\xF4i ch\xEDnh l\xE0 Ti\xEAn tri c\u1EE7a l\xE0ng, treo c\u1ED5 t\xF4i l\xE0 m\u1EA5t l\u1EE3i th\u1EBF l\u1EDBn \u0111\u1EA5y!";
  }
  if (bot.role === "guard" || bot.role === "defender") {
    return "\u0110\u1EEBng treo c\u1ED5 t\xF4i! T\xF4i \u0111ang \xE2m th\u1EA7m b\u1EA3o v\u1EC7 m\u1ECDi ng\u01B0\u1EDDi m\u1ED7i \u0111\xEAm \u0111\u1EA5y!";
  }
  if (bot.role === "witch") {
    return "Khoan \u0111\xE3! T\xF4i c\xF2n gi\u1EEF thu\u1ED1c c\u1EE9u v\xE0 thu\u1ED1c \u0111\u1ED9c, tha m\u1EA1ng cho t\xF4i \u0111\u1EC3 gi\xFAp l\xE0ng!";
  }
  if (bot.role === "tanner") {
    return "Th\xF4i t\xF9y m\u1ECDi ng\u01B0\u1EDDi \u0111\u1EA5y, mu\u1ED1n l\xE0m g\xEC th\xEC c\u1EE9 l\xE0m \u0111i...";
  }
  return pickRandom(DEFENSE_LINES) ?? DEFENSE_LINES[0];
}
function chooseBotVerdict(room, bot, nomineeId) {
  const nominee = room.players.find((p) => p.id === nomineeId);
  if (!nominee) return "spare";
  if (bot.loverId === nomineeId) return "spare";
  if (isWolfPackMember(bot.role)) {
    if (isWolfPackMember(nominee.role)) return Math.random() < 0.85 ? "spare" : "execute";
    return Math.random() < 0.72 ? "execute" : "spare";
  }
  if (bot.role === "seer") {
    const check = bot.seerChecks.find((c) => c.targetId === nomineeId);
    if (check) return check.isWolf ? "execute" : "spare";
  }
  return Math.random() < 0.6 ? "execute" : "spare";
}

// server/narrator.ts
import { GoogleGenAI } from "@google/genai";
var apiKey = process.env.GEMINI_API_KEY;
var validApiKey = apiKey && apiKey !== "MY_GEMINI_API_KEY" ? apiKey : null;
var ai = validApiKey ? new GoogleGenAI({
  apiKey: validApiKey,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } }
}) : null;
var audioAi = validApiKey ? new GoogleGenAI({
  apiKey: validApiKey,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } }
}) : null;
var TTS_CACHE_MAX = 45;
var ttsCache = /* @__PURE__ */ new Map();
function fallbackLine(ctx) {
  switch (ctx.event) {
    case "GAME_START":
      return "Ch\xE0o m\u1EEBng c\u1EA3 nh\xE0 \u0111\u1EBFn v\u1EDBi Ma S\xF3i nha! Xem k\u1EF9 l\xE1 b\xE0i b\xED m\u1EADt c\u1EE7a m\xECnh r\u1ED3i chu\u1EA9n b\u1ECB b\u01B0\u1EDBc v\xE0o v\xE1n \u0111\u1EA5u th\u1EADt vui nh\xE9!";
    case "NIGHT_START":
      return "M\u1ECDi ng\u01B0\u1EDDi nh\u1EAFm m\u1EAFt ngh\u1EC9 ng\u01A1i m\u1ED9t ch\xFAt n\xE0o, m\xE0n \u0111\xEAm v\u1EEBa b\u1EAFt \u0111\u1EA7u r\u1ED3i nh\xE9!";
    case "DAWN_DEATH":
      return `Tr\u1EDDi s\xE1ng r\u1ED3i c\u1EA3 nh\xE0 \u01A1i! Ti\u1EBFc qu\xE1, \u0111\xEAm qua ${ctx.names?.join(", ") ?? "m\u1ED9t ng\u01B0\u1EDDi b\u1EA1n"} \u0111\xE3 ph\u1EA3i t\u1EA1m bi\u1EC7t ng\xF4i l\xE0ng r\u1ED3i.`;
    case "DAWN_PEACE":
      return "Ch\xE0o bu\u1ED5i s\xE1ng tuy\u1EC7t v\u1EDDi! H\xF4m nay th\u1EADt b\xECnh y\xEAn, kh\xF4ng ai b\u1ECB lo\u1EA1i h\u1EBFt nha!";
    case "VOTE_LYNCH":
      return `C\u1EA3 l\xE0ng \u0111\xE3 ch\u1ED1t phi\u1EBFu r\u1ED3i! T\u1EA1m bi\u1EC7t ${ctx.names?.[0] ?? "b\u1EA1n \u1EA5y"} nh\xE9, h\u1EB9n g\u1EB7p l\u1EA1i \u1EDF v\xE1n sau nha!`;
    case "VOTE_TIE":
      return "\xD4i h\xF2a phi\u1EBFu r\u1ED3i n\xE8! H\xF4m nay ch\u01B0a ai ph\u1EA3i r\u1EDDi kh\u1ECFi l\xE0ng \u0111\xE2u nha!";
    case "GAME_OVER":
      return `V\xE1n \u0111\u1EA5u kh\xE9p l\u1EA1i r\u1ED3i! Ch\xFAc m\u1EEBng ${ctx.winnerTitle ?? "ng\u01B0\u1EDDi chi\u1EBFn th\u1EAFng"} nh\xE9, qu\xE1 xu\u1EA5t s\u1EAFc lu\xF4n!`;
  }
}
async function generateNarration(ctx, enabled) {
  if (!enabled || !ai) {
    return fallbackLine(ctx);
  }
  const prompt = `S\u1EF1 ki\u1EC7n Ma S\xF3i: ${ctx.event}, ng\xE0y ${ctx.dayNumber}. T\xEAn li\xEAn quan: ${ctx.names?.join(", ") || "kh\xF4ng c\xF3"}. K\u1EBFt qu\u1EA3: ${ctx.winnerTitle || ""}. H\xE3y vi\u1EBFt 1\u20132 c\xE2u l\u1EDDi d\u1EABn ti\u1EBFng Vi\u1EC7t t\u1EF1 nhi\xEAn, vui t\u01B0\u01A1i, h\xE0o h\u1EE9ng nh\u01B0 qu\u1EA3n tr\xF2 ch\u01A1i c\xF9ng b\u1EA1n b\xE8 (d\u01B0\u1EDBi 35 t\u1EEB), kh\xF4ng d\xF9ng markdown hay emoji.`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const interaction = await Promise.race([
      ai.interactions.create({
        model: "gemini-helium",
        input: prompt,
        system_instruction: "B\u1EA1n l\xE0 n\u1EEF qu\u1EA3n tr\xF2 vui t\xEDnh, th\xE2n thi\u1EC7n, duy\xEAn d\xE1ng c\u1EE7a game Ma S\xF3i. N\xF3i chuy\u1EC7n t\u1EF1 nhi\xEAn, g\u1EA7n g\u0169i, t\u01B0\u01A1i vui nh\u01B0 host ch\u01A1i party game c\xF9ng b\u1EA1n b\xE8, tuy\u1EC7t \u0111\u1ED1i kh\xF4ng s\u1EBFn hay c\u1EE9ng nh\u1EAFc ki\u1EC3u AI.",
        generation_config: { thinking_level: "minimal" },
        store: false
      }),
      new Promise(
        (_, reject) => setTimeout(() => reject(new Error("narration_timeout")), 3500)
      )
    ]);
    clearTimeout(timer);
    const text = interaction.output_text?.trim();
    if (text && text.length > 8) {
      return text.replace(/["*#`]/g, "");
    }
  } catch {
  }
  return fallbackLine(ctx);
}
async function synthesizeNarrationSpeech(rawText) {
  if (!audioAi) return null;
  const text = String(rawText || "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 260);
  if (text.length < 3) return null;
  const cached = ttsCache.get(text);
  if (cached) {
    ttsCache.delete(text);
    ttsCache.set(text, cached);
    return cached;
  }
  try {
    const interaction = await Promise.race([
      audioAi.interactions.create({
        model: "gemini-3.8-flash-lite-tts",
        input: [
          {
            type: "text",
            text,
            annotations: [
              {
                type: "speech_metadata",
                style: "Cheerful, lively, warm young Vietnamese female party game host talking to friends, smiling bright energy, natural expressive conversational intonation, playful and fun, not robotic, normal brisk speaking pace"
              }
            ]
          }
        ],
        response_format: { type: "audio" },
        generation_config: {
          speech_config: [
            {
              language: "vi-VN",
              voice: "Zephyr"
            }
          ]
        },
        store: false
      }),
      new Promise(
        (_, reject) => setTimeout(() => reject(new Error("tts_timeout")), 9e3)
      )
    ]);
    const audio = interaction.output_audio;
    if (audio?.data) {
      const result = {
        audioBase64: audio.data,
        mimeType: audio.mime_type || "audio/wav"
      };
      if (ttsCache.size >= TTS_CACHE_MAX) {
        const oldestKey = ttsCache.keys().next().value;
        if (oldestKey !== void 0) ttsCache.delete(oldestKey);
      }
      ttsCache.set(text, result);
      return result;
    }
  } catch {
  }
  return null;
}

// server/gameManager.ts
var DEFAULT_DATA_DIR2 = path2.resolve(process.cwd(), "data");
var HISTORY_DIR = path2.resolve(process.env.DATA_DIR || DEFAULT_DATA_DIR2);
var HISTORY_FILE = path2.join(HISTORY_DIR, "match-history.json");
var DEFAULT_HISTORY_FILE = path2.join(DEFAULT_DATA_DIR2, "match-history.json");
var MAX_HISTORY = 60;
var MAX_CHAT_LEN = 320;
var MAX_NAME_LEN = 22;
function sanitizeText(input, maxLen) {
  if (typeof input !== "string") return "";
  return input.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, maxLen);
}
function generateRoomCode(existing) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 100; attempt += 1) {
    let code = "";
    for (let i = 0; i < 6; i += 1) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!existing.has(code)) return code;
  }
  return crypto2.randomBytes(3).toString("hex").toUpperCase();
}
function cloneDefaultConfig() {
  return {
    ...DEFAULT_RULE_CONFIG,
    roles: { ...DEFAULT_RULE_CONFIG.roles }
  };
}
function sanitizeRuleConfig(input, base) {
  const next = {
    ...base,
    roles: { ...base.roles }
  };
  if (typeof input.roomName === "string") {
    const clean = sanitizeText(input.roomName, 36);
    if (clean) next.roomName = clean;
  }
  if (input.roles && typeof input.roles === "object") {
    for (const id of ROLE_IDS) {
      const val = Number(input.roles[id]);
      if (Number.isFinite(val)) {
        next.roles[id] = Math.max(0, Math.min(10, Math.floor(val)));
      }
    }
  }
  const clampNum = (v, min, max, fb) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.floor(n))) : fb;
  };
  if (input.minPlayers !== void 0) next.minPlayers = clampNum(input.minPlayers, 4, 16, base.minPlayers);
  if (input.maxPlayers !== void 0) next.maxPlayers = clampNum(input.maxPlayers, 4, 16, base.maxPlayers);
  if (next.minPlayers > next.maxPlayers) next.minPlayers = next.maxPlayers;
  if (input.discussionDuration !== void 0) next.discussionDuration = clampNum(input.discussionDuration, 20, 300, base.discussionDuration);
  if (input.votingDuration !== void 0) next.votingDuration = clampNum(input.votingDuration, 15, 180, base.votingDuration);
  if (input.nightStepDuration !== void 0) next.nightStepDuration = clampNum(input.nightStepDuration, 10, 90, base.nightStepDuration);
  if (input.roleRevealDuration !== void 0) next.roleRevealDuration = clampNum(input.roleRevealDuration, 4, 20, base.roleRevealDuration);
  if (input.announcementDuration !== void 0) next.announcementDuration = clampNum(input.announcementDuration, 3, 20, base.announcementDuration);
  const boolKeys = [
    "isPublic",
    "noConsecutiveGuard",
    "guardCanSelfProtect",
    "witchCanSelfSave",
    "witchCanUseBothSameNight",
    "witchSeesVictim",
    "elderHasTwoLives",
    "elderLynchDisablesPowers",
    "littleGirlEnabled",
    "wolfCubTriggersDoubleKill",
    "allowVoteChange",
    "allowSelfVote",
    "secretVoting",
    "revealRoleOnDeath",
    "aiNarrationEnabled"
  ];
  for (const key of boolKeys) {
    if (typeof input[key] === "boolean") {
      next[key] = input[key];
    }
  }
  if (input.tieRule === "no_lynch" || input.tieRule === "random" || input.tieRule === "revote") {
    next.tieRule = input.tieRule;
  }
  return next;
}
var GameManager = class {
  constructor(io, authStore) {
    this.rooms = /* @__PURE__ */ new Map();
    this.timers = /* @__PURE__ */ new Map();
    this.botTimers = /* @__PURE__ */ new Map();
    this.socketToPlayer = /* @__PURE__ */ new Map();
    this.playerToSocket = /* @__PURE__ */ new Map();
    this.voiceChannelByPlayer = /* @__PURE__ */ new Map();
    this.rateLimits = /* @__PURE__ */ new Map();
    this.history = [];
    this.io = io;
    this.authStore = authStore;
    this.loadHistory();
  }
  checkRateLimit(socketId, maxPerSec = 10, buckets = this.rateLimits) {
    const now = Date.now();
    const list = (buckets.get(socketId) ?? []).filter((ts) => now - ts < 1e3);
    if (list.length >= maxPerSec) {
      buckets.set(socketId, list);
      return false;
    }
    list.push(now);
    buckets.set(socketId, list);
    return true;
  }
  loadHistory() {
    try {
      const sourceFile = fs2.existsSync(HISTORY_FILE) ? HISTORY_FILE : DEFAULT_HISTORY_FILE;
      if (fs2.existsSync(sourceFile)) {
        const raw = fs2.readFileSync(sourceFile, "utf8");
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.history = parsed.slice(0, MAX_HISTORY);
        }
      }
    } catch (error) {
      console.error("Failed to load match history:", error);
      this.history = [];
    }
  }
  saveHistory(record) {
    this.history.unshift(record);
    this.history = this.history.slice(0, MAX_HISTORY);
    try {
      fs2.mkdirSync(HISTORY_DIR, { recursive: true });
      fs2.writeFileSync(HISTORY_FILE, JSON.stringify(this.history, null, 2), "utf8");
    } catch (error) {
      console.error("Failed to persist match history:", error);
    }
  }
  getHistory() {
    return this.history;
  }
  getPublicRooms() {
    const list = [];
    for (const room of this.rooms.values()) {
      if (!room.config.isPublic || room.phase !== "LOBBY") continue;
      const host = room.players.find((p) => p.id === room.hostId);
      list.push({
        roomCode: room.roomCode,
        roomName: room.config.roomName,
        hostName: host?.name ?? "Ch\u1EE7 ph\xF2ng",
        playerCount: room.players.length,
        maxPlayers: room.config.maxPlayers,
        configuredRoles: ROLE_IDS.reduce((s, id) => s + (room.config.roles[id] || 0), 0),
        phase: room.phase
      });
    }
    return list.sort((a, b) => b.playerCount - a.playerCount);
  }
  getRoomSummary(roomCode) {
    const code = roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return null;
    return {
      roomCode: room.roomCode,
      roomName: room.config.roomName,
      phase: room.phase,
      playerCount: room.players.length,
      maxPlayers: room.config.maxPlayers,
      configCount: ROLE_IDS.reduce((s, id) => s + (room.config.roles[id] || 0), 0)
    };
  }
  clearTimer(roomCode) {
    const t = this.timers.get(roomCode);
    if (t) {
      clearTimeout(t);
      this.timers.delete(roomCode);
    }
  }
  clearBotTimers(roomCode) {
    const list = this.botTimers.get(roomCode);
    if (list) {
      list.forEach((h) => clearTimeout(h));
      this.botTimers.delete(roomCode);
    }
  }
  scheduleBotTimer(room, delayMs, fn) {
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
  scheduleBotNightActions(room) {
    this.clearBotTimers(room.roomCode);
    if (room.phase !== "NIGHT" || !room.nightStep) return;
    const step = room.nightStep;
    const activeBots = getActivePlayersForNightStep(room, step).filter((p) => p.isBot && p.alive);
    activeBots.forEach((bot, idx) => {
      const delay = 650 + idx * 350 + Math.floor(Math.random() * 450);
      this.scheduleBotTimer(room, delay, () => {
        if (room.phase !== "NIGHT" || room.nightStep !== step) return;
        const freshBot = room.players.find((p) => p.id === bot.id);
        if (!freshBot || !freshBot.alive) return;
        if (room.nightActions.stepSubmittedBy[freshBot.id] && step !== "WEREWOLF") return;
        const action = chooseBotNightAction(room, freshBot, step);
        let res = submitNightAction(room, freshBot.id, action);
        if (!res.ok) {
          res = submitNightAction(room, freshBot.id, { action: "skip" });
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
  scheduleBotDiscussionChat(room) {
    this.clearBotTimers(room.roomCode);
    if (room.phase !== "DISCUSSION") return;
    const aliveBots = room.players.filter((p) => p.isBot && p.alive);
    if (aliveBots.length === 0) return;
    const speakers = [...aliveBots].sort(() => Math.random() - 0.5).slice(0, Math.min(3, aliveBots.length));
    speakers.forEach((bot, idx) => {
      const delay = 1400 + idx * 2400 + Math.floor(Math.random() * 1200);
      this.scheduleBotTimer(room, delay, () => {
        if (room.phase !== "DISCUSSION") return;
        const fresh = room.players.find((p) => p.id === bot.id);
        if (!fresh || !fresh.alive) return;
        room.chat.push({
          id: makeId("msg"),
          channel: "public",
          senderId: fresh.id,
          senderName: fresh.name,
          senderAvatarId: fresh.avatarId,
          text: pickBotDiscussionLine(room, fresh),
          timestamp: Date.now()
        });
        if (room.chat.length > 260) room.chat = room.chat.slice(-260);
        this.broadcastRoom(room);
      });
    });
  }
  scheduleBotVotes(room) {
    this.clearBotTimers(room.roomCode);
    if (room.phase !== "VOTING") return;
    const aliveBots = room.players.filter((p) => p.isBot && p.alive);
    aliveBots.forEach((bot, idx) => {
      const delay = 900 + idx * 450 + Math.floor(Math.random() * 650);
      this.scheduleBotTimer(room, delay, () => {
        if (room.phase !== "VOTING") return;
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
  scheduleBotDefenseChat(room) {
    this.clearBotTimers(room.roomCode);
    const pv = room.pendingVerdict;
    if (room.phase !== "DEFENSE" || !pv) return;
    const nominee = room.players.find((p) => p.id === pv.nomineeId);
    if (!nominee?.isBot || !nominee.alive) return;
    this.scheduleBotTimer(room, 2200, () => {
      if (room.phase !== "DEFENSE" || room.pendingVerdict?.nomineeId !== nominee.id) return;
      const fresh = room.players.find((p) => p.id === nominee.id);
      if (!fresh || !fresh.alive) return;
      room.chat.push({
        id: makeId("msg"),
        channel: "public",
        senderId: fresh.id,
        senderName: fresh.name,
        senderAvatarId: fresh.avatarId,
        text: pickBotDefenseLine(room, fresh),
        timestamp: Date.now()
      });
      if (room.chat.length > 260) room.chat = room.chat.slice(-260);
      this.broadcastRoom(room);
    });
  }
  scheduleBotVerdictVotes(room) {
    this.clearBotTimers(room.roomCode);
    const pv = room.pendingVerdict;
    if (room.phase !== "VERDICT_VOTE" || !pv) return;
    const otherBots = room.players.filter((p) => p.isBot && p.alive && p.id !== pv.nomineeId);
    otherBots.forEach((bot, idx) => {
      const delay = 800 + idx * 420 + Math.floor(Math.random() * 550);
      this.scheduleBotTimer(room, delay, () => {
        if (room.phase !== "VERDICT_VOTE" || !room.pendingVerdict) return;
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
  scheduleBotHunterShot(room) {
    this.clearBotTimers(room.roomCode);
    const activeId = room.pendingDeathResolution?.queue[0];
    if (room.phase !== "DEATH_RESOLUTION" || !activeId) return;
    const active = room.players.find((p) => p.id === activeId);
    if (!active?.isBot) return;
    this.scheduleBotTimer(room, 1300, () => {
      if (room.phase !== "DEATH_RESOLUTION" || room.pendingDeathResolution?.queue[0] !== activeId) return;
      const targetId = chooseBotHunterTarget(room, active);
      submitHunterShot(room, activeId, targetId);
      this.clearTimer(room.roomCode);
      this.afterHunterStep(room);
    });
  }
  schedule(room, durationMs, fn) {
    this.clearTimer(room.roomCode);
    room.phaseEndsAt = Date.now() + durationMs;
    room.pausedRemainingMs = null;
    this.broadcastRoom(room);
    const handle = setTimeout(() => {
      if (room.paused) return;
      room.phaseEndsAt = null;
      fn();
    }, durationMs);
    this.timers.set(room.roomCode, handle);
  }
  pushNarratorMessage(room, text) {
    room.narrationText = text;
    room.chat.push({
      id: makeId("msg"),
      channel: "narrator",
      senderId: "narrator",
      senderName: "Qu\u1EA3n tr\xF2",
      text,
      timestamp: Date.now(),
      isSystem: true
    });
    if (room.chat.length > 260) {
      room.chat = room.chat.slice(-260);
    }
  }
  broadcastRoom(room) {
    for (const player of room.players) {
      const sockId = this.playerToSocket.get(player.id);
      if (!sockId) continue;
      const view = buildPlayerView(room, player.id);
      this.io.to(sockId).emit("room:state", view);
    }
  }
  emitError(socket, message) {
    socket.emit("room:error", { message });
  }
  async narrateAsync(room, ctx) {
    const line = await generateNarration(ctx, room.config.aiNarrationEnabled);
    if (!this.rooms.has(room.roomCode)) return;
    this.pushNarratorMessage(room, line);
    this.broadcastRoom(room);
  }
  finishGame(room, winner) {
    this.clearTimer(room.roomCode);
    this.clearBotTimers(room.roomCode);
    room.phase = "GAME_OVER";
    room.nightStep = null;
    room.winner = winner;
    room.phaseEndsAt = null;
    room.paused = false;
    addLog(room, "win", `${winner.title}: ${winner.reason}`, true);
    for (const p of room.players) {
      if (p.accountUserId) {
        this.authStore.recordMatchOutcome(p.accountUserId, winner.winnerIds.includes(p.id), winner.faction);
      }
    }
    const record = {
      id: makeId("match"),
      roomCode: room.roomCode,
      roomName: room.config.roomName,
      endedAt: Date.now(),
      daysPlayed: room.dayNumber,
      winnerFaction: winner.faction,
      winnerTitle: winner.title,
      winnerReason: winner.reason,
      players: room.players.map((p) => {
        const r = p.role ?? "villager";
        return {
          accountUserId: p.accountUserId,
          name: p.name,
          avatarId: p.avatarId,
          role: r,
          faction: ROLE_DEFINITIONS[r].faction,
          alive: p.alive,
          won: winner.winnerIds.includes(p.id),
          deathCause: p.deathCause
        };
      }),
      stats: room.stats,
      nightHistory: room.nightHistory,
      voteHistory: room.voteHistory,
      highlights: formatMatchHighlights(room)
    };
    this.saveHistory(record);
    this.broadcastRoom(room);
    void this.narrateAsync(room, {
      event: "GAME_OVER",
      dayNumber: room.dayNumber,
      winnerTitle: winner.title
    });
  }
  beginNightPhase(room) {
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
  scheduleCurrentNightStep(room) {
    if (!room.nightStep) {
      this.beginDayAnnouncement(room);
      return;
    }
    const ms = Math.max(8, room.config.nightStepDuration) * 1e3;
    this.schedule(room, ms, () => {
      this.proceedNextNightStep(room);
    });
    this.scheduleBotNightActions(room);
  }
  proceedNextNightStep(room) {
    if (room.phase !== "NIGHT") return;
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
  beginDayAnnouncement(room) {
    this.clearBotTimers(room.roomCode);
    const res = resolveNight(room);
    this.broadcastRoom(room);
    if (res.reports.length === 0) {
      void this.narrateAsync(room, { event: "DAWN_PEACE", dayNumber: room.dayNumber });
    } else {
      void this.narrateAsync(room, {
        event: "DAWN_DEATH",
        dayNumber: room.dayNumber,
        names: res.reports.map((r) => r.playerName)
      });
    }
    const dur = Math.max(4, room.config.announcementDuration) * 1e3;
    this.schedule(room, dur, () => {
      if (res.pendingHunters.length > 0) {
        this.beginHunterResolution(room, res.pendingHunters, "DISCUSSION", res.reports);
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
  beginHunterResolution(room, hunterIds, nextPhase, summaryDeaths) {
    room.phase = "DEATH_RESOLUTION";
    room.pendingDeathResolution = {
      queue: [...hunterIds],
      nextPhase,
      summaryDeaths: [...summaryDeaths]
    };
    const active = room.players.find((p) => p.id === hunterIds[0]);
    this.pushNarratorMessage(
      room,
      `Th\u1EE3 s\u0103n ${active?.name ?? ""} \u0111\xE3 g\u1EE5c ng\xE3! H\xE3y ch\u1EDD ph\xE1t s\xFAng \u0111\u1ECBnh m\u1EC7nh cu\u1ED1i c\xF9ng.`
    );
    this.broadcastRoom(room);
    this.schedule(room, 25e3, () => {
      if (room.phase === "DEATH_RESOLUTION" && room.pendingDeathResolution?.queue[0]) {
        submitHunterShot(room, room.pendingDeathResolution.queue[0], "skip");
        this.afterHunterStep(room);
      }
    });
    this.scheduleBotHunterShot(room);
  }
  afterHunterStep(room) {
    const pending = room.pendingDeathResolution;
    if (!pending) {
      this.beginDiscussion(room);
      return;
    }
    if (pending.queue.length > 0) {
      this.broadcastRoom(room);
      this.schedule(room, 25e3, () => {
        if (room.phase === "DEATH_RESOLUTION" && room.pendingDeathResolution?.queue[0]) {
          submitHunterShot(room, room.pendingDeathResolution.queue[0], "skip");
          this.afterHunterStep(room);
        }
      });
      this.scheduleBotHunterShot(room);
      return;
    }
    const nextPhase = pending.nextPhase;
    room.pendingDeathResolution = null;
    const winner = checkWinCondition(room);
    if (winner || nextPhase === "GAME_OVER") {
      if (winner) this.finishGame(room, winner);
      else this.beginDiscussion(room);
      return;
    }
    if (nextPhase === "NIGHT") {
      room.dayNumber += 1;
      this.beginNightPhase(room);
    } else {
      this.beginDiscussion(room);
    }
  }
  beginDiscussion(room) {
    room.phase = "DISCUSSION";
    room.nightStep = null;
    this.pushNarratorMessage(
      room,
      `Tr\u1EDDi s\xE1ng r\u1ED3i! \u0110\u1EBFn l\u01B0\u1EE3t c\u1EA3 l\xE0ng c\xF9ng b\xE0n th\u1EA3o s\xF4i n\u1ED5i xem ai \u0111ang kh\u1EA3 nghi nh\u1EA5t nh\xE9!`
    );
    this.schedule(room, Math.max(15, room.config.discussionDuration) * 1e3, () => {
      this.beginVoting(room);
    });
    this.broadcastRoom(room);
    this.scheduleBotDiscussionChat(room);
  }
  beginVoting(room, isRevote = false) {
    this.clearBotTimers(room.roomCode);
    room.phase = "VOTING";
    if (!isRevote) {
      room.dayVotes = createEmptyDayVotes();
    }
    this.pushNarratorMessage(
      room,
      isRevote ? "H\xF2a phi\u1EBFu r\u1ED3i nha! M\u1ECDi ng\u01B0\u1EDDi b\u1ECF phi\u1EBFu l\u1EA1i nhanh trong nh\xF3m h\xF2a nh\xE9!" : `H\u1EBFt gi\u1EDD th\u1EA3o lu\u1EADn r\u1ED3i! \u0110\u1EBFn l\u01B0\u1EE3t c\u1EA3 l\xE0ng b\u1ECF phi\u1EBFu ch\u1ECDn ra nghi ph\u1EA1m n\xE0o!`
    );
    this.schedule(room, Math.max(12, room.config.votingDuration) * 1e3, () => {
      this.finishVoting(room);
    });
    this.broadcastRoom(room);
    this.scheduleBotVotes(room);
  }
  finishVoting(room) {
    if (room.phase !== "VOTING") return;
    this.clearBotTimers(room.roomCode);
    const res = resolveDayVote(room, Math.random, { deferExecution: true });
    if (res.outcome === "REVOTE") {
      this.beginVoting(room, true);
      return;
    }
    if (res.outcome === "LYNCH_DEFENSE" && room.pendingVerdict) {
      const nomineeName = room.pendingVerdict.nomineeName;
      this.pushNarratorMessage(
        room,
        `Khoan \u0111\xE3! ${nomineeName} b\u1ECB \u0111\u01B0a ra b\u1ECF phi\u1EBFu r\u1ED3i, b\u1EA1n c\xF3 10 gi\xE2y ph\u1EA3n bi\u1EC7n cu\u1ED1i nha!`
      );
      this.broadcastRoom(room);
      this.schedule(room, 1e4, () => {
        this.beginVerdictVote(room);
      });
      this.scheduleBotDefenseChat(room);
      return;
    }
    this.broadcastRoom(room);
    void this.narrateAsync(room, { event: "VOTE_TIE", dayNumber: room.dayNumber });
    this.schedule(room, Math.max(4, room.config.announcementDuration) * 1e3, () => {
      const winner = checkWinCondition(room);
      if (winner) {
        this.finishGame(room, winner);
        return;
      }
      room.dayNumber += 1;
      this.beginNightPhase(room);
    });
  }
  beginVerdictVote(room) {
    if (room.phase !== "DEFENSE" || !room.pendingVerdict) return;
    this.clearBotTimers(room.roomCode);
    room.phase = "VERDICT_VOTE";
    this.pushNarratorMessage(
      room,
      `H\u1EBFt 10 gi\xE2y ph\u1EA3n bi\u1EC7n r\u1ED3i! \u0110\u1EBFn l\u01B0\u1EE3t m\u1ECDi ng\u01B0\u1EDDi ch\u1ECDn S\u1ED0NG hay CH\u1EBET cho ${room.pendingVerdict.nomineeName} nh\xE9!`
    );
    this.broadcastRoom(room);
    this.schedule(room, 15e3, () => {
      this.finishVerdictVote(room);
    });
    this.scheduleBotVerdictVotes(room);
  }
  finishVerdictVote(room) {
    if (room.phase !== "VERDICT_VOTE") return;
    this.clearBotTimers(room.roomCode);
    const res = resolveVerdictVote(room);
    this.broadcastRoom(room);
    if (res.outcome === "LYNCHED") {
      void this.narrateAsync(room, {
        event: "VOTE_LYNCH",
        dayNumber: room.dayNumber,
        names: res.nomineeName ? [res.nomineeName] : []
      });
    }
    this.schedule(room, Math.max(4, room.config.announcementDuration) * 1e3, () => {
      if (res.tannerWon) {
        const tannerWin = checkWinCondition(room, res.tannerWon);
        if (tannerWin) {
          this.finishGame(room, tannerWin);
          return;
        }
      }
      if (res.pendingHunters.length > 0) {
        this.beginHunterResolution(room, res.pendingHunters, "NIGHT", res.reports);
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
  createPlayer(name, avatarId, isHost, accountUserId, isBot = false) {
    return {
      id: makeId(isBot ? "bot" : "p"),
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
      sessionToken: crypto2.randomBytes(24).toString("hex")
    };
  }
  getSessionPlayer(socket) {
    const ref = this.socketToPlayer.get(socket.id);
    if (!ref) return null;
    const room = this.rooms.get(ref.roomCode);
    if (!room) return null;
    const player = room.players.find((p) => p.id === ref.playerId);
    if (!player) return null;
    return { room, player };
  }
  leaveVoiceChannel(playerId) {
    const channel = this.voiceChannelByPlayer.get(playerId);
    if (!channel) return;
    this.voiceChannelByPlayer.delete(playerId);
    const leftSocketId = this.playerToSocket.get(playerId);
    for (const [otherId, otherChannel] of this.voiceChannelByPlayer.entries()) {
      if (otherChannel !== channel) continue;
      const otherSocketId = this.playerToSocket.get(otherId);
      if (otherSocketId) {
        this.io.sockets.sockets.get(otherSocketId)?.emit("voice:peer_left", { playerId });
      }
    }
    if (leftSocketId) {
      this.io.sockets.sockets.get(leftSocketId)?.emit("voice:peer_left", { playerId });
    }
  }
  attachSocket(socket, room, player) {
    const prevSocket = this.playerToSocket.get(player.id);
    if (prevSocket && prevSocket !== socket.id) {
      this.socketToPlayer.delete(prevSocket);
    }
    this.socketToPlayer.set(socket.id, { roomCode: room.roomCode, playerId: player.id });
    this.playerToSocket.set(player.id, socket.id);
    player.connected = true;
    void socket.join(room.roomCode);
  }
  detachAndRemoveIfLobby(socket, explicitLeave) {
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
    if (explicitLeave && room.phase === "LOBBY") {
      room.players = room.players.filter((p) => p.id !== player.id);
      if (room.players.every((p) => p.isBot)) {
        this.clearTimer(room.roomCode);
        this.clearBotTimers(room.roomCode);
        this.rooms.delete(room.roomCode);
        return;
      }
      if (room.hostId === player.id) {
        const nextHost = room.players.find((p) => !p.isBot) ?? room.players[0];
        room.hostId = nextHost.id;
        nextHost.isHost = true;
        nextHost.isReady = true;
      }
      this.pushNarratorMessage(room, `${player.name} \u0111\xE3 r\u1EDDi ph\xF2ng.`);
    } else if (room.players.every((p) => p.isBot || !p.connected)) {
      setTimeout(() => {
        const latest = this.rooms.get(room.roomCode);
        if (latest && latest.players.every((p) => p.isBot || !p.connected)) {
          this.clearTimer(room.roomCode);
          this.clearBotTimers(room.roomCode);
          this.rooms.delete(room.roomCode);
        }
      }, 15 * 60 * 1e3);
    }
    this.broadcastRoom(room);
  }
  registerSocket(socket) {
    socket.on(
      "room:create",
      (payload) => {
        if (!this.checkRateLimit(socket.id, 6)) return;
        const account = this.authStore.getByToken(payload?.authToken);
        const name = sanitizeText(account?.nickname || payload?.name, MAX_NAME_LEN) || "L\u1EEF kh\xE1ch";
        const avatarId = sanitizeAvatar(account?.avatarId || payload?.avatarId, "crow");
        this.detachAndRemoveIfLobby(socket, true);
        const roomCode = generateRoomCode(new Set(this.rooms.keys()));
        const host = this.createPlayer(name, avatarId, true, account?.userId ?? null);
        const cfg = cloneDefaultConfig();
        if (payload?.roomName) {
          const cleanRoomName = sanitizeText(payload.roomName, 36);
          if (cleanRoomName) cfg.roomName = cleanRoomName;
        }
        if (typeof payload?.isPublic === "boolean") cfg.isPublic = payload.isPublic;
        if (payload?.discussionDuration !== void 0) {
          const dur = Number(payload.discussionDuration);
          if (Number.isFinite(dur)) {
            cfg.discussionDuration = Math.max(20, Math.min(300, Math.floor(dur)));
          }
        }
        const room = {
          roomCode,
          createdAt: Date.now(),
          hostId: host.id,
          phase: "LOBBY",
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
          narrationText: "Ch\xE0o m\u1EEBng \u0111\u1EBFn ng\xF4i l\xE0ng cu\u1ED1i c\xF9ng. H\xE3y m\u1EDDi b\u1EA1n b\xE8 c\xF9ng b\u01B0\u1EDBc v\xE0o b\xF3ng t\u1ED1i.",
          winner: null,
          stats: createEmptyStats(),
          nightHistory: [],
          voteHistory: [],
          log: [],
          chat: []
        };
        this.rooms.set(roomCode, room);
        this.attachSocket(socket, room, host);
        socket.emit("room:session", {
          roomCode,
          playerId: host.id,
          sessionToken: host.sessionToken
        });
        this.pushNarratorMessage(room, `${host.name} \u0111\xE3 th\u1EAFp \u0111\xE8n t\u1EA1o ph\xF2ng "${cfg.roomName}" (${roomCode}).`);
        this.broadcastRoom(room);
      }
    );
    socket.on(
      "room:join",
      (payload) => {
        if (!this.checkRateLimit(socket.id, 6)) return;
        const roomCode = sanitizeText(payload?.roomCode, 10).toUpperCase();
        const account = this.authStore.getByToken(payload?.authToken);
        const name = sanitizeText(account?.nickname || payload?.name, MAX_NAME_LEN) || "L\u1EEF kh\xE1ch";
        const avatarId = sanitizeAvatar(account?.avatarId || payload?.avatarId, "lantern");
        const room = this.rooms.get(roomCode);
        if (!room) {
          this.emitError(socket, "Kh\xF4ng t\xECm th\u1EA5y ph\xF2ng v\u1EDBi m\xE3 n\xE0y.");
          return;
        }
        if (room.phase !== "LOBBY") {
          this.emitError(socket, "Ph\xF2ng \u0111ang trong tr\u1EADn \u0111\u1EA5u. Kh\xF4ng th\u1EC3 tham gia m\u1EDBi.");
          return;
        }
        if (room.players.length >= room.config.maxPlayers) {
          this.emitError(socket, `Ph\xF2ng \u0111\xE3 \u0111\u1EA7y (${room.config.maxPlayers} ng\u01B0\u1EDDi ch\u01A1i).`);
          return;
        }
        this.detachAndRemoveIfLobby(socket, true);
        const player = this.createPlayer(name, avatarId, false, account?.userId ?? null);
        room.players.push(player);
        this.attachSocket(socket, room, player);
        socket.emit("room:session", {
          roomCode,
          playerId: player.id,
          sessionToken: player.sessionToken
        });
        this.pushNarratorMessage(room, `${player.name} \u0111\xE3 b\u01B0\u1EDBc qua c\u1ED5ng l\xE0ng.`);
        this.broadcastRoom(room);
      }
    );
    socket.on(
      "room:reconnect",
      (payload) => {
        const roomCode = sanitizeText(payload?.roomCode, 10).toUpperCase();
        const playerId = sanitizeText(payload?.playerId, 64);
        const token = sanitizeText(payload?.sessionToken, 128);
        const room = this.rooms.get(roomCode);
        if (!room) {
          socket.emit("room:reconnect_failed", { reason: "Ph\xF2ng kh\xF4ng c\xF2n t\u1ED3n t\u1EA1i." });
          return;
        }
        const player = room.players.find((p) => p.id === playerId && p.sessionToken === token);
        if (!player) {
          socket.emit("room:reconnect_failed", { reason: "Phi\xEAn k\u1EBFt n\u1ED1i \u0111\xE3 h\u1EBFt h\u1EA1n." });
          return;
        }
        this.attachSocket(socket, room, player);
        socket.emit("room:session", {
          roomCode,
          playerId: player.id,
          sessionToken: player.sessionToken
        });
        this.broadcastRoom(room);
      }
    );
    socket.on("room:leave", () => {
      const current = this.getSessionPlayer(socket);
      if (current) this.leaveVoiceChannel(current.player.id);
      this.detachAndRemoveIfLobby(socket, true);
      socket.emit("room:left");
    });
    socket.on("lobby:ready", (payload) => {
      if (!this.checkRateLimit(socket.id, 8)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.room.phase !== "LOBBY") return;
      ctx.player.isReady = ctx.player.isHost ? true : Boolean(payload?.ready);
      this.broadcastRoom(ctx.room);
    });
    socket.on("lobby:config", (payload) => {
      if (!this.checkRateLimit(socket.id, 12)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.room.phase !== "LOBBY") return;
      if (ctx.player.id !== ctx.room.hostId) {
        this.emitError(socket, "Ch\u1EC9 ch\u1EE7 ph\xF2ng m\u1EDBi c\xF3 th\u1EC3 thay \u0111\u1ED5i c\u1EA5u h\xECnh lu\u1EADt.");
        return;
      }
      if (payload?.config) {
        ctx.room.config = sanitizeRuleConfig(payload.config, ctx.room.config);
        this.broadcastRoom(ctx.room);
      }
    });
    socket.on("lobby:add_bot", (payload) => {
      if (!this.checkRateLimit(socket.id, 10)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.room.phase !== "LOBBY") return;
      if (ctx.player.id !== ctx.room.hostId) {
        this.emitError(socket, "Ch\u1EC9 ch\u1EE7 ph\xF2ng m\u1EDBi c\xF3 th\u1EC3 th\xEAm bot.");
        return;
      }
      const room = ctx.room;
      const roomLeft = Math.max(0, room.config.maxPlayers - room.players.length);
      if (roomLeft <= 0) {
        this.emitError(socket, `Ph\xF2ng \u0111\xE3 \u0111\u1EA7y (${room.config.maxPlayers} ng\u01B0\u1EDDi ch\u01A1i).`);
        return;
      }
      const requested = Math.max(1, Math.min(roomLeft, Math.floor(Number(payload?.count) || 1)));
      const addedNames = [];
      for (let i = 0; i < requested; i += 1) {
        const { name, avatarId } = pickBotIdentity(room.players);
        const bot = this.createPlayer(name, avatarId, false, null, true);
        room.players.push(bot);
        addedNames.push(name);
      }
      this.pushNarratorMessage(
        room,
        addedNames.length === 1 ? `${addedNames[0]} \u0111\xE3 b\u01B0\u1EDBc v\xE0o l\xE0ng (s\u1EB5n s\xE0ng th\u1EED nghi\u1EC7m).` : `\u0110\xE3 th\xEAm ${addedNames.length} bot v\xE0o l\xE0ng \u0111\u1EC3 th\u1EED nghi\u1EC7m.`
      );
      this.broadcastRoom(room);
    });
    socket.on("lobby:remove_bot", (payload) => {
      if (!this.checkRateLimit(socket.id, 10)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.room.phase !== "LOBBY") return;
      if (ctx.player.id !== ctx.room.hostId) {
        this.emitError(socket, "Ch\u1EC9 ch\u1EE7 ph\xF2ng m\u1EDBi c\xF3 th\u1EC3 x\xF3a bot.");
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
    socket.on("game:start", () => {
      if (!this.checkRateLimit(socket.id, 5)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      if (ctx.player.id !== ctx.room.hostId) {
        this.emitError(socket, "Ch\u1EC9 ch\u1EE7 ph\xF2ng m\u1EDBi c\xF3 th\u1EC3 b\u1EAFt \u0111\u1EA7u tr\u1EADn \u0111\u1EA5u.");
        return;
      }
      if (ctx.room.phase !== "LOBBY" && ctx.room.phase !== "GAME_OVER") return;
      this.clearBotTimers(ctx.room.roomCode);
      const result = startGame(ctx.room);
      if (!result.ok) {
        this.emitError(socket, result.error ?? "Ch\u01B0a \u0111\u1EE7 \u0111i\u1EC1u ki\u1EC7n b\u1EAFt \u0111\u1EA7u tr\u1EADn.");
        return;
      }
      this.broadcastRoom(ctx.room);
      void this.narrateAsync(ctx.room, { event: "GAME_START", dayNumber: 1 });
      this.schedule(ctx.room, Math.max(4, ctx.room.config.roleRevealDuration) * 1e3, () => {
        this.beginNightPhase(ctx.room);
      });
    });
    socket.on("game:replay_lobby", () => {
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.player.id !== ctx.room.hostId) return;
      this.clearTimer(ctx.room.roomCode);
      this.clearBotTimers(ctx.room.roomCode);
      ctx.room.phase = "LOBBY";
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
      this.pushNarratorMessage(ctx.room, "Ph\xF2ng \u0111\xE3 m\u1EDF l\u1EA1i cho v\xE1n \u0111\u1EA5u m\u1EDBi. H\xE3y nh\u1EA5n S\u1EB5n s\xE0ng!");
      this.broadcastRoom(ctx.room);
    });
    socket.on("game:pause_toggle", () => {
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.player.id !== ctx.room.hostId) return;
      const room = ctx.room;
      if (room.phase === "LOBBY" || room.phase === "GAME_OVER") return;
      if (!room.paused) {
        room.paused = true;
        room.pausedRemainingMs = room.phaseEndsAt ? Math.max(1e3, room.phaseEndsAt - Date.now()) : 1e4;
        room.phaseEndsAt = null;
        this.clearTimer(room.roomCode);
        this.clearBotTimers(room.roomCode);
        addLog(room, "system", "Ch\u1EE7 ph\xF2ng \u0111\xE3 t\u1EA1m d\u1EEBng tr\u1EADn \u0111\u1EA5u.");
      } else {
        room.paused = false;
        const remaining = room.pausedRemainingMs ?? 1e4;
        room.pausedRemainingMs = null;
        addLog(room, "system", "Tr\u1EADn \u0111\u1EA5u ti\u1EBFp t\u1EE5c.");
        this.schedule(room, remaining, () => {
          if (room.phase === "ROLE_REVEAL") this.beginNightPhase(room);
          else if (room.phase === "NIGHT") this.proceedNextNightStep(room);
          else if (room.phase === "DAY_ANNOUNCEMENT") this.beginDiscussion(room);
          else if (room.phase === "DISCUSSION") this.beginVoting(room);
          else if (room.phase === "VOTING") this.finishVoting(room);
          else if (room.phase === "DEFENSE") this.beginVerdictVote(room);
          else if (room.phase === "VERDICT_VOTE") this.finishVerdictVote(room);
          else if (room.phase === "VOTE_RESULT") {
            room.dayNumber += 1;
            this.beginNightPhase(room);
          } else if (room.phase === "DEATH_RESOLUTION") {
            if (room.pendingDeathResolution?.queue[0]) {
              submitHunterShot(room, room.pendingDeathResolution.queue[0], "skip");
              this.afterHunterStep(room);
            }
          }
        });
        if (room.phase === "NIGHT") this.scheduleBotNightActions(room);
        else if (room.phase === "DISCUSSION") this.scheduleBotDiscussionChat(room);
        else if (room.phase === "VOTING") this.scheduleBotVotes(room);
        else if (room.phase === "DEFENSE") this.scheduleBotDefenseChat(room);
        else if (room.phase === "VERDICT_VOTE") this.scheduleBotVerdictVotes(room);
        else if (room.phase === "DEATH_RESOLUTION") this.scheduleBotHunterShot(room);
      }
      this.broadcastRoom(room);
    });
    socket.on("game:skip_discussion", () => {
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || ctx.player.id !== ctx.room.hostId || ctx.room.phase !== "DISCUSSION") return;
      this.clearTimer(ctx.room.roomCode);
      this.beginVoting(ctx.room);
    });
    socket.on("night:action", (payload) => {
      if (!this.checkRateLimit(socket.id, 6)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const res = submitNightAction(ctx.room, ctx.player.id, payload);
      if (!res.ok) {
        this.emitError(socket, res.error ?? "H\xE0nh \u0111\u1ED9ng kh\xF4ng h\u1EE3p l\u1EC7.");
        return;
      }
      if (res.seerResult) {
        socket.emit("seer:result", res.seerResult);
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
    socket.on("day:vote", (payload) => {
      if (!this.checkRateLimit(socket.id, 8)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const targetId = sanitizeText(payload?.targetId, 64);
      const res = submitDayVote(ctx.room, ctx.player.id, targetId || "skip");
      if (!res.ok) {
        this.emitError(socket, res.error ?? "Kh\xF4ng th\u1EC3 b\u1ECF phi\u1EBFu.");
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
    socket.on("verdict:vote", (payload) => {
      if (!this.checkRateLimit(socket.id, 8)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const raw = payload?.choice;
      if (raw !== "execute" && raw !== "spare") {
        this.emitError(socket, "L\u1EF1a ch\u1ECDn ph\xE1n quy\u1EBFt kh\xF4ng h\u1EE3p l\u1EC7.");
        return;
      }
      const res = submitVerdictVote(ctx.room, ctx.player.id, raw);
      if (!res.ok) {
        this.emitError(socket, res.error ?? "Kh\xF4ng th\u1EC3 g\u1EEDi ph\xE1n quy\u1EBFt.");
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
    socket.on("hunter:shoot", (payload) => {
      if (!this.checkRateLimit(socket.id, 5)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const targetId = sanitizeText(payload?.targetId, 64);
      const res = submitHunterShot(ctx.room, ctx.player.id, targetId || "skip");
      if (!res.ok) {
        this.emitError(socket, res.error ?? "Kh\xF4ng th\u1EC3 n\u1ED5 s\xFAng.");
        return;
      }
      this.clearTimer(ctx.room.roomCode);
      this.afterHunterStep(ctx.room);
    });
    socket.on("chat:send", (payload) => {
      if (!this.checkRateLimit(socket.id, 5)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const channel = payload?.channel === "wolf" || payload?.channel === "dead" || payload?.channel === "jailer" || payload?.channel === "lovers" ? payload.channel : "public";
      const check = canSendChatMessage(ctx.room, ctx.player, channel);
      if (!check.ok) {
        this.emitError(socket, check.error ?? "Kh\xF4ng th\u1EC3 g\u1EEDi tin nh\u1EAFn \u1EDF k\xEAnh n\xE0y.");
        return;
      }
      const text = sanitizeText(payload?.text, MAX_CHAT_LEN);
      if (!text) return;
      ctx.room.chat.push({
        id: makeId("msg"),
        channel,
        senderId: ctx.player.id,
        senderName: ctx.player.name,
        senderAvatarId: ctx.player.avatarId,
        text,
        timestamp: Date.now()
      });
      if (ctx.room.chat.length > 260) {
        ctx.room.chat = ctx.room.chat.slice(-260);
      }
      this.broadcastRoom(ctx.room);
    });
    socket.on("voice:join", (payload) => {
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      const channel = payload?.channel === "wolf" || payload?.channel === "jailer" || payload?.channel === "muted" ? payload.channel : "public";
      if (channel === "muted") {
        this.leaveVoiceChannel(ctx.player.id);
        this.voiceChannelByPlayer.set(ctx.player.id, "muted");
        return;
      }
      if (!canUseVoiceChannel(
        ctx.room,
        ctx.player,
        channel
      )) {
        this.leaveVoiceChannel(ctx.player.id);
        this.voiceChannelByPlayer.set(ctx.player.id, "muted");
        return;
      }
      this.leaveVoiceChannel(ctx.player.id);
      this.voiceChannelByPlayer.set(ctx.player.id, channel);
      for (const player of ctx.room.players) {
        if (player.id === ctx.player.id || player.isBot || !player.connected) continue;
        if (this.voiceChannelByPlayer.get(player.id) !== channel) continue;
        if (!canUseVoiceChannel(ctx.room, player, channel)) continue;
        const peerSocketId = this.playerToSocket.get(player.id);
        if (!peerSocketId) continue;
        socket.emit("voice:peer_joined", { playerId: player.id });
        this.io.sockets.sockets.get(peerSocketId)?.emit("voice:peer_joined", {
          playerId: ctx.player.id
        });
      }
    });
    socket.on("voice:state", (payload) => {
      if (!this.checkRateLimit(socket.id, 20)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx) return;
      void payload;
    });
    socket.on("voice:signal", (payload) => {
      if (!this.checkRateLimit(socket.id, 40)) return;
      const ctx = this.getSessionPlayer(socket);
      if (!ctx || !payload?.toPlayerId || !payload.signal) return;
      const fromChannel = this.voiceChannelByPlayer.get(ctx.player.id);
      if (!fromChannel || fromChannel === "muted") return;
      if (this.voiceChannelByPlayer.get(payload.toPlayerId) !== fromChannel) return;
      const target = ctx.room.players.find((player) => player.id === payload.toPlayerId);
      if (!target || !canUseVoiceChannel(ctx.room, target, fromChannel)) return;
      const targetSocketId = this.playerToSocket.get(target.id);
      if (!targetSocketId) return;
      this.io.sockets.sockets.get(targetSocketId)?.emit("voice:signal", {
        fromPlayerId: ctx.player.id,
        signal: payload.signal
      });
    });
    socket.on("disconnect", () => {
      this.rateLimits.delete(socket.id);
      const ctx = this.getSessionPlayer(socket);
      if (ctx) this.leaveVoiceChannel(ctx.player.id);
      this.detachAndRemoveIfLobby(socket, false);
    });
  }
};

// server.ts
var configuredPort = process.env.PORT;
var PORT = configuredPort === void 0 ? 3e3 : Number(configuredPort);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error(`Invalid PORT value: ${configuredPort}`);
}
var isProd = process.env.NODE_ENV === "production";
function extractBearer(req) {
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer ")) {
    return auth.slice(7).trim();
  }
  return null;
}
function firstForwardedValue(value) {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.split(",")[0].trim();
}
var ttsRateBuckets = /* @__PURE__ */ new Map();
var authRateBuckets = /* @__PURE__ */ new Map();
var AUTH_RATE_WINDOW_MS = 15 * 60 * 1e3;
var AUTH_RATE_LIMIT = 12;
function allowAuthAttempt(ip) {
  const now = Date.now();
  if (authRateBuckets.size >= 5e3) {
    for (const [key, bucket2] of authRateBuckets) {
      if (bucket2.resetAt <= now) authRateBuckets.delete(key);
    }
  }
  let bucket = authRateBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    if (!bucket && authRateBuckets.size >= 5e3) return false;
    bucket = { count: 0, resetAt: now + AUTH_RATE_WINDOW_MS };
    authRateBuckets.set(ip, bucket);
  }
  if (bucket.count >= AUTH_RATE_LIMIT) return false;
  bucket.count += 1;
  return true;
}
var authRateLimit = (req, res, next) => {
  if (!allowAuthAttempt(req.ip || "unknown")) {
    res.setHeader("Retry-After", String(Math.ceil(AUTH_RATE_WINDOW_MS / 1e3)));
    res.status(429).json({ error: "Qu\xE1 nhi\u1EC1u l\u1EA7n th\u1EED. Vui l\xF2ng th\u1EED l\u1EA1i sau." });
    return;
  }
  next();
};
function allowTtsRequest(key, maxPer30s = 18) {
  const now = Date.now();
  const list = (ttsRateBuckets.get(key) ?? []).filter((ts) => now - ts < 3e4);
  if (list.length >= maxPer30s) {
    ttsRateBuckets.set(key, list);
    return false;
  }
  list.push(now);
  ttsRateBuckets.set(key, list);
  return true;
}
async function bootstrap() {
  const app = express();
  app.set("trust proxy", isProd ? 1 : false);
  app.use(express.json({ limit: "256kb" }));
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: false
    },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      if (!origin) {
        callback(null, true);
        return;
      }
      const forwardedHost = firstForwardedValue(req.headers["x-forwarded-host"]);
      const host = forwardedHost || req.headers.host;
      const forwardedProtocol = firstForwardedValue(req.headers["x-forwarded-proto"]);
      const protocol = forwardedProtocol || (isProd ? "https" : "http");
      callback(null, Boolean(host && origin === `${protocol}://${host}`));
    }
  });
  const authStore = new AuthStore();
  const gameManager = new GameManager(io, authStore);
  io.on("connection", (socket) => {
    gameManager.registerSocket(socket);
  });
  const healthCheck = (_req, res) => {
    res.json({ ok: true });
  };
  app.get("/health", healthCheck);
  app.get("/api/health", healthCheck);
  app.get("/api/rooms", (_req, res) => {
    res.json({ rooms: gameManager.getPublicRooms() });
  });
  app.get("/api/rooms/:code", (req, res) => {
    const code = String(req.params.code || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 10);
    const summary = gameManager.getRoomSummary(code);
    if (!summary) {
      res.status(404).json({ error: "Kh\xF4ng t\xECm th\u1EA5y ph\xF2ng." });
      return;
    }
    res.json(summary);
  });
  app.get("/api/history", (_req, res) => {
    res.json({ matches: gameManager.getHistory() });
  });
  app.post("/api/narrator/tts", async (req, res) => {
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "anon").split(",")[0].trim().slice(0, 64);
    if (!allowTtsRequest(ip)) {
      res.status(429).json({ error: "Qu\xE1 nhi\u1EC1u y\xEAu c\u1EA7u gi\u1ECDng \u0111\u1ECDc." });
      return;
    }
    const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 260) : "";
    if (text.length < 3) {
      res.status(400).json({ error: "N\u1ED9i dung \u0111\u1ECDc kh\xF4ng h\u1EE3p l\u1EC7." });
      return;
    }
    try {
      const audio = await synthesizeNarrationSpeech(text);
      if (!audio) {
        res.status(503).json({ error: "Gi\u1ECDng \u0111\u1ECDc AI t\u1EA1m th\u1EDDi kh\xF4ng kh\u1EA3 d\u1EE5ng." });
        return;
      }
      res.json(audio);
    } catch (error) {
      console.error("Narrator TTS request failed:", error);
      res.status(500).json({ error: "Kh\xF4ng th\u1EC3 t\u1EA1o gi\u1ECDng \u0111\u1ECDc l\xFAc n\xE0y." });
    }
  });
  app.post("/api/auth/register", authRateLimit, (req, res) => {
    const { username, password, nickname, avatarId } = req.body ?? {};
    const out = authStore.register({ username, password, nickname, avatarId });
    if (!out.ok) {
      res.status(400).json({ error: out.error });
      return;
    }
    res.status(201).json({ token: out.token, user: out.user });
  });
  app.post("/api/auth/login", authRateLimit, (req, res) => {
    const { username, password } = req.body ?? {};
    const out = authStore.login({ username, password });
    if (!out.ok) {
      res.status(401).json({ error: out.error });
      return;
    }
    res.json({ token: out.token, user: out.user });
  });
  app.post("/api/auth/logout", (req, res) => {
    authStore.logout(extractBearer(req));
    res.json({ ok: true });
  });
  app.get("/api/auth/me", (req, res) => {
    const user = authStore.getByToken(extractBearer(req));
    if (!user) {
      res.status(401).json({ error: "Ch\u01B0a \u0111\u0103ng nh\u1EADp." });
      return;
    }
    res.json({ user });
  });
  app.patch("/api/auth/profile", (req, res) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: "Ch\u01B0a \u0111\u0103ng nh\u1EADp." });
      return;
    }
    const { nickname, avatarId } = req.body ?? {};
    const user = authStore.updateProfile(token, { nickname, avatarId });
    if (!user) {
      res.status(401).json({ error: "Phi\xEAn \u0111\u0103ng nh\u1EADp h\u1EBFt h\u1EA1n." });
      return;
    }
    res.json({ user });
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Kh\xF4ng t\xECm th\u1EA5y API." });
  });
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path3.resolve(process.cwd(), "dist");
    const indexFile = path3.join(distDir, "index.html");
    if (!fs3.existsSync(indexFile)) {
      throw new Error(`Production frontend build not found: ${indexFile}`);
    }
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(indexFile);
    });
  }
  app.use(
    (error, _req, res, _next) => {
      console.error("HTTP request failed:", error);
      const status = typeof error.status === "number" && error.status >= 400 && error.status < 500 ? error.status : 500;
      res.status(status).json({
        error: status === 400 ? "N\u1ED9i dung y\xEAu c\u1EA7u kh\xF4ng h\u1EE3p l\u1EC7." : "L\u1ED7i m\xE1y ch\u1EE7."
      });
    }
  );
  server.once("error", (error) => {
    console.error("HTTP server failed:", error);
    process.exitCode = 1;
  });
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`THE LAST NIGHT server listening on 0.0.0.0:${PORT}`);
  });
}
bootstrap().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
