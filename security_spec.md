# Security Specification — No te Enojes 3D (Firestore ABAC & Zero-Trust)

## 1. Data Invariants & Master Source of Truth
1. **Master Source of Truth**: `/rooms/{roomCode}` is the parent resource. Its strictly bounded `memberUids` list (`1 <= size <= 8`) and `hostUid` define membership and host authority for the room and both subcollections (`/voice` and `/signals`).
2. **Zero PII Policy**: `/rooms`, `/voice`, and `/signals` store strictly display nicknames, marble colors, coordinates, and ephemeral WebRTC session descriptions — zero emails, phone numbers, or addresses.
3. **Verified Authentication Only**: Every read and write requires `request.auth != null && request.auth.token.email_verified == true`.
4. **No Room Enumeration**: `allow list` on `/rooms` is strictly `false`. Players join exclusively by exact 5-character invite code (`getDoc`).
5. **Subcollection Master Gate**: Access to `/rooms/{roomCode}/voice/{memberUid}` and `/rooms/{roomCode}/signals/{signalId}` requires a live `get()` check confirming `request.auth.uid in parentRoom.data.memberUids`. Leaving a room revokes subcollection access synchronously.
6. **Turn Authority & Host Authority**:
   - Only `hostUid` may change lobby settings, start the match, restart an active match, or advance a Bot's turn.
   - During `status == 'playing'`, only the active turn player (`existing().players[existing().currentPlayerIndex].id == request.auth.uid`) — or `hostUid` when the active seat is a Bot — may execute gameplay transitions.
7. **Terminal State Locking**: Once `status == 'finished'`, all subsequent updates to that `/rooms/{roomCode}` document are unconditionally denied.
8. **Temporal & Structural Integrity**: `createdAt == request.time` on create (immutable thereafter), `updatedAt == request.time` on create and update, strict `hasAll` + `hasOnly` key allowlists on create, and strict `affectedKeys().hasOnly(...)` per action on update. All strings and arrays carry explicit `.size()` bounds.

## 2. The "Dirty Dozen" Adversarial Payloads
Each payload below MUST return `PERMISSION_DENIED`:

1. **Unauthenticated Room Create**: `create /rooms/ABC12` with `auth = null`.
2. **Unverified Email Spoof**: `create /rooms/ABC12` with `auth = { uid: 'u1', email_verified: false }`.
3. **Room Enumeration / Scraping**: `list /rooms` by any authenticated verified user.
4. **Shadow Field Injection on Create**: `create /rooms/ABC12` including all valid keys plus ghost key `isVerified: true`.
5. **Host Identity Spoofing on Create**: `create /rooms/ABC12` by `u1` with `hostUid: 'victim-uid'`.
6. **State Shortcutting on Create**: `create /rooms/ABC12` with `status: 'finished'` and `winnerId: 'u1'`.
7. **Resource Poisoning (Oversized ID / String)**: `create /rooms/<200-char-id>` or `statusMessage` > 180 chars.
8. **Out-of-Turn Hijack**: `update /rooms/ABC12` during `'playing'` by seated player `u2` when `currentPlayerIndex` points to `u1`.
9. **Terminal State Tampering**: `update /rooms/ABC12` when `existing().status == 'finished'` attempting to flip `winnerId` or reset `status` to `'playing'`.
10. **Value Poisoning on Whitelisted Key**: `update /rooms/ABC12` changing only `diceValue` (whitelisted in gameplay action) to `"hacked"` or `99`.
11. **Non-Member Subcollection Intrusion (Master Gate Bypass)**: `create` or `list` `/rooms/ABC12/voice/intruder` or `/rooms/ABC12/signals/s1` by verified user `u9` who is NOT in `memberUids`.
12. **Cross-User Signal Snooping / Spoofing**: `list /rooms/ABC12/signals` without filtering `toUid == request.auth.uid`, or `create /rooms/ABC12/signals/s1` by `u1` setting `fromUid: 'u2'`.
