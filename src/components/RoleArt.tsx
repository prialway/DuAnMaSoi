import { useState } from 'react';
import { isUploadedAvatar } from '../../shared/avatar.ts';
import { AVATAR_PRESETS, ROLE_DEFINITIONS } from '../../shared/roles.ts';
import type { RoleId } from '../../shared/types.ts';

export const VILLAGE_NIGHT_IMG = '/src/assets/images/village_night_hero_1798618235551.jpg';
export const VILLAGE_DAY_IMG = '/src/assets/images/village_day_backdrop_1798618235947.jpg';
export const DISCUSSION_TABLE_IMG = '/src/assets/images/discussion_table_arena_1798620666373.jpg';
export const GAME_MASTER_PORTRAIT_IMG = '/src/assets/images/game_master_portrait_1798620669057.jpg';

const GENERATED_ROLE_IMAGES: Record<RoleId, string> = {
  // Village (14)
  villager: '/src/assets/images/role_villager_art_1798619462334.jpg',
  seer: '/src/assets/images/role_seer_art_1798618236182.jpg',
  guard: '/src/assets/images/role_guard_art_1798618238280.jpg',
  witch: '/src/assets/images/role_witch_art_1798618237692.jpg',
  hunter: '/src/assets/images/role_hunter_art_1798619463503.jpg',
  cupid: '/src/assets/images/role_cupid_art_1798619465476.jpg',
  elder: '/src/assets/images/role_elder_art_1798619464206.jpg',
  little_girl: '/src/assets/images/role_little_girl_art_1798619463848.jpg',
  defender: '/src/assets/images/role_defender_art_1798619488229.jpg',
  priest: '/src/assets/images/role_priest_art_1798619487474.jpg',
  medium: '/src/assets/images/role_medium_art_1798619488205.jpg',
  detective: '/src/assets/images/role_detective_art_1798619488079.jpg',
  moon_maiden: '/src/assets/images/role_moon_maiden.jpg',
  jailer: '/src/assets/images/role_jailer.jpg',
  // Werewolf (7)
  werewolf: '/src/assets/images/role_werewolf_art_1798618235922.jpg',
  alpha_wolf: '/src/assets/images/role_alpha_wolf_art_1798619504417.jpg',
  white_wolf: '/src/assets/images/role_white_wolf_art_1798619505357.jpg',
  wolf_cub: '/src/assets/images/role_wolf_cub_art_1798619506968.jpg',
  big_bad_wolf: '/src/assets/images/role_big_bad_wolf_art_1798619506320.jpg',
  cursed_wolf: '/src/assets/images/role_cursed_wolf_art_1798619508914.jpg',
  lone_wolf: '/src/assets/images/role_lone_wolf_art_1798619507301.jpg',
  // Third-party (5)
  tanner: '/src/assets/images/role_tanner_art_1798619529875.jpg',
  serial_killer: '/src/assets/images/role_serial_killer_art_1798619530079.jpg',
  piper: '/src/assets/images/role_piper_art_1798619532905.jpg',
  wild_child: '/src/assets/images/role_wild_child_art_1798619533366.jpg',
  doppelganger: '/src/assets/images/role_doppelganger_art_1798619531548.jpg',
};

