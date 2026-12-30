import type {
  BoardArms,
  BoardFinish,
  GameRulesConfig,
  GameState,
  MarbleColorId,
} from '../game/types';

export type ClientMessage =
  | {
      type: 'room:create';
      playerName: string;
      roomName?: string;
      targetPlayerCount?: number;
      boardArmsMode?: 'auto' | BoardArms;
      boardFinish?: BoardFinish;
      preferredColor?: MarbleColorId;
      customHex?: string | null;
    }
  | { type: 'room:join'; roomCode: string; playerName: string }
  | { type: 'room:leave' }
  | {
      type: 'room:settings';
      roomName?: string;
      targetPlayerCount?: number;
      boardArmsMode?: 'auto' | BoardArms;
      boardFinish?: BoardFinish;
      rules?: Partial<GameRulesConfig>;
    }
  | { type: 'room:pick_color'; color: MarbleColorId; customHex?: string | null }
  | { type: 'room:kick'; playerId: string }
  | { type: 'room:start' }
  | { type: 'room:restart' }
  | { type: 'game:roll' }
  | { type: 'game:move'; moveId: string }
  | { type: 'rtc:join'; muted: boolean }
  | { type: 'rtc:leave' }
  | { type: 'rtc:mute'; muted: boolean }
  | { type: 'rtc:offer'; toPlayerId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:answer'; toPlayerId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:ice'; toPlayerId: string; candidate: RTCIceCandidateInit };

export interface VoiceRosterMember {
  playerId: string;
  name: string;
  muted: boolean;
}

export type ServerMessage =
  | { type: 'room:joined'; playerId: string; state: GameState; voiceMembers: VoiceRosterMember[] }
  | { type: 'room:state'; state: GameState }
  | { type: 'room:kicked'; message: string }
  | { type: 'room:error'; message: string }
  | { type: 'rtc:roster'; members: VoiceRosterMember[] }
  | { type: 'rtc:offer'; fromPlayerId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:answer'; fromPlayerId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:ice'; fromPlayerId: string; candidate: RTCIceCandidateInit };

export interface MultiplayerTransport {
  connect(): Promise<void>;
  send(msg: ClientMessage): void;
  onMessage(handler: (msg: ServerMessage) => void): () => void;
  disconnect(): void;
}

