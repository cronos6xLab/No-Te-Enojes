import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { PauseModal, RulesModal, VictoryModal } from './components/Modals';
import { RoomLobby } from './components/RoomLobby';
import { TitleScreen } from './components/TitleScreen';
import {
  applyMoveInState,
  chooseBotMove,
  createGameState,
  getDistinctTacticalMoves,
  rollDiceInState,
} from './game/engine';
import { soundEngine } from './game/sound';
import type {
  BoardArms,
  BoardFinish,
  GameRulesConfig,
  GameState,
  MarbleColorId,
} from './game/types';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import { FirestoreMultiplayerClient } from './net/firestoreMultiplayer';
import { VoiceChatManager } from './net/voiceChat';
import type { VoiceStatusSnapshot } from './net/voiceChat';
import { BoardViewport } from './scene/BoardViewport';
import type { CameraPreset } from './scene/BoardViewport';

type ScreenMode = 'title' | 'lobby' | 'playing';

const INITIAL_VOICE: VoiceStatusSnapshot = {
  joined: false,
  muted: false,
  deafened: false,
  localSpeaking: false,
  error: null,
  members: [],
};

function readInitialQueryParams() {
  if (typeof window === 'undefined') {
    return { autostart: false, joinCode: '' };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    autostart: params.get('autostart') === '1',
    joinCode: (params.get('room') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6),
  };
}

