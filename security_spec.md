# Security Specification — No te Enojes 3D (Access-Code Rooms)

## 1. Data Invariants & Master Source of Truth
1. **Access-Code Only Rooms (No Account Required)**: Per user request, family members join purely with a 5-character room access code (`^[A-Z0-9]{5}$`, 33.5M combinations) without requiring Google sign-in.
2. **Zero PII Policy**: `/rooms`, `/voice`, and `/signals` store strictly short display nicknames, marble colors, board coordinates, and ephemeral WebRTC session descriptions — zero emails, phone numbers, or addresses.
3. **No Room Enumeration**: `allow list` on `/rooms` is strictly `false`. Rooms can only be accessed via an exact 5-character code (`getDoc`).
4. **Subcollection Master Gate**: Access to `/rooms/{roomCode}/voice/{memberUid}` and `/rooms/{roomCode}/signals/{signalId}` requires parent room existence (`exists(...)`) and seated membership (`seatId in parentRoom.data.memberUids`) for creates/updates.
5. **Terminal State Locking**: Once `status == 'finished'`, all subsequent updates to that `/rooms/{roomCode}` document are unconditionally denied.
6. **Temporal & Structural Integrity**: `createdAt == request.time` on create (immutable thereafter), `updatedAt == request.time` on create and update, strict `hasAll` + `hasOnly` key allowlists on create, and strict `affectedKeys().hasOnly(...)` per action on update. All strings and arrays carry explicit `.size()` bounds.

## 2. Adversarial Invariants (Must Return PERMISSION_DENIED)
1. **Room Enumeration / Scraping**: `list /rooms` is strictly denied (`allow list: if false;`).
2. **Invalid Room Code Path Poisoning**: `create` or `get` `/rooms/<oversized-or-lowercase-id>` rejected by `isValidRoomCode`.
3. **Shadow Field Injection on Create**: `create /rooms/ABC12` with any extra ghost key rejected by `hasOnly`.
4. **State Shortcutting on Create**: `create /rooms/ABC12` with `status: 'finished'` or `winnerId != null` rejected.
5. **Oversized String / Array Resource Poisoning**: `statusMessage` > 180 chars or `players` > 8 or `marbles` > 40 rejected.
6. **Terminal State Tampering**: `update /rooms/ABC12` when `existing().status == 'finished'` rejected.
7. **Value Poisoning on Whitelisted Key**: `update /rooms/ABC12` setting `diceValue: 99` or `"hacked"` rejected by `isValidRoom`.
8. **Client-Spoofed Timestamps**: `create`/`update` with non-`request.time` timestamp rejected.
9. **Immutable Field Tampering**: changing `createdAt` or `roomCode` on update rejected.
10. **Orphaned Subcollection Write**: writing `/rooms/ZZZZZ/voice/p_abc1` when `/rooms/ZZZZZ` does not exist rejected.
11. **Non-Seated Voice/Signal Injection**: writing voice or signal doc for a `uid` not in `parentRoom.data.memberUids` rejected.
12. **Signal Payload Poisoning / Mutation**: `update` on `/signals/{signalId}` (`allow update: if false;`) or oversized SDP/ICE payload rejected.
