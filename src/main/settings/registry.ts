export type SettingScope = 'App' | 'Project' | 'Model' | 'Task';
export type SettingKind = 'toggle' | 'number' | 'choice' | 'text' | 'folder' | 'key';
export type SettingValue = boolean | number | string;

export interface SettingDefinition {
  id: string;
  feature: string;
  name: string;
  description: string;
  type: SettingKind;
  defaultValue: SettingValue;
  scope: SettingScope;
  level: 'Simple' | 'Advanced';
  min?: number;
  max?: number;
  step?: number;
  choices?: readonly string[];
  restartRequired: boolean;
}

const toggle = (
  id: string, feature: string, name: string, description: string,
  defaultValue: boolean, scope: SettingScope = 'App', level: 'Simple' | 'Advanced' = 'Simple',
): SettingDefinition => ({ id, feature, name, description, type: 'toggle', defaultValue, scope, level, restartRequired: false });

const numberSetting = (
  id: string, feature: string, name: string, description: string,
  defaultValue: number, min: number, max: number, scope: SettingScope = 'App', level: 'Simple' | 'Advanced' = 'Advanced', step = 1,
): SettingDefinition => ({ id, feature, name, description, type: 'number', defaultValue, min, max, step, scope, level, restartRequired: false });

const choice = (
  id: string, feature: string, name: string, description: string,
  defaultValue: string, choices: readonly string[], scope: SettingScope = 'App', level: 'Simple' | 'Advanced' = 'Simple',
): SettingDefinition => ({ id, feature, name, description, type: 'choice', defaultValue, choices, scope, level, restartRequired: false });

const text = (
  id: string, feature: string, name: string, description: string,
  defaultValue: string, scope: SettingScope = 'App', level: 'Simple' | 'Advanced' = 'Simple',
): SettingDefinition => ({ id, feature, name, description, type: 'text', defaultValue, scope, level, restartRequired: false });

const folder = (
  id: string, feature: string, name: string, description: string,
  defaultValue: string, scope: SettingScope = 'App', level: 'Simple' | 'Advanced' = 'Simple',
): SettingDefinition => ({ id, feature, name, description, type: 'folder', defaultValue, scope, level, restartRequired: false });

