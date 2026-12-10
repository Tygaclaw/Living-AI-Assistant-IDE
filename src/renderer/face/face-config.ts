/** Builds the dot engine setup from the settings registry and the Face Pack manifest. */
import { getDefaultSettings, type SettingValue } from '../../main/settings/registry';
import {
  bootLevel,
  boxInCrop,
  gridRows,
  scanPosition,
  snapPitch,
  type Box,
} from '../../shared/face-dots';
import { theme } from '../theme';
import manifest from '../../../assets/face/pack/manifest.json';
import type { DotEngineConfig, DotFrame } from './dot-engine';
import type { EyeShape, RigGeometry } from '../../shared/face-warp';
import type { RigSettings } from '../../shared/face-rig';

export interface FaceManifest {
  name: string;
  standIn?: boolean;
  base: string;
  size: { width: number; height: number };
  crop: Box;
  regions: Record<string, Box>;
  detailRegions: string[];
  highlightRegions: string[];
  rig: { eyeL: EyeShape; eyeR: EyeShape; brows: EyeShape; mouth: EyeShape; chinY: number };
  landmarks: Record<string, { x: number; y: number }>;
}

export const FACE_MANIFEST = manifest as FaceManifest;
export const FACE_PICTURE_URL = new URL(`../../../assets/face/pack/${FACE_MANIFEST.base}`, import.meta.url).href;

export type FaceSettings = Record<string, SettingValue>;
export const FACE_SETTINGS: FaceSettings = getDefaultSettings();

const HEX_CHANNEL = 255;
const MS_PER_SECOND = 1000;
const HEX_BASE = 16;

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  const channel = (index: number) => parseInt(value.slice(index * 2, index * 2 + 2), HEX_BASE) / HEX_CHANNEL;
  return [channel(0), channel(1), channel(2)];
}

const n = (settings: FaceSettings, id: string) => Number(settings[id]);

export function buildEngineConfig(settings: FaceSettings, devicePixelRatio: number, columnsOverride?: number, pitchOverride?: number): DotEngineConfig {
  const crop = FACE_MANIFEST.crop;
  const columns = Math.round(columnsOverride ?? n(settings, 'face.dotColumns'));
  return {
    columns,
    rows: gridRows(columns, crop),
    pitch: pitchOverride ?? snapPitch(n(settings, 'face.dotPitchPx'), devicePixelRatio, n(settings, 'face.minDotPitchPx')),
    crop,
    taps: Math.round(n(settings, 'face.sampleTaps')),
    tone: {
      blackPoint: n(settings, 'face.blackPoint'),
      whitePoint: n(settings, 'face.whitePoint'),
      gamma: n(settings, 'face.gamma'),
      contrast: n(settings, 'face.contrast'),
    },
    detail: {
      localSharpen: n(settings, 'face.localSharpen'),
      eyeDetailBoost: n(settings, 'face.eyeDetailBoost'),
      detailRegionSoftness: n(settings, 'face.detailRegionSoftness'),
    },
    detailBoxes: FACE_MANIFEST.detailRegions
      .map((name) => FACE_MANIFEST.regions[name])
      .filter(Boolean)
      .map((box) => boxInCrop(box, crop)),
    levels: Math.round(n(settings, 'face.toneLevels')),
    midCurve: n(settings, 'face.midDotCurve'),
    ditherSize: Math.round(n(settings, 'face.ditherSize')),
    fill: n(settings, 'face.dotFill'),
    roundness: n(settings, 'face.dotRoundness'),
    color: hexToRgb(theme.color.faceDot),
    shimmerAmount: n(settings, 'face.shimmerAmount'),
    shimmerSpeed: n(settings, 'face.shimmerSpeed'),
    shimmerScale: n(settings, 'face.shimmerScale'),
    smoothingMs: n(settings, 'face.dotSmoothing'),
    rig: buildRigGeometry(settings),
  };
}

