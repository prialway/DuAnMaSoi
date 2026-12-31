import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { ChatChannel, PlayerView, RuleConfig, UserProfile } from '../shared/types.ts';
import { AtmosphericBackground } from './components/AtmosphericBackground.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { GameTableView } from './components/GameTableView.tsx';
import { HistoryModal } from './components/HistoryModal.tsx';
import { HomeView } from './components/HomeView.tsx';
import { LobbyView } from './components/LobbyView.tsx';
import { PublicRoomsModal } from './components/PublicRoomsModal.tsx';
import { RoleCodexModal } from './components/RoleCodexModal.tsx';
import { RoomEntryModal } from './components/RoomEntryModal.tsx';
import { RulesModal } from './components/RulesModal.tsx';
import { TopNav } from './components/TopNav.tsx';
import { soundEngine } from './lib/audio.ts';
import { narratorVoice } from './lib/narratorVoice.ts';
import { voiceChat } from './lib/voiceChat.ts';
import {
  getSavedProfile,
  getSocket,
  loadSession,
  saveProfile,
  saveSession,
} from './lib/socket.ts';

export default function App() {
  const [view, setView] = useState<PlayerView | null>(null);
  const [entryMode, setEntryMode] = useState<'create' | 'join' | null>(null);
  const [inviteCode, setInviteCode] = useState<string>('');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [codexOpen, setCodexOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [publicRoomsOpen, setPublicRoomsOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [seerBanner, setSeerBanner] = useState<{
    targetName: string;
    isWolf: boolean;
    title?: string;
  } | null>(null);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(() => soundEngine.getVolume());
  const [reducedMotion, setReducedMotion] = useState(false);
  const [narratorVoiceEnabled, setNarratorVoiceEnabled] = useState(() =>
    narratorVoice.isEnabled()
  );
  const [narratorSpeaking, setNarratorSpeaking] = useState(false);
  const prevPhaseRef = useRef<string | null>(null);
  const prevNarrationRef = useRef<string>('');
  const profile = getSavedProfile();

  const showError = (msg: string) => {
    setErrorBanner(msg);
    window.setTimeout(() => {
      setErrorBanner((cur) => (cur === msg ? null : cur));
    }, 4500);
  };

  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    const unsub = narratorVoice.subscribe(setNarratorSpeaking);
    return unsub;
  }, []);

  useEffect(() => {
    narratorVoice.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    narratorVoice.setVolume(volume);
  }, [volume]);

  useEffect(() => {
    const socket = getSocket();
    voiceChat.configure(socket, {
      onMicChange: () => {},
      onError: showError,
    });

    const handleConnect = () => {
      const saved = loadSession();
      if (saved) {
        socket.emit('room:reconnect', saved);
      }
    };

    const handleSession = (session: { roomCode: string; playerId: string; sessionToken: string }) => {
      saveSession(session);
      setEntryMode(null);
      setErrorBanner(null);
    };

    const handleState = (nextView: PlayerView) => {
      voiceChat.syncRoom(nextView.roomCode, nextView.myPlayerId);
      const prevPhase = prevPhaseRef.current;
      prevPhaseRef.current = nextView.phase;

      // Play atmospheric cues on phase transitions
      if (prevPhase && prevPhase !== nextView.phase) {
        if (nextView.phase === 'NIGHT') soundEngine.playNightFall();
        else if (nextView.phase === 'DAY_ANNOUNCEMENT') {
          if (nextView.lastNightDeaths.length > 0) soundEngine.playDeathToll();
          else soundEngine.playDawnBell();
        } else if (nextView.phase === 'GAME_OVER') {
          soundEngine.playVictory();
        } else if (nextView.phase === 'VOTE_RESULT' && nextView.lastVoteResult?.lynchedId) {
          soundEngine.playDeathToll();
        }
      }

      // Read aloud new Game Master narration in female voice (when in match & unlocked)
      if (
        nextView.phase !== 'LOBBY' &&
        nextView.narrationText &&
        nextView.narrationText !== prevNarrationRef.current
      ) {
        prevNarrationRef.current = nextView.narrationText;
        void narratorVoice.speak(nextView.narrationText);
      } else if (nextView.phase === 'LOBBY') {
        prevNarrationRef.current = nextView.narrationText || '';
      }

      setView(nextView);
    };

    const handleError = (payload: { message?: string }) => {
      showError(payload?.message || 'Đã xảy ra lỗi không xác định.');
    };

    const handleLeft = () => {
      saveSession(null);
      narratorVoice.stop();
      voiceChat.leaveRoom();
      setView(null);
      prevPhaseRef.current = null;
      prevNarrationRef.current = '';
    };

    const handleReconnectFailed = () => {
      saveSession(null);
    };

    const handleSeerResult = (result: { targetName: string; isWolf: boolean; title?: string }) => {
      soundEngine.playCardFlip();
      setSeerBanner(result);
    };

    socket.on('connect', handleConnect);
    socket.on('room:session', handleSession);
    socket.on('room:state', handleState);
    socket.on('room:error', handleError);
    socket.on('room:left', handleLeft);
    socket.on('room:reconnect_failed', handleReconnectFailed);
    socket.on('seer:result', handleSeerResult);

    if (socket.connected) {
      handleConnect();
    }

    // Check URL invite query param (?room=ABCDEF)
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    if (code && !loadSession()) {
      setInviteCode(code.toUpperCase());
      setEntryMode('join');
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('room:session', handleSession);
      socket.off('room:state', handleState);
      socket.off('room:error', handleError);
      socket.off('room:left', handleLeft);
      socket.off('room:reconnect_failed', handleReconnectFailed);
      socket.off('seer:result', handleSeerResult);
    };
  }, []);

  const handleCreateRoom = (
    name: string,
    avatarId: string,
    roomName: string,
    isPublic: boolean,
    discussionDuration: number
  ) => {
    saveProfile(name, avatarId);
    soundEngine.startAmbient();
    narratorVoice.unlock();
    getSocket().emit('room:create', {
      name,
      avatarId,
      roomName,
      isPublic,
      discussionDuration,
      authToken,
    });
  };

  const handleJoinRoom = (code: string, name: string, avatarId: string) => {
    saveProfile(name, avatarId);
    soundEngine.startAmbient();
    narratorVoice.unlock();
    getSocket().emit('room:join', { roomCode: code, name, avatarId, authToken });
  };

  const handleLeaveRoom = () => {
    getSocket().emit('room:leave');
    saveSession(null);
    narratorVoice.stop();
    setView(null);
    prevPhaseRef.current = null;
    prevNarrationRef.current = '';
  };

  const handleToggleNarratorVoice = () => {
    const next = !narratorVoiceEnabled;
    setNarratorVoiceEnabled(next);
    narratorVoice.setEnabled(next);
    if (next) {
      narratorVoice.unlock();
      if (view && view.phase !== 'LOBBY' && view.narrationText) {
        void narratorVoice.speak(view.narrationText, true);
      } else {
        narratorVoice.preview();
      }
    }
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
    narratorVoice.setMuted(next);
    if (!next) {
      soundEngine.startAmbient();
      narratorVoice.unlock();
    }
  };

  const handleVolumeChange = (nextVol: number) => {
    setVolume(nextVol);
    soundEngine.setVolume(nextVol);
    narratorVoice.setVolume(nextVol);
    if (nextVol > 0 && muted) {
      setMuted(false);
      soundEngine.setMuted(false);
      narratorVoice.setMuted(false);
    }
    if (nextVol > 0) {
      soundEngine.startAmbient();
      narratorVoice.unlock();
    }
  };

  const handleAuthenticated = (token: string, nextUser: UserProfile) => {
    setAuthToken(token);
    setUser(nextUser);
    saveProfile(nextUser.nickname, nextUser.avatarId);
  };

  const handleLogout = () => {
    if (authToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      }).catch(() => {});
    }
    setAuthToken(null);
    setUser(null);
    setAuthOpen(false);
  };

  const bgMode: 'night' | 'dawn' | 'blood' = !view
    ? 'night'
    : view.phase === 'DISCUSSION' ||
        view.phase === 'DAY_ANNOUNCEMENT' ||
        view.phase === 'VOTING' ||
        view.phase === 'DEFENSE'
      ? 'dawn'
      : view.phase === 'DEATH_RESOLUTION' ||
          view.phase === 'VERDICT_VOTE' ||
          view.wolfDoubleKillActive
        ? 'blood'
        : 'night';

  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'user'}>
      <div className="relative min-h-screen bg-[#10131C] text-[#F1EBDD]">
        <AtmosphericBackground mode={bgMode} intensity={view && view.phase !== 'LOBBY' ? 'subtle' : 'full'} />

        <TopNav
          inGame={Boolean(view)}
          onGoHome={() => {
            if (view && (view.phase === 'LOBBY' || view.phase === 'GAME_OVER')) handleLeaveRoom();
            else if (view) setLeaveConfirmOpen(true);
          }}
          onOpenRules={() => setRulesOpen(true)}
          onOpenCodex={() => setCodexOpen(true)}
          onOpenHistory={() => setHistoryOpen(true)}
          onOpenJoin={() => setEntryMode('join')}
          onPlayNow={() => {
            if (view) handleLeaveRoom();
            else setEntryMode('create');
          }}
        />

        {/* Inline Error Toast */}
        <AnimatePresence>
          {errorBanner && !entryMode && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="fixed left-1/2 top-20 z-50 -translate-x-1/2 rounded-sm border border-[#B83D4B] bg-[#26131A]/95 px-5 py-2.5 text-sm text-[#F4B4BC] shadow-xl backdrop-blur-md"
            >
              {errorBanner}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Screen Switcher */}
        <main className="relative z-10">
          {!view && (
            <HomeView
              onPlayNow={() => setEntryMode('create')}
              onCreateRoom={() => setEntryMode('create')}
              onJoinRoom={() => setEntryMode('join')}
              onOpenPublicRooms={() => setPublicRoomsOpen(true)}
              onOpenAuth={() => setAuthOpen(true)}
              userNickname={user?.nickname ?? null}
              onOpenRules={() => setRulesOpen(true)}
              onOpenCodex={() => setCodexOpen(true)}
              onOpenHistory={() => setHistoryOpen(true)}
              muted={muted}
              onToggleMute={handleToggleMute}
              volume={volume}
              onVolumeChange={handleVolumeChange}
              reducedMotion={reducedMotion}
              onToggleMotion={() => setReducedMotion((m) => !m)}
            />
          )}

          {view && view.phase === 'LOBBY' && (
            <LobbyView
              view={view}
              narratorVoiceEnabled={narratorVoiceEnabled}
              onToggleNarratorVoice={handleToggleNarratorVoice}
              onToggleReady={(ready) => getSocket().emit('lobby:ready', { ready })}
              onUpdateConfig={(config: Partial<RuleConfig>) =>
                getSocket().emit('lobby:config', { config })
              }
              onAddBots={(count: number) => getSocket().emit('lobby:add_bot', { count })}
              onRemoveBot={(botId?: string) => getSocket().emit('lobby:remove_bot', { botId })}
              onStartGame={() => {
                narratorVoice.unlock();
                getSocket().emit('game:start');
              }}
              onLeave={handleLeaveRoom}
              onSendChat={(text) => getSocket().emit('chat:send', { channel: 'public', text })}
            />
          )}

          {view && view.phase !== 'LOBBY' && (
            <GameTableView
              view={view}
              narratorVoiceEnabled={narratorVoiceEnabled}
              narratorSpeaking={narratorSpeaking}
              onToggleNarratorVoice={handleToggleNarratorVoice}
              seerBanner={seerBanner}
              onClearSeerBanner={() => setSeerBanner(null)}
              onNightAction={(payload) => getSocket().emit('night:action', payload)}
              onVote={(targetId) => getSocket().emit('day:vote', { targetId })}
              onVerdictVote={(choice) => getSocket().emit('verdict:vote', { choice })}
              onHunterShoot={(targetId) => getSocket().emit('hunter:shoot', { targetId })}
              onSendChat={(channel: ChatChannel, text: string) =>
                getSocket().emit('chat:send', { channel, text })
              }
              onTogglePause={() => getSocket().emit('game:pause_toggle')}
              onSkipDiscussion={() => getSocket().emit('game:skip_discussion')}
              onReplayLobby={() => getSocket().emit('game:replay_lobby')}
              onStartRematch={() => getSocket().emit('game:start')}
              onCreateNewRoom={() => {
                handleLeaveRoom();
                setEntryMode('create');
              }}
              onGoHome={handleLeaveRoom}
              muted={muted}
              onToggleMute={handleToggleMute}
              volume={volume}
              onVolumeChange={handleVolumeChange}
              reducedMotion={reducedMotion}
              onToggleMotion={() => setReducedMotion((m) => !m)}
            />
          )}
        </main>

        {/* Modals */}
        <RoomEntryModal
          key={`${entryMode ?? 'closed'}-${inviteCode}`}
          mode={entryMode}
          initialName={user?.nickname || profile.name}
          initialAvatarId={user?.avatarId || profile.avatarId}
          initialCode={inviteCode}
          error={errorBanner}
          onClose={() => {
            setEntryMode(null);
            setErrorBanner(null);
          }}
          onCreate={handleCreateRoom}
          onJoin={handleJoinRoom}
        />

        <PublicRoomsModal
          open={publicRoomsOpen}
          onClose={() => setPublicRoomsOpen(false)}
          onJoinCode={(code) => {
            setInviteCode(code.toUpperCase());
            setEntryMode('join');
          }}
        />
        <AuthModal
          open={authOpen}
          user={user}
          authToken={authToken}
          onClose={() => setAuthOpen(false)}
          onAuthenticated={handleAuthenticated}
          onLogout={handleLogout}
        />
        <RoleCodexModal open={codexOpen} onClose={() => setCodexOpen(false)} />
        <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
        <HistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} />

        <AnimatePresence>
          {leaveConfirmOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#080A10]/80 p-4 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="w-full max-w-sm rounded-sm border border-[#D9B66F]/45 bg-[#141824] p-6 text-center shadow-2xl"
              >
                <h3 className="font-display text-xl font-bold text-[#F1EBDD]">Rời trận đấu?</h3>
                <p className="mt-2 text-sm text-[#F1EBDD]/75">
                  Trận đấu vẫn đang diễn ra. Bạn có chắc muốn quay về trang chủ?
                </p>
                <div className="mt-5 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setLeaveConfirmOpen(false)}
                    className="cursor-pointer rounded-sm border border-[#F1EBDD]/20 px-4 py-2 text-sm text-[#F1EBDD]/85 hover:bg-[#1F2435]"
                  >
                    Ở lại
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLeaveConfirmOpen(false);
                      handleLeaveRoom();
                    }}
                    className="cursor-pointer rounded-sm border border-[#B83D4B] bg-[#B83D4B] px-5 py-2 text-sm font-semibold text-[#F1EBDD] hover:bg-[#C94B5A]"
                  >
                    Rời về trang chủ
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
