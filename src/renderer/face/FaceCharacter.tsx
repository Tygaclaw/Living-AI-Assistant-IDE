import { useEffect, useRef, useState } from 'react';
import { getDefaultSettings } from '../../../main/settings/registry';
import './face.css';

type FaceState = 'idle' | 'listening' | 'thinking' | 'working' | 'talking' | 'needs-you' | 'happy' | 'confused';
const FACE_SETTINGS = getDefaultSettings();
const SIZE = 256;
const MATRIX = [
  [0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5],
];
const STATES: FaceState[] = ['idle', 'listening', 'thinking', 'working', 'talking', 'needs-you', 'happy', 'confused'];
const LABELS: Record<FaceState, string> = {
  idle: 'Ready', listening: 'Listening', thinking: 'Thinking', working: 'Working',
  talking: 'Speaking', 'needs-you': 'Needs you', happy: 'Done', confused: 'Hit a problem',
};

function clamp(value: number, min: number, max: number) { return Math.max(min, Math.min(max, value)); }

function drawFaceSource(context: CanvasRenderingContext2D, state: FaceState, time: number, mouth: number, blink: number, glanceX: number, glanceY: number) {
  const center = SIZE / 2;
  const breath = Math.sin(time * 0.0012) * 1.2;
  const lean = state === 'listening' ? 2.5 : state === 'needs-you' ? 1.8 : 0;
  const glow = state === 'listening' ? 0.18 : state === 'thinking' ? 0.08 : 0;
  const head = context.createRadialGradient(center - 28, center - 54, 8, center, center, 126);
  head.addColorStop(0, `rgb(${Math.round(218 + glow * 80)},${Math.round(222 + glow * 70)},${Math.round(216 + glow * 70)})`);
  head.addColorStop(0.42, 'rgb(145,157,151)');
  head.addColorStop(0.78, 'rgb(76,91,91)');
  head.addColorStop(1, 'rgb(24,37,44)');
  context.clearRect(0, 0, SIZE, SIZE);
  context.save();
  context.translate(center, center + breath + lean);
  context.rotate(state === 'needs-you' ? -0.025 : state === 'confused' ? 0.012 : 0);
  context.translate(-center, -center);
  context.beginPath();
  context.arc(center, center, 121, 0, Math.PI * 2);
  context.fillStyle = head;
  context.fill();
  context.strokeStyle = 'rgba(190,218,211,.55)';
  context.lineWidth = 1.5;
  context.stroke();
  context.save();
  context.beginPath();
  context.arc(center, center, 118, 0, Math.PI * 2);
  context.clip();
  context.fillStyle = 'rgba(231,239,230,.07)';
  context.fillRect(0, 0, SIZE, SIZE);

  const eyeY = 121;
  const eyeOffset = state === 'thinking' ? -3 : 0;
  const eyeOpen = 1 - blink;
  for (const eyeX of [87, 169]) {
    context.save();
    context.translate(eyeX + glanceX * 3, eyeY + eyeOffset + glanceY * 2);
    context.scale(1, Math.max(0.08, eyeOpen));
    context.beginPath();
    context.ellipse(0, 0, 11, state === 'listening' ? 5.5 : 4.2, 0, 0, Math.PI * 2);
    context.fillStyle = state === 'listening' ? '#172a2d' : '#1c2b30';
    context.fill();
    context.beginPath();
    context.ellipse(0, -8, 14, state === 'confused' ? 2 : 3.2, state === 'confused' ? 0.16 : 0, Math.PI, Math.PI * 2);
    context.strokeStyle = '#34494a';
    context.lineWidth = 2.4;
    context.stroke();
    context.restore();
  }
  context.beginPath();
  context.moveTo(128, 128);
  context.quadraticCurveTo(124, 139, 130, 140);
  context.strokeStyle = '#596b66';
  context.lineWidth = 2;
  context.stroke();

  const mouthPose = Math.round(mouth * 3) / 3;
  const mouthWidth = 11 + mouthPose * 8;
  const mouthHeight = mouthPose * 14;
  context.beginPath();
  if (mouth > Number(FACE_SETTINGS['face.mouthOpenThreshold'])) {
    context.ellipse(center, 166, mouthWidth, Math.max(2, mouthHeight), 0, 0, Math.PI * 2);
    context.fillStyle = '#182629';
    context.fill();
  } else {
    const smile = state === 'happy' ? 9 : state === 'confused' ? -2 : 4;
    context.moveTo(center - 17, 165);
    context.quadraticCurveTo(center, 165 + smile, center + 17, 165);
    context.strokeStyle = '#263b3b';
    context.lineWidth = 2.2;
    context.lineCap = 'round';
    context.stroke();
  }
  context.restore();
  if (state === 'thinking') {
    context.fillStyle = 'rgba(220,238,226,.10)';
    context.fillRect(0, (time * 0.025) % SIZE, SIZE, 3);
  }
  context.restore();
}

