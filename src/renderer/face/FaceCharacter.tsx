import { useEffect, useRef, useState } from 'react';
import { getDefaultSettings } from '../../main/settings/registry';
import { createDotRenderer, type DotRenderer } from './dot-engine';
import { buildEngineConfig, buildRigSettings, faceFrameAt, thinkingScan, FACE_PICTURE_URL } from './face-config';
import { approachMouthLevel, FACE_LABELS, FACE_STATES, mapRmsToMouthLevel, type FaceState } from './face-rendering';
import { FaceRig } from '../../shared/face-rig';
import './face.css';

const FACE_SETTINGS = getDefaultSettings();
const MS_PER_SECOND = 1000;
/** Allow a frame a little early so the loop does not skip a beat on a 60 Hz screen. */
const FRAME_SLACK = 0.9;
/** The test sound pulses like speech: syllables per second and pause rhythm. */
const SYLLABLE_HZ = 4.2;
const PHRASE_HZ = 0.45;

type TestAudio = { context: AudioContext; oscillator: OscillatorNode; envelope: OscillatorNode; phrase: OscillatorNode; analyser: AnalyserNode };

export function FaceCharacter() {
  const holderRef = useRef<HTMLDivElement>(null);
  const [faceState, setFaceState] = useState<FaceState>('idle');
  const [debugOpen, setDebugOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [stateSince, setStateSince] = useState(() => performance.now());
  const [now, setNow] = useState(() => performance.now());
  const [testPlaying, setTestPlaying] = useState(false);
  const reducedRef = useRef(false);
  const stateRef = useRef<FaceState>('idle');
  const stateStartRef = useRef(performance.now());
  const audioRef = useRef<TestAudio | null>(null);
  stateRef.current = faceState;

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.altKey && event.shiftKey && event.code === 'KeyD') {
        event.preventDefault();
        setDebugOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      const setting = FACE_SETTINGS['calm.motionLevel'];
      reducedRef.current = mediaQuery.matches || setting === 'reduced' || setting === 'off';
    };
    update();
    mediaQuery.addEventListener('change', update);
    return () => mediaQuery.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'face-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Dot portrait character');
    holder.appendChild(canvas);

    const created = createDotRenderer(canvas, String(FACE_SETTINGS['face.fallbackRenderer']));
    const renderer: DotRenderer = created.renderer;
    if (created.problem) {
      setProblem('The face is using a simpler drawing method on this computer.');
      console.warn(created.problem);
    }

    const rig = new FaceRig(buildRigSettings(FACE_SETTINGS));
    let disposed = false;
    let raf = 0;
    let shownAt = 0;
    let lastRender = 0;
    let lastRig = 0;
    let ready = false;
    let ratio = window.devicePixelRatio;
    let mouthLevel = 0;
    let audioData = new Uint8Array(0);

    // Keep dots crisp: pick as many whole-pixel dot columns as fit the face's
    // real on-screen width, up to the dot-count setting.
    let columnsShown = 0;
    const applySize = () => {
      ratio = window.devicePixelRatio;
      const base = buildEngineConfig(FACE_SETTINGS, ratio);
      const shownWidth = holder.clientWidth * ratio;
      const fit = shownWidth ? Math.floor(shownWidth / base.pitch) : base.columns;
      const columns = Math.max(Number(FACE_SETTINGS['face.minDotColumns']), Math.min(base.columns, fit));
      if (columns === columnsShown) return;
      columnsShown = columns;
      const config = buildEngineConfig(FACE_SETTINGS, ratio, columns);
      renderer.configure(config);
      renderer.canvas.style.aspectRatio = `${config.columns} / ${config.rows}`;
      lastRender = 0;
    };
    applySize();
    const sizeWatcher = new ResizeObserver(() => applySize());
    sizeWatcher.observe(holder);

    const readMouth = (elapsed: number) => {
      let target = 0;
      const audio = audioRef.current;
      if (audio && FACE_SETTINGS['face.mouthSync']) {
        if (audioData.length !== audio.analyser.fftSize) audioData = new Uint8Array(audio.analyser.fftSize);
        audio.analyser.getByteTimeDomainData(audioData);
        let total = 0;
        for (const sample of audioData) { const c = (sample - 128) / 128; total += c * c; }
        target = mapRmsToMouthLevel(Math.sqrt(total / Math.max(1, audioData.length)),
          Number(FACE_SETTINGS['face.mouthNoiseFloor']), Number(FACE_SETTINGS['face.mouthAudioGain']), Number(FACE_SETTINGS['face.mouthOpenThreshold']));
      }
      mouthLevel = approachMouthLevel(mouthLevel, target, elapsed, Number(FACE_SETTINGS['face.mouthAttackMs']), Number(FACE_SETTINGS['face.mouthReleaseMs']));
      return mouthLevel;
    };

    const tick = (time: number) => {
      raf = requestAnimationFrame(tick);
      if (!ready || disposed) return;
      if (!shownAt) { shownAt = time; lastRig = time; }
      const since = time - shownAt;
      const reduced = reducedRef.current;

      // The rig and the mouth run every animation frame so timing stays exact.
      const rigDt = time - lastRig;
      lastRig = time;
      rig.setState(FACE_SETTINGS['face.moodChanges'] ? stateRef.current : 'idle');
      rig.setMouth(readMouth(rigDt));
      const out = rig.step(rigDt);

      const preview = faceFrameAt(FACE_SETTINGS, since, 0, reduced);
      const thinking = stateRef.current === 'thinking' && !reduced;
      const busy = preview.busy || out.moving || thinking || Boolean(audioRef.current);
      const fps = Number(busy ? FACE_SETTINGS['face.animationFps'] : FACE_SETTINGS['face.idleFps']);
      if (lastRender && time - lastRender < MS_PER_SECOND / fps * FRAME_SLACK) return;

      const frame = faceFrameAt(FACE_SETTINGS, since, lastRender ? time - lastRender : 0, reduced);
      const scan = frame.scan ?? (thinking ? thinkingScan(FACE_SETTINGS, time - stateStartRef.current) : null);
      // Reduced motion keeps blinks, gaze and mouth but drops head movement.
      const pose = reduced ? { ...out.pose, headRoll: 0, headScale: 1, headDx: 0, headDy: 0 } : out.pose;
      renderer.render({ ...frame, scan, pose, snap: !lastRender });
      lastRender = time;
    };

    const picture = new Image();
    picture.onload = () => {
      if (disposed) return;
      renderer.setPicture(picture);
      ready = true;
    };
    picture.onerror = () => setProblem('The face picture could not be loaded.');
    picture.src = FACE_PICTURE_URL;

    const onResize = () => { if (window.devicePixelRatio !== ratio) { columnsShown = 0; applySize(); } };
    window.addEventListener('resize', onResize);
    raf = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      sizeWatcher.disconnect();
      renderer.dispose();
      renderer.canvas.remove();
    };
  }, []);

  useEffect(() => {
    if (faceState !== 'working') return;
    const timer = window.setInterval(() => setNow(performance.now()), MS_PER_SECOND);
    return () => window.clearInterval(timer);
  }, [faceState]);

  const chooseState = (state: FaceState) => {
    const time = performance.now();
    setFaceState(state);
    setStateSince(time);
    stateStartRef.current = time;
    setNow(time);
  };

  function stopTestTone() {
    const audio = audioRef.current;
    if (!audio) return;
    for (const node of [audio.oscillator, audio.envelope, audio.phrase]) node.stop();
    void audio.context.close();
    audioRef.current = null;
    setTestPlaying(false);
    chooseState('idle');
  }

  function startTestTone() {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    oscillator.type = 'sawtooth';
    oscillator.frequency.value = Number(FACE_SETTINGS['face.testToneFrequency']);
    const volume = Number(FACE_SETTINGS['face.testToneVolume']);
    // Gain is pulsed by a syllable wave and a slower phrase wave, like speech with pauses.
    const gain = context.createGain();
    gain.gain.value = volume / 2;
    const envelope = context.createOscillator();
    envelope.frequency.value = SYLLABLE_HZ;
    const envelopeDepth = context.createGain();
    envelopeDepth.gain.value = volume / 2;
    envelope.connect(envelopeDepth).connect(gain.gain);
    const phrase = context.createOscillator();
    phrase.type = 'square';
    phrase.frequency.value = PHRASE_HZ;
    const phraseGate = context.createGain();
    phraseGate.gain.value = 0.5;
    const phraseDepth = context.createGain();
    phraseDepth.gain.value = 0.5;
    phrase.connect(phraseDepth).connect(phraseGate.gain);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    oscillator.connect(gain).connect(phraseGate).connect(analyser).connect(context.destination);
    for (const node of [oscillator, envelope, phrase]) node.start();
    audioRef.current = { context, oscillator, envelope, phrase, analyser };
    setTestPlaying(true);
    chooseState('talking');
  }

  useEffect(() => () => {
    const audio = audioRef.current;
    if (audio) { for (const node of [audio.oscillator, audio.envelope, audio.phrase]) node.stop(); void audio.context.close(); }
  }, []);

  const seconds = Math.max(0, Math.floor((now - stateSince) / MS_PER_SECOND));
  const label = faceState === 'working' ? `${FACE_LABELS.working} · ${seconds}s` : FACE_LABELS[faceState];

  return (
    <div className={`face-stage state-${faceState}`} aria-label="Animated dot character">
      <div className="face-portrait" ref={holderRef} />
      <div className="face-caption" aria-live="polite"><span className="face-caption-dot" />{label}</div>
      {problem && <div className="face-problem">{problem}</div>}
      {debugOpen && (
        <div className="face-debug" role="group" aria-label="Face state controls">
          <div className="face-debug-title">Face preview</div>
          <div className="face-debug-states">
            {FACE_STATES.map((state) => (
              <button key={state} className={faceState === state ? 'active' : ''} onClick={() => chooseState(state)}>{FACE_LABELS[state]}</button>
            ))}
          </div>
          <button className="face-tone-button" onClick={() => (testPlaying ? stopTestTone() : startTestTone())}>
            {testPlaying ? 'Stop test sound' : 'Play mouth-sync test'}
          </button>
        </div>
      )}
    </div>
  );
}