/** The single source of truth for user-changeable settings across every phase. */
export const SETTINGS_REGISTRY: readonly SettingDefinition[] = [
  // Agent and harness
  toggle('harness.loopBreaker.enabled', 'harness', 'Loop breaker', 'Gently nudge a model when it repeats itself.', true),
  numberSetting('harness.loopBreaker.nudgeAt', 'harness', 'Nudge after repeats', 'Choose how many repeats happen before a gentle nudge.', 3, 1, 20),
  numberSetting('harness.loopBreaker.similarity', 'harness', 'Repeat similarity', 'Set how closely two attempts must match to count as a repeat.', 90, 50, 100, 'App', 'Advanced'),
  text('harness.loopBreaker.message', 'harness', 'Nudge wording', 'Choose the short message shown when a model repeats itself.', 'You are repeating the same approach. Try a different one.', 'App', 'Advanced'),
  toggle('harness.stuckHelper.enabled', 'harness', 'Stuck helper', 'Let a stronger model help with one step when a smaller model gets stuck.', true),
  numberSetting('harness.stuckHelper.handoverAt', 'harness', 'Hand over after repeats', 'Choose how many repeated failures trigger help.', 4, 1, 20),
  toggle('harness.stuckHelper.failedChecks', 'harness', 'Help after failed checks', 'Allow help after repeated code checks fail.', true),
  numberSetting('harness.stuckHelper.failedChecksAt', 'harness', 'Failed checks before help', 'Choose how many failed checks trigger help.', 4, 1, 20),
  toggle('harness.stuckHelper.earlyExit', 'harness', 'Help after early exit', 'Allow help when a model stops before finishing its checklist.', true),
  numberSetting('harness.stuckHelper.earlyExitCount', 'harness', 'Early exits before help', 'Choose how many unfinished exits trigger help.', 2, 1, 10),
  text('harness.stuckHelper.model', 'harness', 'Helper model', 'Choose the stronger model that can fix one stuck step.', '', 'App', 'Simple'),
  numberSetting('harness.stuckHelper.maxPerTask', 'harness', 'Helps per task', 'Limit how many times a stronger model can help one task.', 5, 0, 50),
  numberSetting('harness.stuckHelper.maxPerDay', 'harness', 'Helps per day', 'Limit the total number of stronger-model helps in one day.', 10, 0, 100),
  toggle('harness.stuckHelper.freeModelsFirst', 'harness', 'Try free models first', 'Prefer a free helper model when one is available.', true),
  toggle('harness.stuckHelper.showNotice', 'harness', 'Show help notice', 'Show a quiet note when a stronger model helps.', true),
  toggle('harness.toolCallFixer.enabled', 'harness', 'Tool-call fixer', 'Repair common mistakes in model tool requests.', true),
  numberSetting('harness.toolCallFixer.attempts', 'harness', 'Repair attempts', 'Choose how many times a broken tool request may be repaired.', 2, 0, 10),
  toggle('harness.toolCallFixer.showNotice', 'harness', 'Show repair notices', 'Tell you when a tool request has been repaired.', false),
  toggle('harness.contextManager.enabled', 'harness', 'Context manager', 'Keep long conversations within a model’s memory limit.', true),
  numberSetting('harness.contextManager.compactAtPercent', 'harness', 'Compact at', 'Choose how full the model memory can get before it is shortened.', 75, 25, 95),
  numberSetting('harness.contextManager.recentTurns', 'harness', 'Recent turns to keep', 'Choose how many recent messages stay word for word.', 8, 1, 50),
  toggle('harness.instructionKeeper.enabled', 'harness', 'Instruction keeper', 'Remind a model of the goal and the current step.', true),
  numberSetting('harness.instructionKeeper.remindEveryTurns', 'harness', 'Reminder frequency', 'Choose how often the model sees a short reminder.', 4, 1, 30),
  toggle('harness.finishChecker.enabled', 'harness', 'Finish checker', 'Check the task list before accepting that work is finished.', true),
  choice('harness.finishChecker.strictness', 'harness', 'Finish check strictness', 'Choose how carefully completed work is checked.', 'normal', ['relaxed', 'normal', 'strict']),
  toggle('harness.thinkingBudget.enabled', 'harness', 'Thinking budget', 'Limit how long a model spends thinking on one step.', false),
  numberSetting('harness.thinkingBudget.maxLength', 'harness', 'Maximum thinking length', 'Set the maximum thinking budget for one step.', 2048, 128, 16384),
  toggle('harness.checkLoop.enabled', 'harness', 'Code check loop', 'Run checks after code changes and feed short errors back to the model.', true),
  choice('harness.checkLoop.commands', 'harness', 'Checks to run', 'Choose which project checks run after code changes.', 'format-lint-type-test-preview', ['format-lint', 'format-lint-type', 'format-lint-type-test-preview'], 'App', 'Advanced'),
  numberSetting('harness.checkLoop.maxAttempts', 'harness', 'Fix attempts', 'Choose how many times the model can try to fix a check failure.', 3, 0, 10),
  choice('models.defaultMode', 'models', 'Default model mode', 'Choose whether models use the helper harness or pass-through mode.', 'auto', ['auto', 'harness', 'pass-through']),
  toggle('models.rateLimitWait', 'models', 'Wait for free limits', 'Wait and retry when a provider temporarily limits requests.', true),
  numberSetting('models.memoryPackTokensSmall', 'models', 'Small-model memory size', 'Set the memory note size sent to smaller models.', 1500, 128, 12000),
  toggle('models.passThroughMemoryPack', 'models', 'Send memory to pass-through models', 'Include the short project memory note with pass-through requests.', true),
  // Memory
  toggle('memory.autoSave', 'memory', 'Save useful memories automatically', 'Save lasting preferences and project facts without being asked.', true),
  numberSetting('memory.judgeConfidence', 'memory', 'Automatic save confidence', 'Set how sure the memory checker must be before saving quietly.', 90, 50, 100),
  numberSetting('memory.contextPackTokens', 'memory', 'Memory note size', 'Set the maximum size of the shared memory note.', 1500, 128, 12000),
  folder('memory.vaultFolder', 'memory', 'Memory folder', 'Choose where the shared Obsidian notes live.', 'E:\\StudioVault'),
  choice('memory.backupTime', 'memory', 'Daily backup time', 'Choose when the memory folder is backed up.', '02:00', ['00:00', '02:00', '04:00', '06:00'], 'App', 'Advanced'),
  numberSetting('memory.backupKeep', 'memory', 'Backups to keep', 'Choose how many daily memory backups to keep.', 14, 1, 90),
  // Voice
  toggle('voice.wakeWord.enabled', 'voice', 'Wake word', 'Allow the character to listen for its chosen name.', false),
  numberSetting('voice.wakeWord.sensitivity', 'voice', 'Wake-word sensitivity', 'Adjust how easily the wake word is recognized.', 50, 1, 100),
  text('voice.characterName', 'voice', 'Character name', 'Choose the short name you will say to get the character’s attention.', 'CHARACTER_NAME'),
  text('voice.voiceId', 'voice', 'Voice', 'Choose the local voice used by the character.', 'default'),
  numberSetting('voice.speed', 'voice', 'Speaking speed', 'Adjust how quickly the character speaks.', 1, 0.5, 2, 'App', 'Simple', 0.1),
  text('voice.pushToTalkKey', 'voice', 'Push-to-talk key', 'Choose the key used to hold-to-talk.', 'RightAlt'),
  numberSetting('voice.listenTimeoutSeconds', 'voice', 'Listening timeout', 'Choose how long to wait before stopping an inactive listening session.', 12, 3, 60),
  choice('voice.speakingAmount', 'voice', 'How much the character speaks', 'Choose whether replies are spoken fully, briefly or not at all.', 'summaries', ['everything', 'summaries', 'silent'], 'App', 'Simple'),
  // Face and motion
  numberSetting('face.chatSize', 'face', 'Face size in chat', 'Set the character size while chatting.', 260, 120, 480, 'App', 'Simple'),
  numberSetting('face.workspaceSize', 'face', 'Face size beside code', 'Set the smaller character size beside the editor.', 80, 40, 180),
  // Rig: how the face moves (Phase 2 redo)
  numberSetting('face.stateBlendMs', 'face', 'Expression change time', 'Set how many milliseconds the face takes to move into a new expression.', 450, 150, 1200, 'App', 'Advanced', 25),
  numberSetting('face.springSpeed', 'face', 'Movement liveliness', 'Speed up or slow down all face movements. 1 is normal.', 1, 0.5, 2, 'App', 'Advanced', 0.1),
  numberSetting('face.saccadeMinMs', 'face', 'Quickest eye jump', 'Set the shortest time, in milliseconds, for the eyes to jump to a new spot.', 60, 30, 200, 'App', 'Advanced', 5),
  numberSetting('face.saccadeMaxMs', 'face', 'Slowest eye jump', 'Set the longest time, in milliseconds, for the eyes to jump to a new spot.', 100, 40, 300, 'App', 'Advanced', 5),
  numberSetting('face.holdMinMs', 'face', 'Shortest eye hold', 'Set the shortest time the eyes rest on one spot before moving.', 800, 200, 5000, 'App', 'Advanced', 50),
  numberSetting('face.holdMaxMs', 'face', 'Longest eye hold', 'Set the longest time the eyes rest on one spot before moving.', 3000, 500, 10000, 'App', 'Advanced', 50),
  numberSetting('face.blinkCloseMs', 'face', 'Blink closing time', 'Set how quickly the eyelids close in a blink.', 80, 30, 300, 'App', 'Advanced', 5),
  numberSetting('face.blinkHoldMs', 'face', 'Blink closed time', 'Set how long the eyes stay shut in a blink.', 40, 0, 300, 'App', 'Advanced', 5),
  numberSetting('face.blinkOpenMs', 'face', 'Blink opening time', 'Set how slowly the eyelids open after a blink.', 160, 50, 500, 'App', 'Advanced', 5),
  numberSetting('face.doubleBlinkPercent', 'face', 'Double blinks', 'Set how often, in percent, a blink is a quick double blink.', 15, 0, 60, 'App', 'Advanced'),
  numberSetting('face.headSwayDegrees', 'face', 'Head sway', 'Set how far, in degrees, the head gently sways at rest.', 0.3, 0, 2, 'App', 'Advanced', 0.1),
  numberSetting('face.breathAmount', 'face', 'Breathing amount', 'Set how much the face grows and lifts with each breath, as a share of its size.', 0.003, 0, 0.02, 'App', 'Advanced', 0.001),
  numberSetting('face.listenLean', 'face', 'Listening lean', 'Set how much the face leans in while listening, as a share of its size.', 0.02, 0, 0.06, 'App', 'Advanced', 0.005),
  numberSetting('face.happyHoldSeconds', 'face', 'Happy time', 'Set how many seconds the happy face stays after a task finishes. 0 keeps it.', 4, 0, 30, 'App', 'Advanced'),
  numberSetting('face.thinkingSweepSeconds', 'face', 'Thinking light sweep', 'Set how often, in seconds, a soft light sweep crosses the face while thinking.', 3, 1, 10, 'App', 'Advanced', 0.5),
  numberSetting('face.lidSkin', 'face', 'Eyelid size', 'Set how much skin above the eye moves down in a blink, compared with the eye height.', 1.3, 0.5, 3, 'App', 'Advanced', 0.1),
  numberSetting('face.lashBand', 'face', 'Eyelash line height', 'Set how tall the upper lash line is that slides down in a blink, compared with the eye height.', 0.9, 0.2, 2, 'App', 'Advanced', 0.05),
  numberSetting('face.mouthInnerShade', 'face', 'Open mouth darkness', 'Set how dark the inside of the mouth looks when it opens.', 0.85, 0, 1, 'App', 'Advanced', 0.05),
  numberSetting('face.gazeShiftX', 'face', 'Eye look distance sideways', 'Set how far the irises move left and right, as a share of the eye width.', 0.38, 0, 0.7, 'App', 'Advanced', 0.02),
  numberSetting('face.gazeShiftY', 'face', 'Eye look distance up and down', 'Set how far the irises move up and down, as a share of the eye height.', 0.3, 0, 0.7, 'App', 'Advanced', 0.02),
  numberSetting('face.mouthDrop', 'face', 'Mouth opening size', 'Set how far the mouth opens at full sound, compared with the lip height.', 1.1, 0.3, 2.5, 'App', 'Advanced', 0.05),
  numberSetting('face.smileLift', 'face', 'Smile size', 'Set how far the mouth corners lift in a smile.', 0.35, 0, 1, 'App', 'Advanced', 0.05),
  numberSetting('face.browLift', 'face', 'Eyebrow movement', 'Set how far the eyebrows move up and down.', 0.45, 0, 1.2, 'App', 'Advanced', 0.05),  // Dot engine (Phase 2 redo)
  folder('face.packFolder', 'face', 'Character picture folder', 'Choose the folder that holds the character pictures. Leave empty to use the built-in character.', ''),
  choice('face.fallbackRenderer', 'face', 'Face drawing method', 'Auto uses the graphics card and falls back to a simpler method if it fails.', 'Auto', ['Auto', 'WebGL', 'Canvas'], 'App', 'Advanced'),
  numberSetting('face.dotColumns', 'face', 'Dots across the face', 'Choose how many columns of dots make up the face. More dots show finer detail.', 96, 36, 160, 'App', 'Simple'),
  numberSetting('face.minDotColumns', 'face', 'Fewest dots across', 'When the face is shown small, never use fewer dot columns than this.', 40, 24, 96, 'App', 'Advanced'),
  numberSetting('face.dotPitchPx', 'face', 'Dot spacing', 'Set the distance from one dot to the next, in screen pixels at 100% display scale.', 3, 3, 12, 'App', 'Advanced'),
  numberSetting('face.minDotPitchPx', 'face', 'Smallest dot spacing', 'Never place dots closer than this many real screen pixels, so they stay crisp.', 3, 2, 8, 'App', 'Advanced'),
  numberSetting('face.dotFill', 'face', 'Dot size within its square', 'Set how much of its square each dot fills. Lower values leave a bigger gap between dots.', 0.78, 0.4, 1, 'App', 'Advanced', 0.02),
  numberSetting('face.dotRoundness', 'face', 'Dot roundness', 'Set how rounded the dot corners are. 0 is square, 1 is round.', 0.35, 0, 1, 'App', 'Advanced', 0.05),
  numberSetting('face.toneLevels', 'face', 'Dot brightness levels', 'Choose how many brightness levels a dot can have, including off.', 2, 2, 4, 'App', 'Advanced'),
  numberSetting('face.midDotCurve', 'face', 'Dim dot brightness', 'Set how bright the in-between dots are. Lower values make them brighter.', 0.45, 0.3, 1, 'App', 'Advanced', 0.05),
  numberSetting('face.ditherSize', 'face', 'Dot pattern size', 'Choose the size of the repeating dot pattern (4 or 8).', 4, 4, 8, 'App', 'Advanced', 4),
  numberSetting('face.sampleTaps', 'face', 'Picture samples per dot', 'Choose how many picture samples are averaged for each dot, along each side.', 4, 2, 8, 'App', 'Advanced'),
  numberSetting('face.blackPoint', 'face', 'Black point', 'Picture parts darker than this become empty.', 0.16, 0, 0.5, 'App', 'Advanced', 0.01),
  numberSetting('face.whitePoint', 'face', 'White point', 'Picture parts brighter than this become fully lit dots.', 0.62, 0.5, 1, 'App', 'Advanced', 0.01),
  numberSetting('face.gamma', 'face', 'Midtone brightness', 'Lower values brighten the middle tones; higher values darken them.', 0.8, 0.4, 2, 'App', 'Advanced', 0.05),
  numberSetting('face.contrast', 'face', 'Face contrast', 'Increase the difference between light and dark parts of the face.', 1.35, 0.5, 2.5, 'App', 'Advanced', 0.05),
  numberSetting('face.localSharpen', 'face', 'Detail sharpening', 'Sharpen small details such as eyes and lips at the dot scale.', 0.35, 0, 2, 'App', 'Advanced', 0.05),
  numberSetting('face.eyeDetailBoost', 'face', 'Extra eye and lip detail', 'Add extra sharpening inside the eye and mouth areas.', 1.6, 0, 2, 'App', 'Advanced', 0.05),
  numberSetting('face.detailRegionSoftness', 'face', 'Detail area edge softness', 'Set how softly the extra eye and lip detail fades out at its edges.', 0.35, 0, 1, 'App', 'Advanced', 0.05),
  numberSetting('face.dotSmoothing', 'face', 'Dot change smoothing', 'Set how many milliseconds a dot takes to follow a change, so changes ripple instead of popping.', 120, 0, 400, 'App', 'Advanced', 10),
  numberSetting('face.shimmerAmount', 'face', 'Dot shimmer', 'Set how much the dots gently shimmer. 0 turns shimmer off.', 0.03, 0, 0.05, 'App', 'Advanced', 0.005),
  numberSetting('face.shimmerSpeed', 'face', 'Dot shimmer speed', 'Set how fast the shimmer drifts, in waves per second.', 0.15, 0, 0.15, 'App', 'Advanced', 0.01),
  numberSetting('face.shimmerScale', 'face', 'Dot shimmer size', 'Set how many dots wide each soft shimmer patch is.', 6, 2, 24, 'App', 'Advanced'),
  numberSetting('face.idleFps', 'face', 'Resting frame rate', 'Frames per second used when nothing big is moving. The face never fully stops.', 30, 10, 60, 'App', 'Advanced'),
  numberSetting('face.bootInMs', 'face', 'Fade-in time', 'Set how long the face takes to fade in from black when it first appears. 0 turns this off.', 1000, 0, 4000, 'App', 'Advanced', 50),
  toggle('face.bootScan', 'face', 'Light sweep on start', 'Let one soft band of light cross the face after it fades in.', true, 'App', 'Advanced'),
  numberSetting('face.scanDurationMs', 'face', 'Light sweep time', 'Set how long one soft light sweep takes to cross the face.', 1400, 300, 5000, 'App', 'Advanced', 50),
  numberSetting('face.scanWidth', 'face', 'Light sweep width', 'Set how wide the soft light band is, as a share of the face.', 0.12, 0.03, 0.4, 'App', 'Advanced', 0.01),
  numberSetting('face.scanStrength', 'face', 'Light sweep brightness', 'Set how much the soft light band brightens the face.', 0.35, 0, 1, 'App', 'Advanced', 0.05),
  toggle('face.moodChanges', 'face', 'Character expressions', 'Allow the character to change expression with its state.', true),
  toggle('face.mouthSync', 'face', 'Mouth follows speech', 'Move the character’s mouth in time with its voice.', true),
  numberSetting('face.mouthNoiseFloor', 'face', 'Mouth audio sensitivity', 'Ignore quiet background sound below this level.', 0.02, 0, 0.1, 'App', 'Advanced', 0.005),
  numberSetting('face.mouthAudioGain', 'face', 'Mouth movement strength', 'Choose how strongly loud sound opens the mouth.', 12, 1, 24),
  numberSetting('face.mouthAttackMs', 'face', 'Mouth opening time', 'Set how quickly the mouth opens when sound begins.', 45, 15, 300, 'App', 'Advanced', 5),
  numberSetting('face.mouthReleaseMs', 'face', 'Mouth closing time', 'Set how quickly the mouth closes after sound stops.', 80, 20, 100, 'App', 'Advanced', 5),
  numberSetting('face.mouthSmallLevel', 'face', 'Small mouth shape level', 'Choose the sound level that blends into the small mouth shape.', 0.25, 0.1, 0.45, 'App', 'Advanced', 0.05),
  numberSetting('face.mouthMediumLevel', 'face', 'Medium mouth shape level', 'Choose the sound level that blends into the medium mouth shape.', 0.5, 0.35, 0.7, 'App', 'Advanced', 0.05),
  numberSetting('face.mouthWideLevel', 'face', 'Wide mouth shape level', 'Choose the sound level that blends into the wide mouth shape.', 0.75, 0.6, 0.95, 'App', 'Advanced', 0.05),
  numberSetting('face.breathPeriodSeconds', 'face', 'Breathing speed', 'Set how long one gentle breathing cycle takes.', 7, 3, 14, 'App', 'Advanced'),
  numberSetting('face.needsYouTiltDegrees', 'face', 'Needs-you head tilt', 'Set the head tilt, in degrees, used when the character needs you.', 3.5, 0, 6, 'App', 'Advanced', 0.5),
  numberSetting('face.listeningPulseSeconds', 'face', 'Listening pulse speed', 'Set how quickly the soft listening glow rises and fades.', 4, 2, 10, 'App', 'Advanced'),
  numberSetting('face.needsYouPulseSeconds', 'face', 'Needs-you pulse speed', 'Set how quickly the gentle amber glow rises and fades.', 5, 2, 12, 'App', 'Advanced'),
  numberSetting('face.animationFps', 'face', 'Face animation speed', 'Choose how smoothly the face animates.', 60, 24, 60, 'App', 'Advanced'),
  numberSetting('face.blinkMinSeconds', 'face', 'Shortest blink interval', 'Set the shortest time between automatic blinks.', 3, 2, 10, 'App', 'Advanced'),
  numberSetting('face.blinkMaxSeconds', 'face', 'Longest blink interval', 'Set the longest time between automatic blinks.', 6, 3, 15, 'App', 'Advanced'),
  numberSetting('face.mouthOpenThreshold', 'face', 'Mouth opening threshold', 'Set how much sound is needed before the mouth opens.', 0.08, 0.01, 0.3, 'App', 'Advanced', 0.01),
  numberSetting('face.testToneFrequency', 'face', 'Mouth test tone', 'Set the pitch used to test mouth movement.', 220, 80, 600, 'App', 'Advanced'),
  numberSetting('face.testToneVolume', 'face', 'Mouth test volume', 'Set the volume used to test mouth movement.', 0.08, 0.01, 0.2, 'App', 'Advanced', 0.01),
  numberSetting('face.transitionMs', 'face', 'Face movement time', 'Set how long the character takes to move between layouts.', 550, 100, 1200, 'App', 'Advanced', 25),
  // Calm and focus
  toggle('calm.oneThingAtATime', 'calm', 'One thing at a time', 'Show only the panel needed for the current task.', true),
  numberSetting('calm.autoTuckAwaySeconds', 'calm', 'Panel tuck-away delay', 'Choose how long to wait before hiding an unused panel.', 60, 0, 600),
  choice('calm.motionLevel', 'calm', 'Motion level', 'Choose how gentle the app animations should be.', 'calm', ['calm', 'reduced', 'off']),
  choice('calm.textSize', 'calm', 'Text size', 'Choose the size of the app text.', 'normal', ['normal', 'large', 'extra-large']),
  choice('calm.contrast', 'calm', 'Contrast', 'Choose the contrast level used throughout the app.', 'normal', ['normal', 'high']),
  toggle('calm.walkthrough.enabled', 'calm', 'First-run walkthrough', 'Guide a new user through the first setup steps.', true),
  toggle('calm.welcomeBack.enabled', 'calm', 'Welcome-back recap', 'Summarize where you left off after a longer break.', true),
  toggle('calm.brainDump.enabled', 'calm', 'Quick brain-dump', 'Save quick ideas to the memory Inbox without interrupting work.', true),
  toggle('calm.showDetailsByDefault', 'calm', 'Show long-answer details', 'Expand the full answer automatically instead of showing a short summary.', false, 'App', 'Advanced'),
  // Safety and permissions
  choice('safety.permissionLevel', 'safety', 'Permission level', 'Choose how much freedom the agent has to change project files.', 'risky-only', ['ask-everything', 'risky-only', 'full-auto-project']),
  text('safety.allowedCommands', 'safety', 'Allowed commands', 'List extra commands that may run without asking.', '', 'App', 'Advanced'),
  text('safety.blockedCommands', 'safety', 'Blocked commands', 'List commands that must never run.', 'format;diskpart;regedit', 'App', 'Advanced'),
  toggle('safety.terminalAskFirst', 'safety', 'Ask before terminal commands', 'Ask before running terminal commands, even if they are usually safe.', false, 'App', 'Advanced'),
  toggle('safety.offlineOnly', 'safety', 'Offline only', 'Prevent all hosted model requests and use local models only.', false),
  // Tasks and projects
  numberSetting('tasks.maxBackgroundTasks', 'tasks', 'Background tasks', 'Choose how many background tasks may run at once.', 2, 1, 8),
  toggle('tasks.useWorktrees', 'tasks', 'Separate task workspaces', 'Give each background task its own safe Git workspace.', true),
  // Accounts
  toggle('accounts.google.enabled', 'accounts', 'Google account', 'Allow models connected through Google AI Studio.', true),
  toggle('accounts.groq.enabled', 'accounts', 'Groq account', 'Allow models connected through Groq.', true),
  toggle('accounts.openRouter.enabled', 'accounts', 'OpenRouter account', 'Allow models connected through OpenRouter.', true),
  toggle('accounts.zai.enabled', 'accounts', 'Z.AI account', 'Allow models connected through Z.AI.', true),
  toggle('accounts.nvidia.enabled', 'accounts', 'NVIDIA account', 'Allow models connected through NVIDIA NIM.', true),
  toggle('accounts.dahl.enabled', 'accounts', 'Dahl account', 'Allow models connected through Dahl.', true),
  numberSetting('accounts.dailyRequestCap', 'accounts', 'Daily request limit', 'Set a daily request limit for an account.', 100, 0, 10000, 'Model', 'Advanced'),
  choice('accounts.limitBehavior', 'accounts', 'When a free limit is reached', 'Choose whether to wait or switch to another available model.', 'wait', ['wait', 'switch-model'], 'Model', 'Simple'),
  choice('accounts.allowedRole', 'accounts', 'Account use', 'Choose whether this account can be the main model, helper model or both.', 'both', ['main', 'helper', 'both'], 'Model', 'Advanced'),
  toggle('accounts.showCostEstimates', 'accounts', 'Show cost estimates', 'Show estimated usage costs when a provider reports enough information.', false, 'App', 'Advanced'),
];

export const SETTINGS_BY_ID = new Map(SETTINGS_REGISTRY.map((setting) => [setting.id, setting]));

export function getDefaultSettings(): Record<string, SettingValue> {
  return Object.fromEntries(SETTINGS_REGISTRY.map((setting) => [setting.id, setting.defaultValue]));
}

export function validateSettingValue(definition: SettingDefinition, value: unknown): value is SettingValue {
  if (definition.type === 'toggle') return typeof value === 'boolean';
  if (definition.type === 'number') {
    return typeof value === 'number'
      && Number.isFinite(value)
      && value >= (definition.min ?? Number.NEGATIVE_INFINITY)
      && value <= (definition.max ?? Number.POSITIVE_INFINITY);
  }
  if (typeof value !== 'string') return false;
  if (definition.type === 'choice') return Boolean(definition.choices?.includes(value));
  return true;
}
