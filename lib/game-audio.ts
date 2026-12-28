export type GameSoundEffect =
  | "loot"
  | "build"
  | "message"
  | "travel"
  | "safe-escape"
  | "costly-escape"
  | "failed-escape";

interface AmbientScene {
  rootMidi: number;
  chords: readonly (readonly number[])[];
  scale: readonly number[];
}

interface AudioEngine {
  context: AudioContext;
  masterGain: GainNode;
  musicGain: GainNode;
  effectsGain: GainNode;
  reverb: ConvolverNode;
  musicEnabled: boolean;
  musicVolume: number;
  effectsVolume: number;
  sceneIndex: number;
  chordIndex: number;
  musicInterval: number | null;
  musicVoices: { source: OscillatorNode; gain: GainNode }[];
  ambienceNodes: AudioScheduledSourceNode[];
  ambienceOscillators: OscillatorNode[];
}

const AMBIENT_SCENES: readonly AmbientScene[] = [
  {
    rootMidi: 48,
    chords: [
      [0, 7, 12, 16, 19],
      [5, 12, 17, 21, 24],
      [3, 10, 15, 19, 22],
      [7, 14, 19, 24, 28],
    ],
    scale: [0, 2, 4, 7, 9],
  },
  {
    rootMidi: 50,
    chords: [
      [0, 7, 12, 14, 19],
      [3, 10, 15, 17, 22],
      [5, 12, 17, 19, 24],
      [7, 14, 19, 21, 26],
    ],
    scale: [0, 2, 3, 7, 9],
  },
  {
    rootMidi: 43,
    chords: [
      [0, 7, 12, 16, 19],
      [2, 9, 14, 16, 21],
      [5, 12, 17, 19, 24],
      [9, 16, 21, 24, 28],
    ],
    scale: [0, 2, 4, 7, 11],
  },
  {
    rootMidi: 45,
    chords: [
      [0, 7, 12, 15, 19],
      [5, 12, 17, 20, 24],
      [8, 15, 20, 24, 27],
      [3, 10, 15, 19, 22],
    ],
    scale: [0, 2, 3, 5, 7, 10],
  },
  {
    rootMidi: 52,
    chords: [
      [0, 7, 12, 14, 19],
      [7, 14, 19, 21, 26],
      [2, 9, 14, 16, 21],
      [5, 12, 17, 19, 24],
    ],
    scale: [0, 2, 4, 7, 9],
  },
];

const MUSIC_LEVEL = 0.4;
const MUSIC_CHORD_MS = 24_000;
let engine: AudioEngine | null = null;
let preferredMusicVolume = 0.45;
let preferredEffectsVolume = 0.8;

function clampVolume(volume: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0));
}

function setGain(gain: GainNode, value: number, context: AudioContext): void {
  gain.gain.cancelScheduledValues(context.currentTime);
  gain.gain.setTargetAtTime(value, context.currentTime, 0.12);
}

function createReverbImpulse(context: AudioContext): AudioBuffer {
  const duration = 2.8;
  const length = Math.floor(context.sampleRate * duration);
  const impulse = context.createBuffer(2, length, context.sampleRate);

  for (let channel = 0; channel < impulse.numberOfChannels; channel += 1) {
    const samples = impulse.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      const fade = (1 - index / length) ** 3.5;
      samples[index] = (Math.random() * 2 - 1) * fade;
    }
  }

  return impulse;
}

function createAudioEngine(): AudioEngine {
  const context = new window.AudioContext();
  const masterGain = context.createGain();
  const musicGain = context.createGain();
  const effectsGain = context.createGain();
  const reverb = context.createConvolver();

  masterGain.gain.value = 0.8;
  musicGain.gain.value = 0;
  effectsGain.gain.value = preferredEffectsVolume;
  reverb.buffer = createReverbImpulse(context);
  reverb.normalize = true;

  musicGain.connect(masterGain);
  musicGain.connect(reverb);
  reverb.connect(masterGain);
  effectsGain.connect(masterGain);
  masterGain.connect(context.destination);

  return {
    context,
    masterGain,
    musicGain,
    effectsGain,
    reverb,
    musicEnabled: false,
    musicVolume: preferredMusicVolume,
    effectsVolume: preferredEffectsVolume,
    sceneIndex: Math.floor(Math.random() * AMBIENT_SCENES.length),
    chordIndex: 0,
    musicInterval: null,
    musicVoices: [],
    ambienceNodes: [],
    ambienceOscillators: [],
  };
}

