import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyStreamOrientation,
  computeAdaptivePipSize,
  computeFittedVideoBox,
  extractStreamTrackDimensions,
  hasLiveVideoTrack,
} from './videoLayoutUtils';

test('classifyStreamOrientation identifies portrait, landscape, square, and invalid streams', () => {
  assert.equal(classifyStreamOrientation({ width: 720, height: 1280 }), 'portrait');
  assert.equal(classifyStreamOrientation({ width: 1280, height: 720 }), 'landscape');
  assert.equal(classifyStreamOrientation({ width: 720, height: 720 }), 'square');
  assert.equal(classifyStreamOrientation({ width: 0, height: 720 }), 'unknown');
  assert.equal(classifyStreamOrientation(null), 'unknown');
});

test('computeFittedVideoBox fits portrait phone video inside landscape laptop stage without cropping', () => {
  // Portrait 720x1280 (9:16) on laptop 1280x720 stage
  const box = computeFittedVideoBox({
    streamWidth: 720,
    streamHeight: 1280,
    stageWidth: 1280,
    stageHeight: 720,
    fitMode: 'contain',
  });
  assert.equal(box.orientation, 'portrait');
  assert.equal(box.height, 720);
  assert.equal(box.width, 405);
  assert.ok(box.width < 1280);
});

test('computeFittedVideoBox fits landscape laptop video inside portrait mobile stage without cropping', () => {
  // Landscape 1280x720 (16:9) on mobile portrait 360x640 stage
  const box = computeFittedVideoBox({
    streamWidth: 1280,
    streamHeight: 720,
    stageWidth: 360,
    stageHeight: 640,
    fitMode: 'contain',
  });
  assert.equal(box.orientation, 'landscape');
  assert.equal(box.width, 360);
  assert.equal(box.height, 203);
  assert.ok(box.height < 640);
});

test('computeFittedVideoBox handles portrait-on-portrait, landscape-on-landscape, and cover toggle', () => {
  const portraitOnPhone = computeFittedVideoBox({
    streamWidth: 720,
    streamHeight: 1280,
    stageWidth: 390,
    stageHeight: 700,
    fitMode: 'contain',
  });
  assert.equal(portraitOnPhone.width, 390);
  assert.equal(portraitOnPhone.height, 693);

  const landscapeOnDesktop = computeFittedVideoBox({
    streamWidth: 1920,
    streamHeight: 1080,
    stageWidth: 1440,
    stageHeight: 810,
    fitMode: 'contain',
  });
  assert.equal(landscapeOnDesktop.width, 1440);
  assert.equal(landscapeOnDesktop.height, 810);

  const coverBox = computeFittedVideoBox({
    streamWidth: 720,
    streamHeight: 1280,
    stageWidth: 1280,
    stageHeight: 720,
    fitMode: 'cover',
  });
  assert.equal(coverBox.width, 1280);
  assert.equal(coverBox.height, 720);
});

test('computeAdaptivePipSize adapts preview dimensions to camera orientation across phone, landscape mobile, and desktop', () => {
  // Portrait local mobile camera on narrow 320px phone
  const narrowPhonePip = computeAdaptivePipSize({
    streamWidth: 720,
    streamHeight: 1280,
    stageWidth: 300,
    stageHeight: 480,
    viewportWidth: 320,
    viewportHeight: 568,
  });
  assert.equal(narrowPhonePip.orientation, 'portrait');
  assert.ok(narrowPhonePip.height > narrowPhonePip.width);
  assert.ok(narrowPhonePip.width <= 90);
  assert.ok(narrowPhonePip.height <= 120);

  // Landscape local camera on 1440x900 desktop
  const desktopLandscapePip = computeAdaptivePipSize({
    streamWidth: 1280,
    streamHeight: 720,
    stageWidth: 1200,
    stageHeight: 720,
    viewportWidth: 1440,
    viewportHeight: 900,
  });
  assert.equal(desktopLandscapePip.orientation, 'landscape');
  assert.ok(desktopLandscapePip.width > desktopLandscapePip.height);
  assert.ok(desktopLandscapePip.width <= 192);

  // Landscape mobile (e.g., rotated 844x390 phone) keeps PiP compact so controls and faces stay clear
  const landscapeMobilePip = computeAdaptivePipSize({
    streamWidth: 1280,
    streamHeight: 720,
    stageWidth: 800,
    stageHeight: 260,
    viewportWidth: 844,
    viewportHeight: 390,
  });
  assert.ok(landscapeMobilePip.height <= Math.floor(260 * 0.36));
  assert.ok(landscapeMobilePip.width <= 112);
});

test('extractStreamTrackDimensions and hasLiveVideoTrack inspect mock MediaStream tracks safely', () => {
  const endedStream = {
    getVideoTracks: () => [
      { readyState: 'ended', getSettings: () => ({ width: 720, height: 1280 }) },
    ],
  } as unknown as MediaStream;

  assert.equal(hasLiveVideoTrack(endedStream), false);
  assert.equal(extractStreamTrackDimensions(endedStream), null);

  const liveStream = {
    getVideoTracks: () => [
      { readyState: 'live', getSettings: () => ({ width: 720, height: 1280 }) },
    ],
  } as unknown as MediaStream;

  assert.equal(hasLiveVideoTrack(liveStream), true);
  assert.deepEqual(extractStreamTrackDimensions(liveStream), { width: 720, height: 1280 });
  assert.equal(hasLiveVideoTrack(null), false);
});