/**
 * What the face looks like at a moment after it first appeared: the fade-in
 * level and the one soft light sweep. `busy` is true while either is running,
 * so the loop uses the full frame rate.
 */
export function faceFrameAt(settings: FaceSettings, sinceShownMs: number, elapsedMs: number, reducedMotion: boolean): DotFrame & { busy: boolean } {
  const bootInMs = n(settings, 'face.bootInMs');
  const brightness = bootLevel(sinceShownMs, bootInMs);
  let scan: DotFrame['scan'] = null;
  if (settings['face.bootScan'] && !reducedMotion) {
    const width = n(settings, 'face.scanWidth');
    const position = scanPosition(sinceShownMs - bootInMs, n(settings, 'face.scanDurationMs'), width);
    if (position !== null) scan = { position, width, strength: n(settings, 'face.scanStrength') };
  }
  const booting = sinceShownMs < bootInMs;
  return { timeMs: sinceShownMs, elapsedMs, brightness, scan, busy: booting || Boolean(scan) };
}

export function buildRigGeometry(settings: FaceSettings): RigGeometry {
  const rig = FACE_MANIFEST.rig;
  return {
    ...rig,
    pivotX: FACE_MANIFEST.landmarks.headPivot.x,
    pivotY: FACE_MANIFEST.landmarks.headPivot.y,
    lidSkin: n(settings, 'face.lidSkin'),
    lashBand: n(settings, 'face.lashBand'),
    mouthShade: n(settings, 'face.mouthInnerShade'),
    gazeShiftX: n(settings, 'face.gazeShiftX'),
    gazeShiftY: n(settings, 'face.gazeShiftY'),
    mouthDrop: n(settings, 'face.mouthDrop'),
    smileLift: n(settings, 'face.smileLift'),
    browLift: n(settings, 'face.browLift'),
  };
}

const SETTLE_TIMES = 4.7;

export function buildRigSettings(settings: FaceSettings): RigSettings {
  return {
    springSpeed: SETTLE_TIMES * MS_PER_SECOND / n(settings, 'face.stateBlendMs') * n(settings, 'face.springSpeed'),
    saccadeMinMs: n(settings, 'face.saccadeMinMs'),
    saccadeMaxMs: n(settings, 'face.saccadeMaxMs'),
    holdMinMs: n(settings, 'face.holdMinMs'),
    holdMaxMs: n(settings, 'face.holdMaxMs'),
    blinkMinMs: n(settings, 'face.blinkMinSeconds') * MS_PER_SECOND,
    blinkMaxMs: n(settings, 'face.blinkMaxSeconds') * MS_PER_SECOND,
    blinkCloseMs: n(settings, 'face.blinkCloseMs'),
    blinkHoldMs: n(settings, 'face.blinkHoldMs'),
    blinkOpenMs: n(settings, 'face.blinkOpenMs'),
    doubleBlinkPercent: n(settings, 'face.doubleBlinkPercent'),
    headSwayDegrees: n(settings, 'face.headSwayDegrees'),
    breathAmount: n(settings, 'face.breathAmount'),
    breathPeriodMs: n(settings, 'face.breathPeriodSeconds') * MS_PER_SECOND,
    needsYouTiltDegrees: n(settings, 'face.needsYouTiltDegrees'),
    listenLean: n(settings, 'face.listenLean'),
    happyHoldMs: n(settings, 'face.happyHoldSeconds') * MS_PER_SECOND,
    faceHeightPx: FACE_MANIFEST.crop.height,
  };
}

/** The repeating soft light sweep used while thinking. */
export function thinkingScan(settings: FaceSettings, sinceThinkingMs: number): DotFrame['scan'] {
  const period = n(settings, 'face.thinkingSweepSeconds') * MS_PER_SECOND;
  const width = n(settings, 'face.scanWidth');
  const position = scanPosition(sinceThinkingMs % period, n(settings, 'face.scanDurationMs'), width);
  return position === null ? null : { position, width, strength: n(settings, 'face.scanStrength') };
}