function getAudioEngine(): AudioEngine {
  if (!engine) engine = createAudioEngine();
  return engine;
}

function midiToFrequency(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

function removeMusicVoice(audioEngine: AudioEngine, source: OscillatorNode): void {
  const voice = audioEngine.musicVoices.find(
    (activeVoice) => activeVoice.source === source,
  );
  audioEngine.musicVoices = audioEngine.musicVoices.filter(
    (activeVoice) => activeVoice.source !== source,
  );
  source.disconnect();
  voice?.gain.disconnect();
}

function playAmbientChord(audioEngine: AudioEngine): void {
  if (!audioEngine.musicEnabled || audioEngine.context.state !== "running") return;

  const context = audioEngine.context;
  const scene = AMBIENT_SCENES[audioEngine.sceneIndex];
  const chord = scene.chords[audioEngine.chordIndex % scene.chords.length];
  const now = context.currentTime;
  const duration = MUSIC_CHORD_MS / 1000;

  chord.forEach((interval, index) => {
    const voice = context.createOscillator();
    const voiceGain = context.createGain();
    const note = scene.rootMidi + interval + (index === 0 ? 0 : 12);
    const level = index === 0 ? 0.045 : 0.032 / Math.sqrt(index);

    voice.type = index === 0 ? "sine" : "triangle";
    voice.frequency.value = midiToFrequency(note);
    voice.detune.value = (Math.random() - 0.5) * 5;
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.exponentialRampToValueAtTime(level, now + 5);
    voiceGain.gain.setValueAtTime(level, now + duration - 5);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    voice.connect(voiceGain);
    voiceGain.connect(audioEngine.musicGain);
    voice.addEventListener(
      "ended",
      () => removeMusicVoice(audioEngine, voice),
      { once: true },
    );
    voice.start(now);
    voice.stop(now + duration + 0.1);
    audioEngine.musicVoices.push({ source: voice, gain: voiceGain });
  });

  if (Math.random() < 0.72) {
    const chime = context.createOscillator();
    const chimeGain = context.createGain();
    const note =
      scene.rootMidi +
      24 +
      scene.scale[Math.floor(Math.random() * scene.scale.length)];
    const chimeStart = now + 5 + Math.random() * 13;

    chime.type = "sine";
    chime.frequency.value = midiToFrequency(note);
    chimeGain.gain.setValueAtTime(0.0001, chimeStart);
    chimeGain.gain.exponentialRampToValueAtTime(0.012, chimeStart + 1.8);
    chimeGain.gain.exponentialRampToValueAtTime(
      0.0001,
      chimeStart + 9 + Math.random() * 5,
    );
    chime.connect(chimeGain);
    chimeGain.connect(audioEngine.musicGain);
    chime.addEventListener(
      "ended",
      () => removeMusicVoice(audioEngine, chime),
      { once: true },
    );
    chime.start(chimeStart);
    chime.stop(chimeStart + 15);
    audioEngine.musicVoices.push({ source: chime, gain: chimeGain });
  }

  audioEngine.chordIndex += 1;
  if (audioEngine.chordIndex % 4 === 0) {
    const nextScene = Math.floor(Math.random() * (AMBIENT_SCENES.length - 1)) + 1;
    audioEngine.sceneIndex = (audioEngine.sceneIndex + nextScene) % AMBIENT_SCENES.length;
    audioEngine.chordIndex = 0;
  }
}

function startOceanAmbience(audioEngine: AudioEngine): void {
  const context = audioEngine.context;
  const frameCount = context.sampleRate * 3;
  const noiseBuffer = context.createBuffer(1, frameCount, context.sampleRate);
  const samples = noiseBuffer.getChannelData(0);

  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = Math.random() * 2 - 1;
  }

  const ocean = context.createBufferSource();
  const oceanFilter = context.createBiquadFilter();
  const oceanGain = context.createGain();
  const waveLfo = context.createOscillator();
  const waveDepth = context.createGain();

  ocean.buffer = noiseBuffer;
  ocean.loop = true;
  oceanFilter.type = "lowpass";
  oceanFilter.frequency.value = 460;
  oceanGain.gain.value = 0.006;
  waveLfo.frequency.value = 0.055;
  waveDepth.gain.value = 0.003;
  waveLfo.connect(waveDepth);
  waveDepth.connect(oceanGain.gain);
  ocean.connect(oceanFilter);
  oceanFilter.connect(oceanGain);
  oceanGain.connect(audioEngine.musicGain);
  ocean.start();
  waveLfo.start();
  audioEngine.ambienceNodes.push(ocean);
  audioEngine.ambienceOscillators.push(waveLfo);
}