export default function App() {
  const initialParams = useRef(readInitialQueryParams());

  const [screen, setScreen] = useState<ScreenMode>(
    initialParams.current.autostart ? 'playing' : 'title',
  );
  const [isOnline, setIsOnline] = useState(false);
  const [playerName, setPlayerName] = useState('Jugador 1');
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(
    initialParams.current.autostart ? 'local-p1' : null,
  );

  const [previewArms, setPreviewArms] = useState<BoardArms>(6);
  const [previewFinish, setPreviewFinish] = useState<BoardFinish>('birch');

  const [gameState, setGameState] = useState<GameState>(() =>
    createGameState({
      roomCode: 'LOCAL',
      targetPlayerCount: initialParams.current.autostart ? 4 : 6,
      boardArmsMode: initialParams.current.autostart ? 4 : 6,
      boardFinish: 'birch',
      status: initialParams.current.autostart ? 'playing' : 'lobby',
    }),
  );

  const [paused, setPaused] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('classic');
  const [soundMuted, setSoundMuted] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [voiceSnapshot, setVoiceSnapshot] =
    useState<VoiceStatusSnapshot>(INITIAL_VOICE);
  const [authUser, setAuthUser] = useState<User | null>(() => auth.currentUser);
  const [hoveredMoveId, setHoveredMoveId] = useState<string | null>(null);
  const [selectedMarbleId, setSelectedMarbleId] = useState<string | null>(null);

  const mpRef = useRef<FirestoreMultiplayerClient | null>(null);
  const voiceRef = useRef<VoiceChatManager | null>(null);
  const localBotTimerRef = useRef<number | null>(null);

  // Track Firebase Google Auth state for online rooms
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      if (user?.displayName) {
        setPlayerName((prev) => {
          if (prev.trim() === '' || prev === 'Jugador 1') {
            return user.displayName!.split(' ')[0].slice(0, 18);
          }
          return prev;
        });
      }
    });
    return unsubscribe;
  }, []);

  // Reset transient move hover/selection whenever turn or roll changes
  useEffect(() => {
    setHoveredMoveId(null);
    setSelectedMarbleId(null);
  }, [
    gameState.turnPhase,
    gameState.diceRollSeq,
    gameState.currentPlayerIndex,
    gameState.lastMove?.seq,
  ]);

  // Sync document.body.dataset.state for accessibility and verification
  useEffect(() => {
    let bodyState = 'title';
    if (screen === 'title') {
      bodyState = 'title';
    } else if (screen === 'lobby') {
      bodyState = 'lobby';
    } else if (gameState.status === 'finished') {
      bodyState = 'gameover';
    } else if (paused) {
      bodyState = 'paused';
    } else {
      bodyState = 'playing';
    }
    document.body.dataset.state = bodyState;
  }, [screen, paused, gameState.status]);

  // Update 3D preview board while on Title screen
  const handlePreviewArmsChange = useCallback((arms: BoardArms) => {
    setPreviewArms(arms);
    setGameState((prev) => {
      if (prev.roomCode !== 'LOCAL') return prev;
      return createGameState({
        roomCode: 'LOCAL',
        targetPlayerCount: arms,
        boardArmsMode: arms,
        boardFinish: prev.boardFinish,
        status: 'lobby',
      });
    });
  }, []);

  const handlePreviewFinishChange = useCallback((finish: BoardFinish) => {
    setPreviewFinish(finish);
    setGameState((prev) => ({ ...prev, boardFinish: finish }));
  }, []);

  // Ensure Firestore multiplayer client & voice manager are instantiated on demand
  const ensureNetwork = useCallback(() => {
    if (!mpRef.current) {
      const mp = new FirestoreMultiplayerClient();
      mpRef.current = mp;
      voiceRef.current = new VoiceChatManager(mp, setVoiceSnapshot);

      mp.onMessage((msg) => {
        if (msg.type === 'room:joined') {
          setConnecting(false);
          setRoomError(null);
          setIsOnline(true);
          setLocalPlayerId(msg.playerId);
          voiceRef.current?.setLocalPlayerId(msg.playerId);
          voiceRef.current?.setInitialRoster(msg.voiceMembers);
          setGameState(msg.state);
          setScreen(msg.state.status === 'playing' ? 'playing' : 'lobby');
          setPaused(false);
        } else if (msg.type === 'room:state') {
          setGameState(msg.state);
          setScreen((prev) => {
            if (prev === 'title') return prev;
            return msg.state.status === 'lobby' ? 'lobby' : 'playing';
          });
        } else if (msg.type === 'room:error') {
          setConnecting(false);
          setRoomError(msg.message);
        }
      });
    }
    return mpRef.current;
  }, []);

  useEffect(() => {
    return () => {
      if (localBotTimerRef.current !== null) {
        clearTimeout(localBotTimerRef.current);
      }
      voiceRef.current?.dispose();
      mpRef.current?.disconnect();
    };
  }, []);

  // Local Quick-Play Bot automation (online rooms run bots authoritatively on server!)
  useEffect(() => {
    if (localBotTimerRef.current !== null) {
      clearTimeout(localBotTimerRef.current);
      localBotTimerRef.current = null;
    }
    if (isOnline || screen !== 'playing' || paused || gameState.status !== 'playing') {
      return;
    }

    const active = gameState.players[gameState.currentPlayerIndex];
    if (!active || !active.isBot) return;

    if (gameState.turnPhase === 'waiting_roll') {
      localBotTimerRef.current = window.setTimeout(() => {
        setGameState((prev) => rollDiceInState(prev));
      }, 720);
    } else if (gameState.turnPhase === 'choosing_move') {
      localBotTimerRef.current = window.setTimeout(() => {
        setGameState((prev) => {
          const pick = chooseBotMove(prev);
          return pick ? applyMoveInState(prev, pick.id) : prev;
        });
      }, 820);
    }

    return () => {
      if (localBotTimerRef.current !== null) {
        clearTimeout(localBotTimerRef.current);
        localBotTimerRef.current = null;
      }
    };
  }, [isOnline, screen, paused, gameState]);

  // Actions
  const handleQuickPlay = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    voiceRef.current?.leaveVoice();
    mpRef.current?.disconnect();
    setIsOnline(false);
    setRoomError(null);
    const name = playerName.trim() || 'Tú';
    const fresh = createGameState({
      roomCode: 'LOCAL',
      targetPlayerCount: previewArms === 8 ? 4 : Math.min(4, previewArms),
      boardArmsMode: previewArms,
      boardFinish: previewFinish,
      status: 'playing',
    });
    fresh.players[0].name = name;
    fresh.statusMessage = `Turno de ${name}`;
    setLocalPlayerId(fresh.players[0].id);
    setGameState(fresh);
    setPaused(false);
    setShowRules(false);
    setScreen('playing');
  }, [playerName, previewArms, previewFinish]);

  const ensureSignedInForOnline = useCallback(async (): Promise<User> => {
    if (auth.currentUser) return auth.currentUser;
    try {
      const user = await signInWithGoogle();
      setAuthUser(user);
      return user;
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        throw new Error('Se canceló el inicio de sesión con Google.');
      }
      if (code === 'auth/popup-blocked') {
        throw new Error('Tu navegador bloqueó la ventana de Google. Permite ventanas emergentes e intenta de nuevo.');
      }
      throw new Error('No se pudo iniciar sesión con Google para entrar a salas online.');
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    voiceRef.current?.leaveVoice();
    mpRef.current?.disconnect();
    setRoomError(null);
    await signOutUser();
    setAuthUser(null);
  }, []);

  const handleCreateOnlineRoom = useCallback(async () => {
    setRoomError(null);
    setConnecting(true);
    try {
      const user = await ensureSignedInForOnline();
      const resolvedName =
        playerName.trim() && playerName !== 'Jugador 1'
          ? playerName.trim()
          : user.displayName?.split(' ')[0]?.slice(0, 18) || 'Anfitrión';
      const mp = ensureNetwork();
      await mp.connect();
      mp.send({
        type: 'room:create',
        playerName: resolvedName,
        targetPlayerCount: 4,
        boardArmsMode: 'auto',
        boardFinish: previewFinish,
      });
    } catch (err) {
      setConnecting(false);
      setRoomError(
        err instanceof Error ? err.message : 'No se pudo crear la sala online.',
      );
    }
  }, [ensureSignedInForOnline, ensureNetwork, playerName, previewFinish]);

  const handleJoinOnlineRoom = useCallback(
    async (code: string) => {
      setRoomError(null);
      setConnecting(true);
      try {
        const user = await ensureSignedInForOnline();
        const resolvedName =
          playerName.trim() && playerName !== 'Jugador 1'
            ? playerName.trim()
            : user.displayName?.split(' ')[0]?.slice(0, 18) || 'Invitado';
        const mp = ensureNetwork();
        await mp.connect();
        mp.send({
          type: 'room:join',
          roomCode: code,
          playerName: resolvedName,
        });
      } catch (err) {
        setConnecting(false);
        setRoomError(
          err instanceof Error ? err.message : 'No se pudo unir a la sala online.',
        );
      }
    },
    [ensureSignedInForOnline, ensureNetwork, playerName],
  );

  const handleLeaveToTitle = useCallback(() => {
    voiceRef.current?.leaveVoice();
    if (isOnline) {
      mpRef.current?.send({ type: 'room:leave' });
    }
    setIsOnline(false);
    setLocalPlayerId(null);
    setPaused(false);
    setShowRules(false);
    setRoomError(null);
    setScreen('title');
    setGameState(
      createGameState({
        roomCode: 'LOCAL',
        targetPlayerCount: previewArms,
        boardArmsMode: previewArms,
        boardFinish: previewFinish,
        status: 'lobby',
      }),
    );
  }, [isOnline, previewArms, previewFinish]);

  const handleUpdateLobbySettings = useCallback(
    (patch: {
      targetPlayerCount?: number;
      boardArmsMode?: 'auto' | BoardArms;
      boardFinish?: BoardFinish;
      rules?: Partial<GameRulesConfig>;
    }) => {
      if (!isOnline) return;
      mpRef.current?.send({ type: 'room:settings', ...patch });
    },
    [isOnline],
  );

  const handlePickColor = useCallback(
    (color: MarbleColorId) => {
      if (!isOnline) return;
      mpRef.current?.send({ type: 'room:pick_color', color });
    },
    [isOnline],
  );

  const handleStartOnlineGame = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (!isOnline) return;
    mpRef.current?.send({ type: 'room:start' });
  }, [isOnline]);

  const handleRestartMatch = useCallback(() => {
    setPaused(false);
    if (isOnline) {
      mpRef.current?.send({ type: 'room:restart' });
    } else {
      const fresh = createGameState({
        roomCode: 'LOCAL',
        targetPlayerCount: gameState.players.length,
        boardArmsMode: gameState.boardArmsMode,
        boardFinish: gameState.boardFinish,
        rules: gameState.rules,
        status: 'playing',
      });
      fresh.players[0].name = playerName.trim() || 'Tú';
      fresh.statusMessage = `Turno de ${fresh.players[0].name}`;
      setLocalPlayerId(fresh.players[0].id);
      setGameState(fresh);
    }
  }, [isOnline, gameState.players.length, gameState.boardArmsMode, gameState.boardFinish, gameState.rules, playerName]);

  const handleRollDice = useCallback(() => {
    if (screen !== 'playing' || paused || gameState.status !== 'playing') return;
    const active = gameState.players[gameState.currentPlayerIndex];
    if (!active || active.isBot) return;
    if (localPlayerId !== null && active.id !== localPlayerId) return;
    if (gameState.turnPhase !== 'waiting_roll') return;

    if (isOnline) {
      mpRef.current?.send({ type: 'game:roll' });
    } else {
      setGameState((prev) => rollDiceInState(prev));
    }
  }, [screen, paused, gameState, localPlayerId, isOnline]);

  const handleSelectMove = useCallback(
    (moveId: string) => {
      if (screen !== 'playing' || paused || gameState.status !== 'playing') return;
      if (isOnline) {
        mpRef.current?.send({ type: 'game:move', moveId });
      } else {
        setGameState((prev) => applyMoveInState(prev, moveId));
      }
    },
    [screen, paused, gameState.status, isOnline],
  );

  const handleCycleCamera = useCallback(() => {
    setCameraPreset((prev) =>
      prev === 'classic' ? 'top' : prev === 'top' ? 'player' : 'classic',
    );
  }, []);

  const handleToggleSound = useCallback(() => {
    const nextMuted = soundEngine.toggleMute();
    setSoundMuted(nextMuted);
  }, []);

  // Unified Keyboard Controls (Enter/Space on Title starts; Space rolls; 1-6 picks moves; Esc/P pauses; C camera; M mute; H dock)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (inInput) return;

      if (screen === 'title') {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          handleQuickPlay();
        }
        return;
      }

      if (screen === 'playing') {
        if (e.code === 'Escape' || e.key === 'p' || e.key === 'P') {
          e.preventDefault();
          if (showRules) {
            setShowRules(false);
          } else if (gameState.status !== 'finished') {
            setPaused((p) => !p);
          }
          return;
        }
        if (paused || showRules || gameState.status === 'finished') return;

        if (e.code === 'Space') {
          e.preventDefault();
          handleRollDice();
        } else if (e.key === 'c' || e.key === 'C') {
          handleCycleCamera();
        } else if (e.key === 'm' || e.key === 'M') {
          handleToggleSound();
        } else if (e.key === 'h' || e.key === 'H') {
          setDockCollapsed((v) => !v);
        } else if (e.key >= '1' && e.key <= '9') {
          const idx = Number(e.key) - 1;
          const displayed = getDistinctTacticalMoves(
            gameState.validMoves,
            selectedMarbleId,
          );
          const mv = displayed[idx];
          if (mv) handleSelectMove(mv.id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    screen,
    paused,
    showRules,
    gameState.status,
    gameState.validMoves,
    selectedMarbleId,
    handleQuickPlay,
    handleRollDice,
    handleSelectMove,
    handleCycleCamera,
    handleToggleSound,
  ]);

  const localPlayer = gameState.players.find((p) => p.id === localPlayerId);
  const canRestart = !isOnline || Boolean(localPlayer?.isHost);

  return (
    <main className="relative w-full h-full overflow-hidden">
      {/* Dedicated Isolated Full-Viewport 3D WebGL Scene */}
      <BoardViewport
        gameState={gameState}
        localPlayerId={localPlayerId}
        cameraPreset={cameraPreset}
        isTitleScreen={screen === 'title'}
        hasSidePanel={screen === 'title' || screen === 'lobby'}
        hoveredMoveId={hoveredMoveId}
        selectedMarbleId={selectedMarbleId}
        onHoverMove={setHoveredMoveId}
        onSelectMarble={setSelectedMarbleId}
        onRollDice={handleRollDice}
        onSelectMove={handleSelectMove}
      />

      {/* Screen Overlay Layer */}
      {screen === 'title' && (
        <TitleScreen
          playerName={playerName}
          onPlayerNameChange={setPlayerName}
          initialJoinCode={initialParams.current.joinCode}
          previewArms={previewArms}
          previewFinish={previewFinish}
          onPreviewArmsChange={handlePreviewArmsChange}
          onPreviewFinishChange={handlePreviewFinishChange}
          onQuickPlay={handleQuickPlay}
          onCreateOnlineRoom={handleCreateOnlineRoom}
          onJoinOnlineRoom={handleJoinOnlineRoom}
          signedInLabel={authUser?.displayName || authUser?.email || null}
          onSignOut={handleSignOut}
          errorMessage={roomError}
          connecting={connecting}
        />
      )}

      {screen === 'lobby' && (
        <RoomLobby
          gameState={gameState}
          localPlayerId={localPlayerId}
          voice={voiceSnapshot}
          onUpdateSettings={handleUpdateLobbySettings}
          onPickColor={handlePickColor}
          onStartGame={handleStartOnlineGame}
          onLeaveRoom={handleLeaveToTitle}
          onJoinVoice={() => voiceRef.current?.joinVoice()}
          onLeaveVoice={() => voiceRef.current?.leaveVoice()}
          onToggleMute={() => voiceRef.current?.toggleMute()}
          onToggleDeafen={() => voiceRef.current?.toggleDeafen()}
        />
      )}

      {screen === 'playing' && (
        <GameHud
          gameState={gameState}
          localPlayerId={localPlayerId}
          isOnline={isOnline}
          cameraPreset={cameraPreset}
          soundMuted={soundMuted}
          voice={voiceSnapshot}
          dockCollapsed={dockCollapsed}
          hoveredMoveId={hoveredMoveId}
          selectedMarbleId={selectedMarbleId}
          onHoverMove={setHoveredMoveId}
          onSelectMarble={setSelectedMarbleId}
          onToggleDock={() => setDockCollapsed((v) => !v)}
          onRollDice={handleRollDice}
          onSelectMove={handleSelectMove}
          onCycleCamera={handleCycleCamera}
          onToggleSound={handleToggleSound}
          onOpenRules={() => setShowRules(true)}
          onOpenPause={() => setPaused(true)}
          onJoinVoice={() => voiceRef.current?.joinVoice()}
          onLeaveVoice={() => voiceRef.current?.leaveVoice()}
          onToggleVoiceMute={() => voiceRef.current?.toggleMute()}
          onToggleVoiceDeafen={() => voiceRef.current?.toggleDeafen()}
        />
      )}

      {screen === 'playing' && paused && gameState.status !== 'finished' && (
        <PauseModal
          onResume={() => setPaused(false)}
          onRestart={handleRestartMatch}
          onReturnTitle={handleLeaveToTitle}
          canRestart={canRestart}
        />
      )}

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}

      {screen === 'playing' && gameState.status === 'finished' && (
        <VictoryModal
          gameState={gameState}
          canRestart={canRestart}
          onPlayAgain={handleRestartMatch}
          onReturnTitle={handleLeaveToTitle}
        />
      )}
    </main>
  );
}