function RoleVectorArt({ roleId }: { roleId: RoleId }) {
  const def = ROLE_DEFINITIONS[roleId];
  const palette =
    def.faction === 'WOLF'
      ? { bg1: '#231117', bg2: '#10131C', accent: '#B83D4B', gold: '#D9B66F' }
      : def.faction === 'SOLO'
        ? { bg1: '#231D30', bg2: '#10131C', accent: '#D9B66F', gold: '#E5CA8D' }
        : { bg1: '#181E30', bg2: '#10131C', accent: '#7564D8', gold: '#D9B66F' };

  return (
    <svg
      viewBox="0 0 240 320"
      className="h-full w-full select-none"
      role="img"
      aria-label={def.name}
    >
      <defs>
        <radialGradient id={`rg-${roleId}`} cx="50%" cy="38%" r="65%">
          <stop offset="0%" stopColor={palette.accent} stopOpacity="0.38" />
          <stop offset="58%" stopColor={palette.bg1} stopOpacity="0.95" />
          <stop offset="100%" stopColor={palette.bg2} stopOpacity="1" />
        </radialGradient>
        <linearGradient id={`gold-${roleId}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F0D89E" />
          <stop offset="50%" stopColor={palette.gold} />
          <stop offset="100%" stopColor="#8F713B" />
        </linearGradient>
      </defs>

      <rect width="240" height="320" fill={`url(#rg-${roleId})`} />

      {/* Subtle gothic arch & stars */}
      <path
        d="M28 295 L28 118 Q28 40 120 28 Q212 40 212 118 L212 295"
        fill="none"
        stroke={`url(#gold-${roleId})`}
        strokeWidth="1.2"
        strokeOpacity="0.45"
      />
      <circle cx="120" cy="116" r="58" fill="none" stroke={palette.gold} strokeWidth="0.9" strokeOpacity="0.28" strokeDasharray="3 5" />

      {/* Mist silhouettes */}
      <path d="M0 248 Q60 220 120 242 T240 236 L240 320 L0 320 Z" fill="#0B0E16" fillOpacity="0.72" />
      <path d="M0 268 Q80 250 155 266 T240 262 L240 320 L0 320 Z" fill="#090B12" fillOpacity="0.88" />

      {/* Role-specific bespoke gothic illustration */}
      {roleId === 'villager' && (
        <g transform="translate(120, 148)">
          {/* Hooded figure holding lantern & pitchfork */}
          <path d="M-38 92 Q-26 32 0 18 Q26 32 38 92 Z" fill="#171C2A" stroke={palette.gold} strokeWidth="1.4" strokeOpacity="0.7" />
          <circle cx="0" cy="-16" r="21" fill="#2A2426" stroke={palette.gold} strokeWidth="1.2" />
          <path d="M-24 -8 Q0 -48 24 -8 L16 -24 Q0 -34 -16 -24 Z" fill="#1E2538" />
          {/* Warm village lantern */}
          <line x1="36" y1="8" x2="36" y2="28" stroke={palette.gold} strokeWidth="2" />
          <rect x="26" y="28" width="20" height="28" rx="4" fill="#D9B66F" fillOpacity="0.85" stroke="#5A4420" strokeWidth="1.5" />
          <circle cx="36" cy="42" r="24" fill="#D9B66F" fillOpacity="0.16" />
          {/* Pine silhouette & wheat */}
          <path d="M-46 86 L-46 -22 M-54 -10 L-46 -24 L-38 -10" stroke="#9C8F78" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        </g>
      )}

      {roleId === 'hunter' && (
        <g transform="translate(120, 142)">
          {/* Crossed gothic rifle & silver bullet crest */}
          <circle cx="0" cy="-18" r="46" fill="none" stroke={palette.accent} strokeWidth="1.5" strokeOpacity="0.55" />
          <line x1="0" y1="-68" x2="0" y2="32" stroke={palette.accent} strokeWidth="1" strokeOpacity="0.6" />
          <line x1="-50" y1="-18" x2="50" y2="-18" stroke={palette.accent} strokeWidth="1" strokeOpacity="0.6" />
          <path d="M-56 54 L46 -52" stroke="#D9B66F" strokeWidth="5" strokeLinecap="round" />
          <path d="M-64 62 L-48 44 L-40 52 L-56 70 Z" fill="#6D4B2F" stroke={palette.gold} strokeWidth="1.2" />
          <path d="M44 -54 L58 -68" stroke="#F1EBDD" strokeWidth="3.5" strokeLinecap="round" />
          {/* Cloak silhouette */}
          <path d="M-48 96 Q0 42 48 96 Z" fill="#171A26" stroke={palette.gold} strokeWidth="1.2" strokeOpacity="0.6" />
          {/* Silver wolf-bane sigil */}
          <polygon points="0,-36 10,-18 0,0 -10,-18" fill="#F1EBDD" fillOpacity="0.88" stroke={palette.accent} strokeWidth="1.4" />
        </g>
      )}

      {roleId === 'cupid' && (
        <g transform="translate(120, 145)">
          {/* Wings */}
          <path d="M-8 -8 Q-62 -56 -82 -20 Q-66 12 -18 12 Z" fill="#7564D8" fillOpacity="0.32" stroke={palette.gold} strokeWidth="1.3" />
          <path d="M8 -8 Q62 -56 82 -20 Q66 12 18 12 Z" fill="#7564D8" fillOpacity="0.32" stroke={palette.gold} strokeWidth="1.3" />
          {/* Crimson heart bound by gold arrow */}
          <path
            d="M0 36 C-42 6 -48 -36 -18 -38 C-4 -38 0 -22 0 -22 C0 -22 4 -38 18 -38 C48 -36 42 6 0 36 Z"
            fill="#B83D4B"
            stroke="#F0D89E"
            strokeWidth="2"
          />
          <line x1="-58" y1="26" x2="58" y2="-40" stroke="#F0D89E" strokeWidth="3" strokeLinecap="round" />
          <polygon points="62,-42 44,-42 52,-28" fill="#F0D89E" />
          <path d="M-58 26 L-72 22 M-58 26 L-64 38" stroke="#F0D89E" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="0" cy="-2" r="56" fill="#B83D4B" fillOpacity="0.1" />
        </g>
      )}

      {roleId === 'elder' && (
        <g transform="translate(120, 145)">
          {/* Ancient oak staff & glowing twin rings */}
          <circle cx="0" cy="-24" r="40" fill="none" stroke={palette.gold} strokeWidth="2" strokeOpacity="0.78" />
          <circle cx="0" cy="-24" r="30" fill="none" stroke="#F1EBDD" strokeWidth="1.2" strokeOpacity="0.52" />
          <path d="M-36 96 L-28 24 Q0 4 28 24 L36 96 Z" fill="#1E2130" stroke={palette.gold} strokeWidth="1.4" />
          <circle cx="0" cy="-24" r="14" fill="#D9B66F" fillOpacity="0.88" />
          <path d="M0 -68 L0 94" stroke="#8C6A3D" strokeWidth="5" strokeLinecap="round" />
          <path d="M-24 -64 Q0 -88 24 -64" fill="none" stroke="#F0D89E" strokeWidth="2.4" strokeLinecap="round" />
          {/* Crown of wisdom */}
          <polygon points="-24,18 -14,2 0,14 14,2 24,18" fill="none" stroke={palette.gold} strokeWidth="1.8" />
        </g>
      )}

      {roleId === 'little_girl' && (
        <g transform="translate(120, 146)">
          {/* Half-open wooden door with glowing moonbeam & watching eyes */}
          <rect x="-48" y="-66" width="96" height="156" rx="6" fill="#151926" stroke={palette.gold} strokeWidth="1.6" />
          <rect x="-42" y="-60" width="38" height="144" fill="#0E111B" stroke={palette.gold} strokeWidth="1" strokeOpacity="0.4" />
          <rect x="4" y="-60" width="38" height="144" fill="#7564D8" fillOpacity="0.22" />
          {/* Peeking glowing iris pair */}
          <ellipse cx="-14" cy="-6" rx="9" ry="5" fill="#F1EBDD" />
          <circle cx="-13" cy="-6" r="3" fill="#10131C" />
          <ellipse cx="14" cy="-6" rx="9" ry="5" fill="#F1EBDD" />
          <circle cx="13" cy="-6" r="3" fill="#7564D8" />
          {/* Distant wolf red eyes in crack */}
          <circle cx="24" cy="-34" r="2.6" fill="#B83D4B" />
          <circle cx="32" cy="-34" r="2.6" fill="#B83D4B" />
          <circle cx="0" cy="-6" r="52" fill="#7564D8" fillOpacity="0.12" />
        </g>
      )}

      {roleId === 'white_wolf' && (
        <g transform="translate(120, 148)">
          {/* Pale regal wolf silhouette under eclipse */}
          <circle cx="0" cy="-32" r="46" fill="#F1EBDD" fillOpacity="0.14" stroke="#F1EBDD" strokeWidth="1.5" strokeOpacity="0.5" />
          <path
            d="M-54 88 L-42 6 L-36 -56 L-12 -28 L0 -32 L12 -28 L36 -56 L42 6 L54 88 Z"
            fill="#E8E3D8"
            fillOpacity="0.92"
            stroke="#7A768C"
            strokeWidth="1.5"
          />
          {/* Inner shadow snout */}
          <polygon points="0,28 -14,2 14,2" fill="#23202D" fillOpacity="0.72" />
          {/* Piercing pale gold & crimson eyes */}
          <polygon points="-24,-10 -8,-14 -14,-2" fill="#B83D4B" />
          <polygon points="24,-10 8,-14 14,-2" fill="#B83D4B" />
          {/* Scar & frost halo */}
          <path d="M-22 -24 L-12 8" stroke="#B83D4B" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.85" />
        </g>
      )}

      {roleId === 'wolf_cub' && (
        <g transform="translate(120, 152)">
          {/* Twin crimson claw arcs + small fierce wolf silhouette */}
          <path d="M-66 -46 Q-20 -10 -4 52" stroke="#B83D4B" strokeWidth="4" strokeLinecap="round" fill="none" strokeOpacity="0.75" />
          <path d="M66 -46 Q20 -10 4 52" stroke="#B83D4B" strokeWidth="4" strokeLinecap="round" fill="none" strokeOpacity="0.75" />
          <path
            d="M-40 78 L-34 8 L-30 -40 L-10 -18 L10 -18 L30 -40 L34 8 L40 78 Z"
            fill="#27141C"
            stroke="#B83D4B"
            strokeWidth="2"
          />
          <circle cx="-13" cy="-2" r="5" fill="#E64F5E" />
          <circle cx="13" cy="-2" r="5" fill="#E64F5E" />
          <polygon points="0,20 -8,8 8,8" fill="#10131C" />
        </g>
      )}

      {roleId === 'tanner' && (
        <g transform="translate(120, 142)">
          <circle cx="0" cy="-20" r="48" fill="none" stroke={palette.gold} strokeWidth="1.2" strokeOpacity="0.4" />
          <line x1="0" y1="-92" x2="0" y2="-16" stroke="#D9B66F" strokeWidth="5" strokeLinecap="round" />
          <rect x="-8" y="-22" width="16" height="22" rx="4" fill="#9E7E46" stroke="#3D2E16" strokeWidth="1.4" />
          <ellipse cx="0" cy="30" rx="22" ry="30" fill="none" stroke="#D9B66F" strokeWidth="5" />
          <path d="M-16 26 Q0 42 16 26" fill="none" stroke="#B83D4B" strokeWidth="2.6" strokeLinecap="round" />
        </g>
      )}

      {roleId === 'defender' && (
        <g transform="translate(120, 146)">
          <path d="M0 -64 L52 -42 L44 26 L0 74 L-44 26 L-52 -42 Z" fill="#1C2538" stroke="#D9B66F" strokeWidth="3" />
          <path d="M0 -48 L36 -30 L30 20 L0 54 L-30 20 L-36 -30 Z" fill="none" stroke="#7564D8" strokeWidth="2" />
          <line x1="0" y1="-44" x2="0" y2="50" stroke="#D9B66F" strokeWidth="2.4" />
          <line x1="-32" y1="-2" x2="32" y2="-2" stroke="#D9B66F" strokeWidth="2.4" />
        </g>
      )}

      {roleId === 'priest' && (
        <g transform="translate(120, 146)">
          <line x1="0" y1="-64" x2="0" y2="70" stroke="#F0D89E" strokeWidth="6" strokeLinecap="round" />
          <line x1="-36" y1="-24" x2="36" y2="-24" stroke="#F0D89E" strokeWidth="6" strokeLinecap="round" />
          <circle cx="0" cy="-24" r="32" fill="#D9B66F" fillOpacity="0.16" stroke="#F1EBDD" strokeWidth="1.2" />
          <path d="M-24 62 Q0 24 24 62 Z" fill="#7564D8" fillOpacity="0.38" stroke="#F0D89E" strokeWidth="1.5" />
        </g>
      )}

      {roleId === 'medium' && (
        <g transform="translate(120, 148)">
          <circle cx="0" cy="-14" r="46" fill="#7564D8" fillOpacity="0.2" stroke="#B9ACF5" strokeWidth="1.4" />
          <path d="M-28 56 Q-32 10 0 -10 Q32 10 28 56 Q16 40 0 56 Q-16 40 -28 56 Z" fill="#F1EBDD" fillOpacity="0.82" />
          <circle cx="-10" cy="8" r="4" fill="#10131C" />
          <circle cx="10" cy="8" r="4" fill="#10131C" />
          <ellipse cx="0" cy="24" rx="5" ry="7" fill="#10131C" />
        </g>
      )}

      {roleId === 'detective' && (
        <g transform="translate(120, 146)">
          <circle cx="-8" cy="-16" r="38" fill="#7564D8" fillOpacity="0.16" stroke="#D9B66F" strokeWidth="4" />
          <line x1="20" y1="12" x2="54" y2="54" stroke="#D9B66F" strokeWidth="8" strokeLinecap="round" />
          <circle cx="-8" cy="-16" r="14" fill="none" stroke="#F1EBDD" strokeWidth="1.6" strokeDasharray="3 3" />
          <line x1="-28" y1="42" x2="20" y2="42" stroke="#F1EBDD" strokeWidth="2" strokeOpacity="0.55" />
        </g>
      )}

      {roleId === 'alpha_wolf' && (
        <g transform="translate(120, 148)">
          <polygon points="-36,-54 -14,-74 0,-56 14,-74 36,-54 28,-38 -28,-38" fill="#D9B66F" />
          <path d="M-52 88 L-42 6 L-36 -42 L0 -18 L36 -42 L42 6 L52 88 Z" fill="#2A1219" stroke="#B83D4B" strokeWidth="2" />
          <polygon points="-24,-8 -8,-14 -14,0" fill="#FF5B6E" />
          <polygon points="24,-8 8,-14 14,0" fill="#FF5B6E" />
          <path d="M-20 34 Q0 52 20 34" fill="none" stroke="#D9B66F" strokeWidth="2.5" />
        </g>
      )}

      {roleId === 'big_bad_wolf' && (
        <g transform="translate(120, 148)">
          <path d="M-66 86 L-56 -6 L-44 -58 L-10 -24 L10 -24 L44 -58 L56 -6 L66 86 Z" fill="#1F0F16" stroke="#B83D4B" strokeWidth="2.5" />
          <polygon points="-26,-4 -10,-12 -14,4" fill="#B83D4B" />
          <polygon points="26,-4 10,-12 14,4" fill="#B83D4B" />
          <path d="M-28 40 L-16 24 L-6 42 L0 26 L6 42 L16 24 L28 40" stroke="#F1EBDD" strokeWidth="3" fill="none" />
        </g>
      )}

      {roleId === 'cursed_wolf' && (
        <g transform="translate(120, 148)">
          <circle cx="0" cy="-12" r="46" fill="none" stroke="#7564D8" strokeWidth="2" />
          <path d="M-34 72 L-28 -10 Q0 -40 28 -10 L34 72 Z" fill="#1D2234" stroke="#B83D4B" strokeWidth="1.8" />
          <path d="M-16 -20 L16 20 M16 -20 L-16 20" stroke="#B83D4B" strokeWidth="3" strokeOpacity="0.8" />
        </g>
      )}

      {roleId === 'lone_wolf' && (
        <g transform="translate(120, 148)">
          <circle cx="0" cy="-24" r="40" fill="#B83D4B" fillOpacity="0.22" />
          <path d="M-40 78 L-28 8 L-18 -46 L0 -18 L18 -46 L28 8 L40 78 Z" fill="#141118" stroke="#D9B66F" strokeWidth="1.6" />
          <circle cx="0" cy="4" r="6" fill="#B83D4B" />
        </g>
      )}

      {roleId === 'serial_killer' && (
        <g transform="translate(120, 148)">
          <path d="M-14 -72 L24 -12 L0 18 L-24 -12 Z" fill="#E4E7EE" stroke="#B83D4B" strokeWidth="2" />
          <rect x="-8" y="18" width="16" height="58" rx="4" fill="#2A141A" stroke="#D9B66F" strokeWidth="1.6" />
          <circle cx="14" cy="-28" r="4" fill="#B83D4B" />
          <circle cx="4" cy="4" r="5" fill="#B83D4B" />
          <circle cx="24" cy="36" r="6" fill="#B83D4B" fillOpacity="0.7" />
        </g>
      )}

      {roleId === 'piper' && (
        <g transform="translate(120, 148)">
          <path d="M-58 46 L58 -42" stroke="#D9B66F" strokeWidth="8" strokeLinecap="round" />
          <circle cx="-36" cy="28" r="3" fill="#10131C" />
          <circle cx="-12" cy="10" r="3" fill="#10131C" />
          <circle cx="12" cy="-8" r="3" fill="#10131C" />
          <path d="M-24 -44 Q0 -66 24 -44" fill="none" stroke="#B9ACF5" strokeWidth="2.4" />
          <path d="M-38 -28 Q0 -60 38 -28" fill="none" stroke="#7564D8" strokeWidth="1.8" strokeOpacity="0.7" />
        </g>
      )}

      {roleId === 'wild_child' && (
        <g transform="translate(120, 148)">
          <path d="M-40 60 Q-48 10 0 -30 Q48 10 40 60 Z" fill="#1C2621" stroke="#D9B66F" strokeWidth="1.6" />
          <circle cx="-14" cy="6" r="5" fill="#D9B66F" />
          <circle cx="14" cy="6" r="5" fill="#B83D4B" />
          <path d="M-26 -24 L-36 -56 L-8 -34 M26 -24 L36 -56 L8 -34" stroke="#D9B66F" strokeWidth="2.2" fill="none" />
        </g>
      )}

      {roleId === 'doppelganger' && (
        <g transform="translate(120, 148)">
          <ellipse cx="-22" cy="-4" rx="28" ry="42" fill="#7564D8" fillOpacity="0.35" stroke="#F1EBDD" strokeWidth="1.8" />
          <ellipse cx="22" cy="-4" rx="28" ry="42" fill="#D9B66F" fillOpacity="0.25" stroke="#D9B66F" strokeWidth="1.8" />
          <circle cx="-22" cy="-14" r="4" fill="#F1EBDD" />
          <circle cx="22" cy="-14" r="4" fill="#10131C" />
        </g>
      )}
    </svg>
  );
}

export function GameMasterPortrait({
  size = 64,
  speaking = false,
}: {
  size?: number;
  speaking?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 transition-all duration-300 bg-gradient-to-b from-[#231D3A] to-[#0E111A] ${
        speaking
          ? 'border-[#F0D89E] ring-4 ring-[#D9B66F]/55 shadow-[0_0_36px_rgba(217,182,111,0.72)] scale-105'
          : 'border-[#D9B66F]/80 shadow-[0_0_26px_rgba(217,182,111,0.32)]'
      }`}
      aria-label="Quản trò tự động"
    >
      {!imgFailed ? (
        <img
          src={GAME_MASTER_PORTRAIT_IMG}
          alt="Quản trò Ma Sói"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <svg viewBox="0 0 64 64" className="h-[80%] w-[80%]" aria-hidden="true">
          <path d="M12 56 Q16 26 32 10 Q48 26 52 56 Z" fill="#161426" stroke="#D9B66F" strokeWidth="1.8" />
          <ellipse cx="32" cy="30" rx="10" ry="12" fill="#0A0B12" />
          <circle cx="28" cy="29" r="2.2" fill="#D9B66F" />
          <circle cx="36" cy="29" r="2.2" fill="#D9B66F" />
          <path d="M32 6 L35 12 L32 15 L29 12 Z" fill="#7564D8" />
        </svg>
      )}
    </div>
  );
}

export function RoleArt({
  roleId,
  className = '',
  alt,
}: {
  roleId: RoleId;
  className?: string;
  alt?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = GENERATED_ROLE_IMAGES[roleId];
  const def = ROLE_DEFINITIONS[roleId];

  if (!src || failed) {
    return (
      <div className={`relative overflow-hidden bg-[#10131C] ${className}`}>
        <RoleVectorArt roleId={roleId} />
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#10131C] ${className}`}>
      <img
        src={src}
        alt={alt ?? def.name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover object-top ${
          roleId === 'defender' ? 'scale-[1.09]' : ''
        }`}
      />
    </div>
  );
}

export function PlayerAvatarBadge({
  avatarId,
  size = 48,
  dead = false,
  className = '',
}: {
  avatarId: string;
  size?: number;
  dead?: boolean;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const uploaded = isUploadedAvatar(avatarId) && !imgFailed;
  const preset = AVATAR_PRESETS.find((a) => a.id === avatarId) ?? AVATAR_PRESETS[0];

  if (uploaded) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#D9B66F]/40 bg-[#10131C] shadow-inner ${
          dead ? 'grayscale opacity-55' : ''
        } ${className}`}
      >
        <img
          src={avatarId}
          alt="Avatar người chơi"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      style={{ width: size, height: size, backgroundColor: preset.primaryHex }}
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#D9B66F]/40 shadow-inner ${
        dead ? 'grayscale opacity-55' : ''
      } ${className}`}
      title={preset.label}
    >
      <svg viewBox="0 0 64 64" className="h-[72%] w-[72%]" aria-hidden="true">
        {preset.motif === 'crow' && (
          <path d="M12 46 Q24 14 48 16 L54 22 L44 26 Q38 44 18 48 Z" fill={preset.accentHex} />
        )}
        {preset.motif === 'lantern' && (
          <g fill="none" stroke={preset.accentHex} strokeWidth="3">
            <rect x="22" y="18" width="20" height="28" rx="4" fill={preset.accentHex} fillOpacity="0.32" />
            <line x1="26" y1="12" x2="38" y2="12" />
            <line x1="20" y1="50" x2="44" y2="50" />
          </g>
        )}
        {preset.motif === 'moon' && (
          <path d="M40 12 A20 20 0 1 0 48 44 A15 15 0 1 1 40 12 Z" fill={preset.accentHex} />
        )}
        {preset.motif === 'rose' && (
          <g>
            <circle cx="32" cy="28" r="14" fill={preset.accentHex} fillOpacity="0.85" />
            <path d="M32 16 Q42 28 32 38 Q22 28 32 16 Z" fill="#10131C" fillOpacity="0.4" />
            <line x1="32" y1="42" x2="32" y2="56" stroke="#D9B66F" strokeWidth="3" />
          </g>
        )}
        {preset.motif === 'stag' && (
          <path
            d="M32 50 L24 34 L32 28 L40 34 Z M26 30 L12 14 M18 22 L20 12 M38 30 L52 14 M46 22 L44 12"
            stroke={preset.accentHex}
            strokeWidth="3.2"
            fill={preset.accentHex}
            fillOpacity="0.35"
            strokeLinecap="round"
          />
        )}
        {preset.motif === 'chalice' && (
          <path
            d="M18 14 H46 L40 32 Q32 40 24 32 Z M32 36 V50 M22 50 H42"
            stroke={preset.accentHex}
            strokeWidth="3.2"
            fill={preset.accentHex}
            fillOpacity="0.3"
            strokeLinecap="round"
          />
        )}
        {preset.motif === 'owl' && (
          <g fill="none" stroke={preset.accentHex} strokeWidth="3">
            <path d="M18 48 V26 Q32 10 46 26 V48 Z" fill={preset.accentHex} fillOpacity="0.22" />
            <circle cx="26" cy="28" r="4" fill={preset.accentHex} />
            <circle cx="38" cy="28" r="4" fill={preset.accentHex} />
          </g>
        )}
        {preset.motif === 'key' && (
          <g fill="none" stroke={preset.accentHex} strokeWidth="3.2" strokeLinecap="round">
            <circle cx="24" cy="24" r="9" />
            <line x1="30" y1="30" x2="50" y2="50" />
            <line x1="42" y1="42" x2="48" y2="36" />
          </g>
        )}
        {preset.motif === 'quill' && (
          <path d="M14 52 Q30 14 50 12 Q44 36 22 46 Z" fill={preset.accentHex} fillOpacity="0.78" />
        )}
        {preset.motif === 'dagger' && (
          <path
            d="M46 12 L22 36 L14 50 L28 42 L52 18 Z M18 28 L36 46"
            stroke={preset.accentHex}
            strokeWidth="3"
            fill={preset.accentHex}
            fillOpacity="0.65"
            strokeLinecap="round"
          />
        )}
        {preset.motif === 'bell' && (
          <g>
            <path d="M32 14 Q18 18 18 40 L12 46 H52 L46 40 Q46 18 32 14 Z" fill={preset.accentHex} fillOpacity="0.75" />
            <circle cx="32" cy="50" r="4" fill={preset.accentHex} />
          </g>
        )}
        {preset.motif === 'moth' && (
          <path
            d="M32 22 L12 16 Q10 38 28 38 L32 48 L36 38 Q54 38 52 16 Z"
            fill={preset.accentHex}
            fillOpacity="0.82"
          />
        )}
      </svg>
    </div>
  );
}
