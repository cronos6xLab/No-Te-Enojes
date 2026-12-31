import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { GuidedTipsPopover } from './components/GuidedTipsPopover';
import { PauseModal, RulesModal, VictoryModal } from './components/Modals';
import { RoomLobby } from './components/RoomLobby';
import { TitleScreen } from './components/TitleScreen';
import {
  applyMoveInState,
  chooseBotMove,
  createGameState,
  createInitialPlayers,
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
import { normalizeHexColor, sanitizeRoomName } from './game/types';
import { FirestoreMultiplayerClient } from './net/firestoreMultiplayer';
import {
  loadSavedHostRooms,
  loadSavedPlayerName,
  reconcileHydratedRooms,
  removeHostRoom,
  saveHostRooms,
  savePlayerName,
  syncHostRoomFromState,
  type SavedHostRoom,
} from './net/hostRooms';
import { VoiceChatManager } from './net/voiceChat';
import type { VoiceStatusSnapshot } from './net/voiceChat';
import { BoardViewport } from './scene/BoardViewport';
import type { CameraPreset } from './scene/BoardViewport';
import {
  getTipStepsForTour,
  isTipTourSeen,
  markTipTourSeen,
  type TipTourId,
} from './utils/onboardingTips';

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
  const [playerName, setPlayerName] = useState(() =>
    loadSavedPlayerName('Jugador 1'),
  );
  const [roomNameDraft, setRoomNameDraft] = useState('');
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(
    initialParams.current.autostart ? 'local-p1' : null,
  );

  const handlePlayerNameChange = useCallback((name: string) => {
    setPlayerName(name);
    savePlayerName(name);
  }, []);

  const [previewArms, setPreviewArms] = useState<BoardArms>(6);
  const [previewFinish, setPreviewFinish] = useState<BoardFinish>('birch');
  const [preferredColor, setPreferredColor] = useState<MarbleColorId>('red');
  const [preferredCustomHex, setPreferredCustomHex] = useState<string | null>(null);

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
  const [hoveredMoveId, setHoveredMoveId] = useState<string | null>(null);
  const [selectedMarbleId, setSelectedMarbleId] = useState<string | null>(null);
  const [savedRooms, setSavedRooms] = useState<SavedHostRoom[]>(() =>
    loadSavedHostRooms(),
  );
  const [deletingRoomCode, setDeletingRoomCode] = useState<string | null>(null);
  const [resyncing, setResyncing] = useState(false);
  const [activeTipTour, setActiveTipTour] = useState<TipTourId | null>(null);

  const mpRef = useRef<FirestoreMultiplayerClient | null>(null);
  const voiceRef = useRef<VoiceChatManager | null>(null);
  const localBotTimerRef = useRef<number | null>(null);
  const savedRoomsRef = useRef<SavedHostRoom[]>(savedRooms);
  savedRoomsRef.current = savedRooms;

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

  // First-time guided popup tips: auto-show once per screen (title, lobby, playing)
  useEffect(() => {
    if (initialParams.current.autostart) return;
    if (paused || showRules || gameState.status === 'finished') return;

    const tourId: TipTourId = screen;
    if (isTipTourSeen(tourId)) {
      setActiveTipTour((prev) => (prev && prev !== tourId ? null : prev));
      return;
    }

    const timer = window.setTimeout(() => {
      if (tourId === 'playing') {
        setDockCollapsed(false);
      }
      setActiveTipTour(tourId);
    }, 320);

    return () => clearTimeout(timer);
  }, [screen, paused, showRules, gameState.status]);

  const handleCloseTips = useCallback(() => {
    setActiveTipTour((prev) => {
      if (prev) markTipTourSeen(prev);
      return null;
    });
  }, []);

  const handleOpenTipsForCurrentScreen = useCallback(() => {
    setPaused(false);
    setShowRules(false);
    if (screen === 'playing') {
      setDockCollapsed(false);
    }
    setActiveTipTour(screen);
  }, [screen]);

  // Update 3D preview board while on Title screen
  const handlePreviewArmsChange = useCallback(
    (arms: BoardArms) => {
      setPreviewArms(arms);
      setGameState((prev) => {
        if (prev.roomCode !== 'LOCAL') return prev;
        const players = createInitialPlayers(
          arms,
          arms,
          playerName.trim() || 'Tú',
          'local-p1',
          true,
          preferredColor,
          preferredCustomHex,
        );
        return createGameState({
          roomCode: 'LOCAL',
          targetPlayerCount: arms,
          boardArmsMode: arms,
          boardFinish: prev.boardFinish,
          players,
          status: 'lobby',
        });
      });
    },
    [playerName, preferredColor, preferredCustomHex],
  );

  const handlePreviewFinishChange = useCallback((finish: BoardFinish) => {
    setPreviewFinish(finish);
    setGameState((prev) => ({ ...prev, boardFinish: finish }));
  }, []);

  const handlePreferredColorChange = useCallback(
    (color: MarbleColorId, customHex: string | null) => {
      const normalized = normalizeHexColor(customHex);
      setPreferredColor(color);
      setPreferredCustomHex(normalized);
      setGameState((prev) => {
        if (prev.roomCode !== 'LOCAL') return prev;
        const players = createInitialPlayers(
          prev.targetPlayerCount,
          prev.boardArms,
          playerName.trim() || 'Tú',
          'local-p1',
          true,
          color,
          normalized,
        );
        return createGameState({
          roomCode: 'LOCAL',
          targetPlayerCount: prev.targetPlayerCount,
          boardArmsMode: prev.boardArmsMode,
          boardFinish: prev.boardFinish,
          players,
          status: 'lobby',
        });
      });
    },
    [playerName],
  );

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
          setRoomNameDraft('');
          setIsOnline(true);
          setLocalPlayerId(msg.playerId);
          voiceRef.current?.setLocalPlayerId(msg.playerId);
          voiceRef.current?.setInitialRoster(msg.voiceMembers);
          setGameState(msg.state);
          setScreen(msg.state.status === 'lobby' ? 'lobby' : 'playing');
          setPaused(false);
          setSavedRooms((prev) => {
            const next = syncHostRoomFromState(prev, msg.state, msg.playerId);
            if (next !== prev) saveHostRooms(next);
            return next;
          });
        } else if (msg.type === 'room:state') {
          setGameState(msg.state);
          setScreen((prev) => {
            if (prev === 'title') return prev;
            return msg.state.status === 'lobby' ? 'lobby' : 'playing';
          });
          const seatId = mp.getSeatId();
          setSavedRooms((prev) => {
            const next = syncHostRoomFromState(prev, msg.state, seatId);
            if (next !== prev) saveHostRooms(next);
            return next;
          });
        } else if (msg.type === 'room:kicked') {
          voiceRef.current?.leaveVoice();
          setConnecting(false);
          setIsOnline(false);
          setLocalPlayerId(null);
          setPaused(false);
          setShowRules(false);
          setRoomError(msg.message);
          setScreen('title');
          setGameState((prev) =>
            createGameState({
              roomCode: 'LOCAL',
              targetPlayerCount: prev.boardArms,
              boardArmsMode: prev.boardArms,
              boardFinish: prev.boardFinish,
              status: 'lobby',
            }),
          );
        } else if (msg.type === 'room:error') {
          setConnecting(false);
          setRoomError(msg.message);
        }
      });
    }
    return mpRef.current;
  }, []);

  // Hydrate saved host rooms from Firestore whenever returning to Title screen
  useEffect(() => {
    if (screen !== 'title') return;
    const current = savedRoomsRef.current;
    if (current.length === 0) return;

    let cancelled = false;
    const codes = current.map((r) => r.roomCode);
    const mp = ensureNetwork();
    void mp
      .connect()
      .then(() => mp.fetchHostRoomsStatus(codes))
      .then((liveByCode) => {
        if (cancelled) return;
        const seatId = mp.getSeatId();
        setSavedRooms((prev) => {
          const next = reconcileHydratedRooms(prev, liveByCode, seatId);
          saveHostRooms(next);
          return next;
        });
      })
      .catch(() => {
        // Keep cached list if offline/transient error
      });

    return () => {
      cancelled = true;
    };
  }, [screen, ensureNetwork]);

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
    const targetCount = previewArms === 8 ? 4 : Math.min(4, previewArms);
    const players = createInitialPlayers(
      targetCount,
      previewArms,
      name,
      'local-p1',
      true,
      preferredColor,
      preferredCustomHex,
    );
    const fresh = createGameState({
      roomCode: 'LOCAL',
      targetPlayerCount: targetCount,
      boardArmsMode: previewArms,
      boardFinish: previewFinish,
      players,
      status: 'playing',
    });
    fresh.statusMessage = `Turno de ${name}`;
    setLocalPlayerId(fresh.players[0].id);
    setGameState(fresh);
    setPaused(false);
    setShowRules(false);
    setScreen('playing');
  }, [playerName, previewArms, previewFinish, preferredColor, preferredCustomHex]);

  const handleCreateOnlineRoom = useCallback(async () => {
    setRoomError(null);
    setConnecting(true);
    try {
      const resolvedName = playerName.trim() || 'Anfitrión';
      const resolvedRoomName = sanitizeRoomName(roomNameDraft);
      const mp = ensureNetwork();
      await mp.connect();
      mp.send({
        type: 'room:create',
        playerName: resolvedName,
        roomName: resolvedRoomName,
        targetPlayerCount: previewArms === 3 ? 3 : 4,
        boardArmsMode: previewArms === 3 ? 3 : 'auto',
        boardFinish: previewFinish,
        preferredColor,
        customHex: preferredCustomHex,
      });
    } catch (err) {
      setConnecting(false);
      setRoomError(
        err instanceof Error ? err.message : 'No se pudo crear la sala online.',
      );
    }
  }, [
    ensureNetwork,
    playerName,
    roomNameDraft,
    previewArms,
    previewFinish,
    preferredColor,
    preferredCustomHex,
  ]);

  const handleJoinOnlineRoom = useCallback(
    async (code: string) => {
      setRoomError(null);
      setConnecting(true);
      try {
        const resolvedName = playerName.trim() || 'Invitado';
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
    [ensureNetwork, playerName],
  );

  const handleDeleteSavedRoom = useCallback(
    async (code: string) => {
      setRoomError(null);
      setDeletingRoomCode(code);
      try {
        const mp = ensureNetwork();
        await mp.connect();
        const res = await mp.deleteCreatedRoom(code);
        if (!res.deleted) {
          setRoomError(res.error ?? 'No se pudo eliminar la sala.');
          return;
        }
        setSavedRooms((prev) => {
          const next = removeHostRoom(prev, code);
          saveHostRooms(next);
          return next;
        });
      } catch {
        setRoomError('No se pudo eliminar la sala. Inténtalo de nuevo.');
      } finally {
        setDeletingRoomCode(null);
      }
    },
    [ensureNetwork],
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
        players: createInitialPlayers(
          previewArms,
          previewArms,
          playerName.trim() || 'Tú',
          'local-p1',
          true,
          preferredColor,
          preferredCustomHex,
        ),
        status: 'lobby',
      }),
    );
  }, [
    isOnline,
    previewArms,
    previewFinish,
    playerName,
    preferredColor,
    preferredCustomHex,
  ]);

  const handleUpdateLobbySettings = useCallback(
    (patch: {
      roomName?: string;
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
    (color: MarbleColorId, customHex?: string | null) => {
      const normalized = normalizeHexColor(customHex);
      setPreferredColor(color);
      setPreferredCustomHex(normalized);
      if (!isOnline) return;
      mpRef.current?.send({
        type: 'room:pick_color',
        color,
        customHex: normalized,
      });
    },
    [isOnline],
  );

  const handleKickPlayer = useCallback(
    (playerId: string) => {
      if (!isOnline) return;
      mpRef.current?.send({ type: 'room:kick', playerId });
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
      const name = playerName.trim() || 'Tú';
      const players = createInitialPlayers(
        gameState.players.length,
        gameState.boardArms,
        name,
        'local-p1',
        true,
        preferredColor,
        preferredCustomHex,
      );
      const fresh = createGameState({
        roomCode: 'LOCAL',
        targetPlayerCount: gameState.players.length,
        boardArmsMode: gameState.boardArmsMode,
        boardFinish: gameState.boardFinish,
        rules: gameState.rules,
        players,
        status: 'playing',
      });
      fresh.statusMessage = `Turno de ${name}`;
      setLocalPlayerId(fresh.players[0].id);
      setGameState(fresh);
    }
  }, [
    isOnline,
    gameState.players.length,
    gameState.boardArms,
    gameState.boardArmsMode,
    gameState.boardFinish,
    gameState.rules,
    playerName,
    preferredColor,
    preferredCustomHex,
  ]);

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

  const handleResyncRoom = useCallback(async () => {
    if (resyncing) return;
    setResyncing(true);
    setHoveredMoveId(null);
    setSelectedMarbleId(null);
    setRoomError(null);
    try {
      if (isOnline && mpRef.current) {
        await mpRef.current.resyncActiveRoom();
      } else {
        // Local recovery: trigger fresh state ref so local bot timer and 3D scene settle cleanly
        setGameState((prev) => ({ ...prev }));
      }
    } catch {
      setRoomError('No se pudo recargar la sala. Inténtalo de nuevo.');
    } finally {
      window.setTimeout(() => setResyncing(false), 320);
    }
  }, [isOnline, resyncing]);

  // Unified Keyboard Controls (Enter/Space on Title starts; Space rolls; 1-6 picks moves; Esc/P pauses; C camera; M mute; H dock)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (inInput) return;
      if (activeTipTour) return;

      if (screen === 'title') {
        const inButton = target?.tagName === 'BUTTON';
        if (!inButton && (e.code === 'Space' || e.code === 'Enter')) {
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
    activeTipTour,
  ]);

  const localPlayer = gameState.players.find((p) => p.id === localPlayerId);
  const canRestart = !isOnline || Boolean(localPlayer?.isHost);
  const isLocalHost = Boolean(localPlayer?.isHost);

  const activeTipSteps = useMemo(
    () =>
      activeTipTour
        ? getTipStepsForTour(activeTipTour, { isOnline, isHost: isLocalHost })
        : [],
    [activeTipTour, isOnline, isLocalHost],
  );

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
          onPlayerNameChange={handlePlayerNameChange}
          roomNameDraft={roomNameDraft}
          onRoomNameDraftChange={setRoomNameDraft}
          initialJoinCode={initialParams.current.joinCode}
          previewArms={previewArms}
          previewFinish={previewFinish}
          preferredColor={preferredColor}
          preferredCustomHex={preferredCustomHex}
          onPreviewArmsChange={handlePreviewArmsChange}
          onPreviewFinishChange={handlePreviewFinishChange}
          onPreferredColorChange={handlePreferredColorChange}
          onQuickPlay={handleQuickPlay}
          onCreateOnlineRoom={handleCreateOnlineRoom}
          onJoinOnlineRoom={handleJoinOnlineRoom}
          savedRooms={savedRooms}
          deletingRoomCode={deletingRoomCode}
          onDeleteSavedRoom={handleDeleteSavedRoom}
          onOpenTips={handleOpenTipsForCurrentScreen}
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
          onKickPlayer={handleKickPlayer}
          onStartGame={handleStartOnlineGame}
          onLeaveRoom={handleLeaveToTitle}
          onJoinVoice={() => voiceRef.current?.joinVoice()}
          onLeaveVoice={() => voiceRef.current?.leaveVoice()}
          onToggleMute={() => voiceRef.current?.toggleMute()}
          onToggleDeafen={() => voiceRef.current?.toggleDeafen()}
          resyncing={resyncing}
          onResyncRoom={handleResyncRoom}
          onOpenTips={handleOpenTipsForCurrentScreen}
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
          onKickPlayer={handleKickPlayer}
          resyncing={resyncing}
          onResyncRoom={handleResyncRoom}
        />
      )}

      {screen === 'playing' && paused && gameState.status !== 'finished' && (
        <PauseModal
          onResume={() => setPaused(false)}
          onRestart={handleRestartMatch}
          onReturnTitle={handleLeaveToTitle}
          onOpenTips={handleOpenTipsForCurrentScreen}
          canRestart={canRestart}
          isOnline={isOnline}
          isOnlineHost={isOnline && isLocalHost}
          roomCode={gameState.roomCode}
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

      {/* First-time & on-demand contextual popup tips */}
      <GuidedTipsPopover
        steps={activeTipSteps}
        open={Boolean(activeTipTour) && !paused && !showRules && gameState.status !== 'finished'}
        onFinish={handleCloseTips}
        onDismiss={handleCloseTips}
      />
    </main>
  );
}
