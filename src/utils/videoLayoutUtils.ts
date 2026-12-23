export interface VideoDimensions {
  width: number;
  height: number;
}

export type VideoOrientation = 'portrait' | 'landscape' | 'square' | 'unknown';
export type VideoFitMode = 'contain' | 'cover';

export function classifyStreamOrientation(
  dims: VideoDimensions | null | undefined
): VideoOrientation {
  if (!dims || !Number.isFinite(dims.width) || !Number.isFinite(dims.height)) {
    return 'unknown';
  }
  if (dims.width <= 0 || dims.height <= 0) {
    return 'unknown';
  }
  const ratio = dims.width / dims.height;
  if (ratio > 1.05) return 'landscape';
  if (ratio < 0.95) return 'portrait';
  return 'square';
}

export function extractStreamTrackDimensions(
  stream: MediaStream | null | undefined
): VideoDimensions | null {
  if (!stream || typeof stream.getVideoTracks !== 'function') return null;
  const tracks = stream.getVideoTracks();
  for (const track of tracks) {
    if (track.readyState === 'ended') continue;
    const settings = typeof track.getSettings === 'function' ? track.getSettings() : null;
    if (
      settings &&
      typeof settings.width === 'number' &&
      typeof settings.height === 'number' &&
      settings.width > 0 &&
      settings.height > 0
    ) {
      return { width: settings.width, height: settings.height };
    }
  }
  return null;
}

export function hasLiveVideoTrack(stream: MediaStream | null | undefined): boolean {
  if (!stream || typeof stream.getVideoTracks !== 'function') return false;
  return stream.getVideoTracks().some((track) => track.readyState === 'live');
}

/**
 * Computes exact container dimensions for displaying a video stream inside a stage
 * without stretching or unintentionally cropping the stream.
 */
export function computeFittedVideoBox(params: {
  streamWidth: number;
  streamHeight: number;
  stageWidth: number;
  stageHeight: number;
  fitMode?: VideoFitMode;
}): {
  width: number;
  height: number;
  aspectRatio: number;
  orientation: VideoOrientation;
} {
  const safeStageW = Math.max(0, Math.floor(params.stageWidth));
  const safeStageH = Math.max(0, Math.floor(params.stageHeight));
  const validStream =
    Number.isFinite(params.streamWidth) &&
    Number.isFinite(params.streamHeight) &&
    params.streamWidth > 0 &&
    params.streamHeight > 0;

  if (!validStream || safeStageW <= 0 || safeStageH <= 0) {
    return {
      width: safeStageW,
      height: safeStageH,
      aspectRatio: safeStageH > 0 ? safeStageW / safeStageH : 1,
      orientation: 'unknown',
    };
  }

  const streamAspect = params.streamWidth / params.streamHeight;
  const orientation = classifyStreamOrientation({
    width: params.streamWidth,
    height: params.streamHeight,
  });

  if (params.fitMode === 'cover') {
    return {
      width: safeStageW,
      height: safeStageH,
      aspectRatio: streamAspect,
      orientation,
    };
  }

  const stageAspect = safeStageW / safeStageH;
  let width: number;
  let height: number;
  if (streamAspect > stageAspect) {
    // Stream is wider than stage (e.g., laptop landscape stream inside portrait phone)
    width = safeStageW;
    height = Math.max(1, Math.round(safeStageW / streamAspect));
  } else {
    // Stream is taller than stage (e.g., phone portrait stream inside laptop landscape stage)
    height = safeStageH;
    width = Math.max(1, Math.round(safeStageH * streamAspect));
  }

  return {
    width: Math.min(safeStageW, width),
    height: Math.min(safeStageH, height),
    aspectRatio: streamAspect,
    orientation,
  };
}

/**
 * Computes responsive picture-in-picture preview dimensions based on the local
 * camera stream's actual aspect ratio and available stage/viewport bounds.
 */
export function computeAdaptivePipSize(params: {
  streamWidth?: number | null;
  streamHeight?: number | null;
  stageWidth: number;
  stageHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}): {
  width: number;
  height: number;
  aspectRatio: number;
  orientation: VideoOrientation;
} {
  const safeViewportW = Math.max(320, Math.floor(params.viewportWidth || 390));
  const safeViewportH = Math.max(320, Math.floor(params.viewportHeight || 844));
  const safeStageW = Math.max(240, Math.floor(params.stageWidth || safeViewportW));
  const safeStageH = Math.max(180, Math.floor(params.stageHeight || safeViewportH * 0.7));

  const validStream =
    typeof params.streamWidth === 'number' &&
    typeof params.streamHeight === 'number' &&
    Number.isFinite(params.streamWidth) &&
    Number.isFinite(params.streamHeight) &&
    params.streamWidth > 0 &&
    params.streamHeight > 0;

  // Before metadata resolves, bias temporarily toward viewport orientation instead of forcing 16:9
  const effectiveAspect = validStream
    ? (params.streamWidth as number) / (params.streamHeight as number)
    : safeViewportW >= safeViewportH
      ? 4 / 3
      : 3 / 4;

  const clampedAspect = Math.min(2.4, Math.max(0.42, effectiveAspect));
  const orientation = validStream
    ? classifyStreamOrientation({
        width: params.streamWidth as number,
        height: params.streamHeight as number,
      })
    : safeViewportW >= safeViewportH
      ? 'landscape'
      : 'portrait';

  const isMobile = safeViewportW < 640;
  const isCompactHeight = safeViewportH < 520 || safeStageH < 360;

  const maxLongEdge = isCompactHeight
    ? 112
    : isMobile
      ? safeViewportW < 360
        ? 108
        : 128
      : safeViewportW >= 1280
        ? 192
        : 168;

  const maxWidthByStage = Math.max(72, Math.floor(safeStageW * (isMobile ? 0.3 : 0.24)));
  const maxHeightByStage = Math.max(72, Math.floor(safeStageH * (isCompactHeight ? 0.36 : 0.3)));

  let width: number;
  let height: number;
  if (clampedAspect >= 1) {
    width = Math.min(maxLongEdge, maxWidthByStage);
    height = Math.round(width / clampedAspect);
    if (height > maxHeightByStage) {
      height = maxHeightByStage;
      width = Math.round(height * clampedAspect);
    }
  } else {
    height = Math.min(maxLongEdge, maxHeightByStage);
    width = Math.round(height * clampedAspect);
    if (width > maxWidthByStage) {
      width = maxWidthByStage;
      height = Math.round(width / clampedAspect);
    }
  }

  return {
    width: Math.max(64, width),
    height: Math.max(64, height),
    aspectRatio: clampedAspect,
    orientation,
  };
}