function renderDither(target: CanvasRenderingContext2D, source: CanvasRenderingContext2D, dotSize: number, shimmer: number) {
  const pixels = source.getImageData(0, 0, SIZE, SIZE).data;
  target.clearRect(0, 0, SIZE, SIZE);
  target.fillStyle = '#dfe8df';
  const step = Math.max(1, Math.round(dotSize));
  for (let y = 0; y < SIZE; y += step) {
    for (let x = 0; x < SIZE; x += step) {
      const index = (y * SIZE + x) * 4;
      const brightness = (pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114) / 255;
      const threshold = (MATRIX[Math.floor(y / step) % MATRIX.length][Math.floor(x / step) % MATRIX.length] + 0.5) / 16;
      if (brightness > threshold + shimmer) {
        const radius = Math.max(0.45, step * 0.36);
        target.beginPath();
        target.arc(x + step / 2, y + step / 2, radius, 0, Math.PI * 2);
        target.fill();
      }
    }
  }
}

export function FaceCharacter() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [faceState, setFaceState] = useState<FaceState>('idle');
  const [debugOpen, setDebugOpen] = useState(false);
  const [testPlaying, setTestPlaying] = useState(false);
  const audioRef = useRef<{ context: AudioContext; oscillator: OscillatorNode; gain: GainNode; analyser: AnalyserNode } | null>(null);
  const stateRef = useRef<FaceState>('idle');
  const testRef = useRef(false);
  stateRef.current = faceState;
  testRef.current = testPlaying;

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
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d', { alpha: true });
    if (!canvas || !context) return;
    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = SIZE;
    sourceCanvas.height = SIZE;
    const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
    if (!sourceContext) return;
    let lastFrame = 0;
    let blinkStart = 0;
    let nextBlink = performance.now() + Number(FACE_SETTINGS['face.blinkMinSeconds']) * 1000;
    let mouthLevel = 0;
    let glanceX = 0;
    let glanceY = 0;
    let raf = 0;
    let audioData = new Uint8Array(0);
    const fps = Number(FACE_SETTINGS['face.animationFps']);
    const frameGap = 1000 / fps;

    const draw = (time: number) => {
      if (time - lastFrame >= frameGap) {
        lastFrame = time;
        const state = stateRef.current;
        const blinkDuration = Number(FACE_SETTINGS['face.blinkDurationMs']);
        if (time >= nextBlink && !blinkStart) blinkStart = time;
        let blink = 0;
        if (blinkStart) {
          const progress = (time - blinkStart) / blinkDuration;
          blink = progress < Number(FACE_SETTINGS['face.blinkCloseFraction']) ? progress / Number(FACE_SETTINGS['face.blinkCloseFraction']) : (Number(FACE_SETTINGS['face.blinkCompleteFraction']) - progress) / (Number(FACE_SETTINGS['face.blinkCompleteFraction']) - Number(FACE_SETTINGS['face.blinkCloseFraction']));
          if (progress >= Number(FACE_SETTINGS['face.blinkCompleteFraction'])) {
            blinkStart = 0;
            nextBlink = time + (Number(FACE_SETTINGS['face.blinkMinSeconds']) + Math.random() * (Number(FACE_SETTINGS['face.blinkMaxSeconds']) - Number(FACE_SETTINGS['face.blinkMinSeconds']))) * 1000;
          }
        }
        if (audioRef.current && testRef.current) {
          const analyser = audioRef.current.analyser;
          if (audioData.length !== analyser.frequencyBinCount) audioData = new Uint8Array(analyser.frequencyBinCount);
          analyser.getByteTimeDomainData(audioData);
          let total = 0;
          for (const sample of audioData) { const centered = (sample - 128) / 128; total += centered * centered; }
          const rms = Math.sqrt(total / Math.max(1, audioData.length));
          mouthLevel += (clamp((rms - 0.025) * 9, 0, 1) - mouthLevel) * 0.28;
        } else {
          mouthLevel += (0 - mouthLevel) * 0.35;
        }
        const glanceAmount = Number(FACE_SETTINGS['face.glanceAmount']);
        glanceX += ((state === 'working' ? glanceAmount : state === 'listening' ? -glanceAmount * 0.35 : 0) - glanceX) * 0.025;
        glanceY += ((state === 'thinking' ? -glanceAmount * 0.35 : 0) - glanceY) * 0.025;
        const shimmer = state === 'thinking' ? Math.sin(time * 0.0012) * Number(FACE_SETTINGS['face.shimmerAmount']) : Math.sin(time * 0.0005) * Number(FACE_SETTINGS['face.shimmerAmount']) * 0.15;
        drawFaceSource(sourceContext, state, time, mouthLevel, blink, glanceX, glanceY);
        renderDither(context, sourceContext, Number(FACE_SETTINGS['face.dotSize']), shimmer);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  async function toggleTestTone() {
    if (testPlaying) {
      audioRef.current?.oscillator.stop();
      audioRef.current?.context.close();
      audioRef.current = null;
      setTestPlaying(false);
      setFaceState('idle');
      return;
    }
    const audioContext = new AudioContext();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    oscillator.type = 'sine';
    oscillator.frequency.value = Number(FACE_SETTINGS['face.testToneFrequency']);
    gain.gain.value = Number(FACE_SETTINGS['face.testToneVolume']);
    oscillator.connect(gain);
    gain.connect(analyser);
    analyser.connect(audioContext.destination);
    oscillator.start();
    audioRef.current = { context: audioContext, oscillator, gain, analyser };
    setTestPlaying(true);
    setFaceState('talking');
  }

  useEffect(() => () => {
    if (audioRef.current) {
      audioRef.current.oscillator.stop();
      void audioRef.current.context.close();
    }
  }, []);

  return (
    <div className="face-stage" aria-label="Animated dot character">
      <div className={`face-halo state-${faceState}`} />
      <div className={`face-orb face-orb-live state-${faceState}`}>
        <canvas ref={canvasRef} width={SIZE} height={SIZE} className="face-canvas" role="img" aria-label="Original animated grayscale dot face" />
      </div>
      <div className="face-caption" aria-live="polite">{LABELS[faceState]}</div>
      {debugOpen && (
        <div className="face-debug" role="group" aria-label="Face state controls">
          <div className="face-debug-title">Face preview</div>
          <div className="face-debug-states">
            {STATES.map((state) => <button key={state} className={faceState === state ? 'active' : ''} onClick={() => setFaceState(state)}>{LABELS[state]}</button>)}
          </div>
          <button className="face-tone-button" onClick={() => void toggleTestTone()}>{testPlaying ? 'Stop test sound' : 'Play mouth-sync test'}</button>
        </div>
      )}
      <span className="face-debug-hint" aria-hidden="true">{debugOpen ? 'Alt + Shift + D to hide controls' : ''}</span>
    </div>
  );
}
