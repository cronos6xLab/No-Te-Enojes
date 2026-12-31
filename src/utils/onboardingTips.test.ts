import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTipPlacement,
  getTipStepsForTour,
  isTipTourSeen,
  markTipTourSeen,
  resetAllTipTours,
  type StorageLike,
} from './onboardingTips';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, val) => {
      map.set(key, val);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('onboarding tip tours track first-time seen state independently and reset cleanly', () => {
  const store = createMemoryStorage();

  assert.equal(isTipTourSeen('title', store), false);
  assert.equal(isTipTourSeen('lobby', store), false);
  assert.equal(isTipTourSeen('playing', store), false);

  markTipTourSeen('title', store);
  assert.equal(isTipTourSeen('title', store), true);
  assert.equal(isTipTourSeen('playing', store), false);

  markTipTourSeen('playing', store);
  assert.equal(isTipTourSeen('playing', store), true);

  resetAllTipTours(store);
  assert.equal(isTipTourSeen('title', store), false);
  assert.equal(isTipTourSeen('playing', store), false);
});

test('tip step lists cover title, lobby, offline playing, and online playing controls', () => {
  const titleSteps = getTipStepsForTour('title');
  const lobbySteps = getTipStepsForTour('lobby', { isOnline: true, isHost: true });
  const playingOffline = getTipStepsForTour('playing', { isOnline: false });
  const playingOnline = getTipStepsForTour('playing', { isOnline: true });

  assert.ok(titleSteps.length >= 4);
  assert.ok(lobbySteps.length >= 3);
  assert.ok(playingOffline.length >= 5);
  assert.equal(playingOnline.length, playingOffline.length + 1);
  assert.ok(playingOnline.some((s) => s.id === 'playing-voice'));
  assert.ok(playingOnline.some((s) => s.id === 'playing-resync'));
});

test('computeTipPlacement keeps popup cards strictly inside both desktop and mobile viewports', () => {
  const desktop = { width: 1440, height: 900 };
  const mobile = { width: 390, height: 844 };

  // Desktop left-panel target -> places cleanly to the right
  const desktopRight = computeTipPlacement(
    { top: 180, left: 32, width: 340, height: 120, right: 372, bottom: 300 },
    desktop,
    312,
    180,
    'right',
  );
  assert.equal(desktopRight.placement, 'right');
  assert.ok(desktopRight.left >= 372);
  assert.ok(desktopRight.left + 312 <= desktop.width - 12);
  assert.ok(desktopRight.arrowY !== null);

  // Mobile bottom roll button -> places cleanly above without clipping left/right/top
  const mobileRoll = computeTipPlacement(
    { top: 720, left: 20, width: 350, height: 44, right: 370, bottom: 764 },
    mobile,
    312,
    190,
    'top',
  );
  assert.equal(mobileRoll.placement, 'top');
  assert.ok(mobileRoll.top >= 12);
  assert.ok(mobileRoll.top + 190 <= 720);
  assert.ok(mobileRoll.left >= 12);
  assert.ok(mobileRoll.left + 312 <= mobile.width - 12);
  assert.ok(mobileRoll.arrowX !== null);

  // Mobile top-right utility icon -> places cleanly below and stays inside right edge
  const mobileTopRight = computeTipPlacement(
    { top: 12, left: 344, width: 34, height: 34, right: 378, bottom: 46 },
    mobile,
    312,
    190,
    'bottom',
  );
  assert.equal(mobileTopRight.placement, 'bottom');
  assert.ok(mobileTopRight.top >= 46);
  assert.ok(mobileTopRight.left >= 12);
  assert.ok(mobileTopRight.left + 312 <= mobile.width - 12);

  // Null target (3D board orbit tip) -> centered safely inside viewport
  const centered = computeTipPlacement(null, mobile, 312, 180, 'center');
  assert.equal(centered.placement, 'center');
  assert.ok(centered.left >= 12 && centered.left + 312 <= mobile.width - 12);
  assert.ok(centered.top >= 12 && centered.top + 180 <= mobile.height - 12);
});