function startAmbientMusic(audioEngine: AudioEngine): void {
  if (audioEngine.musicInterval !== null) return;

  startOceanAmbience(audioEngine);
  playAmbientChord(audioEngine);
  audioEngine.musicInterval = window.setInterval(
    () => playAmbientChord(audioEngine),
    MUSIC_CHORD_MS,
  );
}

function stopAmbientMusic(audioEngine: AudioEngine): void {
  if (audioEngine.musicInterval !== null) {
    window.clearInterval(audioEngine.musicInterval);
    audioEngine.musicInterval = null;
  }

  for (const voice of audioEngine.musicVoices) {
    voice.source.stop();
    voice.source.disconnect();
    voice.gain.disconnect();
  }
  audioEngine.musicVoices = [];

  for (const node of audioEngine.ambienceNodes) {
    node.stop();
    node.disconnect();
  }
  audioEngine.ambienceNodes = [];

  for (const oscillator of audioEngine.ambienceOscillators) {
    oscillator.stop();
    oscillator.disconnect();
  }
  audioEngine.ambienceOscillators = [];
}

export async function setGameMusicEnabled(
  enabled: boolean,
  volume?: number,
): Promise<void> {
  if (volume !== undefined) preferredMusicVolume = clampVolume(volume);
  const audioEngine = enabled ? getAudioEngine() : engine;
  if (!audioEngine) return;

  audioEngine.musicEnabled = enabled;
  audioEngine.musicVolume = preferredMusicVolume;
  setGain(
    audioEngine.musicGain,
    enabled ? audioEngine.musicVolume * MUSIC_LEVEL : 0,
    audioEngine.context,
  );

  if (!enabled) {
    stopAmbientMusic(audioEngine);
    return;
  }

  await audioEngine.context.resume();
  if (audioEngine.musicEnabled) startAmbientMusic(audioEngine);
}

export function setGameMusicVolume(volume: number): void {
  preferredMusicVolume = clampVolume(volume);
  if (!engine) return;

  engine.musicVolume = preferredMusicVolume;
  setGain(
    engine.musicGain,
    engine.musicEnabled ? engine.musicVolume * MUSIC_LEVEL : 0,
    engine.context,
  );
}

export function setGameEffectsVolume(volume: number): void {
  preferredEffectsVolume = clampVolume(volume);
  if (!engine) return;

  engine.effectsVolume = preferredEffectsVolume;
  setGain(engine.effectsGain, engine.effectsVolume, engine.context);
}

export async function playGameSound(
  sound: GameSoundEffect,
  volume?: number,
): Promise<void> {
  if (volume !== undefined) setGameEffectsVolume(volume);
  const audioEngine = getAudioEngine();
  await audioEngine.context.resume();

  const context = audioEngine.context;
  const now = context.currentTime;
  const notes: Record<GameSoundEffect, number[]> = {
    loot: [587.33, 783.99],
    build: [523.25, 659.25, 783.99],
    message: [659.25, 783.99],
    travel: [440, 554.37],
    "safe-escape": [523.25, 659.25, 783.99, 1046.5],
    "costly-escape": [440, 523.25, 659.25],
    "failed-escape": [392, 349.23, 293.66],
  };

  const noteDuration = sound === "message" ? 0.22 : 0.42;
  const noteSpacing = sound === "message" ? 0.06 : 0.09;
  await new Promise<void>((resolve) => {
    let remainingNotes = notes[sound].length;
    notes[sound].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = now + index * noteSpacing;

      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.035);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        start + noteDuration,
      );
      oscillator.connect(gain);
      gain.connect(audioEngine.effectsGain);
      oscillator.start(start);
      oscillator.stop(start + noteDuration + 0.03);
      oscillator.addEventListener(
        "ended",
        () => {
          oscillator.disconnect();
          gain.disconnect();
          remainingNotes -= 1;
          if (remainingNotes === 0) {
            resolve();
          }
        },
        { once: true },
      );
    });
  });
}

export function stopGameAudio(): void {
  if (!engine) return;

  engine.musicEnabled = false;
  setGain(engine.musicGain, 0, engine.context);
  stopAmbientMusic(engine);
}
