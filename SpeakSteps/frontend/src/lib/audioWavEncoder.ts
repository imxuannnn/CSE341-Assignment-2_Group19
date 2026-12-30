/**
 * Browser-side 16kHz, 16-bit signed little-endian mono PCM WAV encoder,
 * Web Audio microphone capture session, MediaRecorder Blob decoder/resampler,
 * and PPDK child-friendly pre-upload audio validation.
 */

export const TARGET_SAMPLE_RATE = 16000;
export const WAV_NUM_CHANNELS = 1;
export const WAV_BITS_PER_SAMPLE = 16;
export const WAV_HEADER_BYTE_LENGTH = 44;

export const MIN_AUDIO_BLOB_BYTES = 1024;
export const MIN_AUDIO_DURATION_MS = 400;
export const MAX_AUDIO_DURATION_MS = 20_000;
export const MIN_PEAK_AMPLITUDE = 0.02;
export const MIN_RMS_AMPLITUDE = 0.005;

export type AudioBlobValidationResult = {
  valid: boolean;
  reason?: 'EMPTY_AUDIO' | 'TOO_SHORT' | 'TOO_LONG' | 'TOO_QUIET';
  childMessage?: string;
};

export interface AudioAmplitudeMetrics {
  peakAmplitude: number;
  rmsAmplitude: number;
}

export interface EncodedWavResult {
  blob: Blob;
  durationMs: number;
  sampleRate: number;
  sampleCount: number;
  peakAmplitude: number;
  rmsAmplitude: number;
}

export interface LiveVolumeReading {
  rms: number;
  peak: number;
  /** Normalized 0..1 visual meter level tuned for human speech */
  normalizedLevel: number;
}

export interface WavCaptureSession {
  getVolumeReading: () => LiveVolumeReading;
  stopAndEncode: () => Promise<EncodedWavResult>;
  cancel: () => Promise<void>;
}

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
  webkitOfflineAudioContext?: typeof OfflineAudioContext;
};

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as WindowWithWebkitAudio;
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

function getOfflineAudioContextConstructor(): typeof OfflineAudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as WindowWithWebkitAudio;
  return window.OfflineAudioContext ?? win.webkitOfflineAudioContext ?? null;
}

function writeAsciiString(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Compute peak and RMS amplitude in [0, 1] across mono PCM Float32 samples.
 */
export function calculateAudioMetrics(samples: Float32Array): AudioAmplitudeMetrics {
  if (samples.length === 0) {
    return { peakAmplitude: 0, rmsAmplitude: 0 };
  }

  let peak = 0;
  let sumSquares = 0;

  for (let i = 0; i < samples.length; i += 1) {
    const val = Number.isFinite(samples[i]) ? samples[i] : 0;
    const abs = Math.abs(val);
    if (abs > peak) {
      peak = abs;
    }
    sumSquares += val * val;
  }

  const rms = Math.sqrt(sumSquares / samples.length);
  return {
    peakAmplitude: Math.min(1, peak),
    rmsAmplitude: Math.min(1, Number.isFinite(rms) ? rms : 0),
  };
}

/**
 * Concatenate recorded Float32Array PCM buffers into one contiguous buffer.
 */
export function mergeFloat32Chunks(chunks: Float32Array[]): Float32Array {
  let totalLength = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    totalLength += chunks[i].length;
  }

  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    merged.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return merged;
}

/**
 * Downmix a multi-channel AudioBuffer to a mono Float32Array.
 */
export function downmixAudioBufferToMono(audioBuffer: AudioBuffer): Float32Array {
  const numChannels = audioBuffer.numberOfChannels;
  const length = audioBuffer.length;

  if (numChannels <= 0 || length <= 0) {
    return new Float32Array(0);
  }

  if (numChannels === 1) {
    return new Float32Array(audioBuffer.getChannelData(0));
  }

  const mono = new Float32Array(length);
  const scale = 1 / numChannels;

  for (let ch = 0; ch < numChannels; ch += 1) {
    const channelData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      mono[i] += channelData[i] * scale;
    }
  }

  return mono;
}

/**
 * Clean synchronous anti-aliased linear resampler from `sourceSampleRate` to `targetSampleRate`.
 * Used as a deterministic fallback if `OfflineAudioContext` is unavailable.
 */
export function resampleLinear(
  samples: Float32Array,
  sourceSampleRate: number,
  targetSampleRate: number = TARGET_SAMPLE_RATE,
): Float32Array {
  if (samples.length === 0 || sourceSampleRate <= 0 || targetSampleRate <= 0) {
    return new Float32Array(0);
  }

  if (sourceSampleRate === targetSampleRate) {
    return new Float32Array(samples);
  }

  const targetLength = Math.max(
    1,
    Math.round((samples.length * targetSampleRate) / sourceSampleRate),
  );
  const output = new Float32Array(targetLength);
  const step = sourceSampleRate / targetSampleRate;

  // When downsampling (e.g. 48kHz -> 16kHz), box-filter with linear edge interpolation
  // prevents high-frequency aliasing while remaining crisp for speech consonants.
  if (step > 1) {
    for (let i = 0; i < targetLength; i += 1) {
      const start = i * step;
      const end = Math.min(samples.length, start + step);
      const startFloor = Math.floor(start);
      const endFloor = Math.floor(end);

      if (startFloor === endFloor) {
        const idx = Math.min(samples.length - 1, startFloor);
        output[i] = samples[idx];
        continue;
      }

      let acc = 0;
      let weight = 0;

      const firstFrac = 1 - (start - startFloor);
      acc += samples[Math.min(samples.length - 1, startFloor)] * firstFrac;
      weight += firstFrac;

      for (let j = startFloor + 1; j < endFloor && j < samples.length; j += 1) {
        acc += samples[j];
        weight += 1;
      }

      if (endFloor < samples.length) {
        const lastFrac = end - endFloor;
        if (lastFrac > 0) {
          acc += samples[endFloor] * lastFrac;
          weight += lastFrac;
        }
      }

      output[i] = weight > 0 ? acc / weight : 0;
    }
    return output;
  }

  // Upsampling path: standard linear interpolation
  const ratio = (samples.length - 1) / Math.max(1, targetLength - 1);
  for (let i = 0; i < targetLength; i += 1) {
    const srcPos = i * ratio;
    const low = Math.floor(srcPos);
    const high = Math.min(samples.length - 1, low + 1);
    const frac = srcPos - low;
    output[i] = samples[low] * (1 - frac) + samples[high] * frac;
  }

  return output;
}

/**
 * Resample mono Float32 PCM samples from device sample rate (e.g. 44.1kHz / 48kHz)
 * to 16kHz using Web Audio `OfflineAudioContext`, falling back to `resampleLinear`.
 */
export async function resampleMonoSamples(
  samples: Float32Array,
  sourceSampleRate: number,
  targetSampleRate: number = TARGET_SAMPLE_RATE,
): Promise<Float32Array> {
  if (samples.length === 0 || sourceSampleRate <= 0 || targetSampleRate <= 0) {
    return new Float32Array(0);
  }

  if (sourceSampleRate === targetSampleRate) {
    return new Float32Array(samples);
  }

  const OfflineCtx = getOfflineAudioContextConstructor();
  if (OfflineCtx) {
    try {
      const targetLength = Math.max(
        1,
        Math.round((samples.length * targetSampleRate) / sourceSampleRate),
      );
      const offlineCtx = new OfflineCtx(1, targetLength, targetSampleRate);
      const audioBuffer = offlineCtx.createBuffer(1, samples.length, sourceSampleRate);
      audioBuffer.getChannelData(0).set(samples);

      const sourceNode = offlineCtx.createBufferSource();
      sourceNode.buffer = audioBuffer;
      sourceNode.connect(offlineCtx.destination);
      sourceNode.start(0);

      const rendered = await offlineCtx.startRendering();
      return new Float32Array(rendered.getChannelData(0));
    } catch {
      // Fall back to clean anti-aliased linear resampling if OfflineAudioContext rejects
    }
  }

  return resampleLinear(samples, sourceSampleRate, targetSampleRate);
}

/**
 * Write a standard 44-byte RIFF/WAVE header and 16-bit signed little-endian mono PCM payload.
 */
export function encodePcm16MonoWav(
  samples: Float32Array,
  sampleRate: number = TARGET_SAMPLE_RATE,
): Blob {
  const bytesPerSample = WAV_BITS_PER_SAMPLE / 8; // 2 bytes
  const blockAlign = WAV_NUM_CHANNELS * bytesPerSample; // 2
  const byteRate = sampleRate * blockAlign; // 32000 for 16kHz mono 16-bit
  const dataByteLength = samples.length * bytesPerSample;
  const totalByteLength = WAV_HEADER_BYTE_LENGTH + dataByteLength;

  const arrayBuffer = new ArrayBuffer(totalByteLength);
  const view = new DataView(arrayBuffer);

  // RIFF chunk descriptor (12 bytes)
  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAsciiString(view, 8, 'WAVE');

  // fmt sub-chunk (24 bytes)
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk1 size = 16
  view.setUint16(20, 1, true); // AudioFormat = 1 (uncompressed linear PCM)
  view.setUint16(22, WAV_NUM_CHANNELS, true); // NumChannels = 1 (mono)
  view.setUint32(24, sampleRate, true); // SampleRate = 16000
  view.setUint32(28, byteRate, true); // ByteRate = 32000
  view.setUint16(32, blockAlign, true); // BlockAlign = 2
  view.setUint16(34, WAV_BITS_PER_SAMPLE, true); // BitsPerSample = 16

  // data sub-chunk (8-byte header + PCM payload)
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let byteOffset = WAV_HEADER_BYTE_LENGTH;
  for (let i = 0; i < samples.length; i += 1) {
    const raw = Number.isFinite(samples[i]) ? samples[i] : 0;
    const clamped = Math.max(-1, Math.min(1, raw));
    const int16 =
      clamped < 0
        ? Math.max(-32768, Math.round(clamped * 0x8000))
        : Math.min(32767, Math.round(clamped * 0x7fff));
    view.setInt16(byteOffset, int16, true);
    byteOffset += 2;
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * Merge captured Web Audio PCM Float32 chunks, resample to 16kHz mono,
 * compute peak & RMS amplitude, and encode a 16-bit PCM WAV Blob.
 */
export async function encodeFloat32ChunksToWav16k(
  chunks: Float32Array[],
  sourceSampleRate: number,
): Promise<EncodedWavResult> {
  const merged = mergeFloat32Chunks(chunks);
  const resampled = await resampleMonoSamples(
    merged,
    sourceSampleRate,
    TARGET_SAMPLE_RATE,
  );
  const { peakAmplitude, rmsAmplitude } = calculateAudioMetrics(resampled);
  const durationMs = Math.round((resampled.length / TARGET_SAMPLE_RATE) * 1000);
  const blob = encodePcm16MonoWav(resampled, TARGET_SAMPLE_RATE);

  return {
    blob,
    durationMs,
    sampleRate: TARGET_SAMPLE_RATE,
    sampleCount: resampled.length,
    peakAmplitude,
    rmsAmplitude,
  };
}

/**
 * Decode an encoded `MediaRecorder` Blob (e.g. WebM/Opus, MP4/AAC, Ogg) via
 * `AudioContext.decodeAudioData`, downmix to mono, resample via `OfflineAudioContext`
 * to 16kHz, and encode into a 16-bit signed LE mono PCM `.wav` Blob.
 */
export async function decodeAndEncodeBlobToWav16k(
  inputBlob: Blob,
): Promise<EncodedWavResult> {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  const arrayBuffer = await inputBlob.arrayBuffer();
  const audioCtx = new AudioCtx();

  try {
    const decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    const monoSamples = downmixAudioBufferToMono(decodedBuffer);
    const resampled = await resampleMonoSamples(
      monoSamples,
      decodedBuffer.sampleRate,
      TARGET_SAMPLE_RATE,
    );
    const { peakAmplitude, rmsAmplitude } = calculateAudioMetrics(resampled);
    const durationMs = Math.round((resampled.length / TARGET_SAMPLE_RATE) * 1000);
    const blob = encodePcm16MonoWav(resampled, TARGET_SAMPLE_RATE);

    return {
      blob,
      durationMs,
      sampleRate: TARGET_SAMPLE_RATE,
      sampleCount: resampled.length,
      peakAmplitude,
      rmsAmplitude,
    };
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

/**
 * Start a live Web Audio API microphone capture session that collects mono PCM frames,
 * exposes real-time volume meter readings via `AnalyserNode`, and encodes directly to
 * 16kHz 16-bit mono PCM WAV on stop.
 */
export async function startMicrophoneWavCapture(
  stream: MediaStream,
): Promise<WavCaptureSession> {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  let audioCtx: AudioContext;
  try {
    audioCtx = new AudioCtx({ sampleRate: TARGET_SAMPLE_RATE });
  } catch {
    audioCtx = new AudioCtx();
  }

  if (audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => {});
  }

  const sourceNode = audioCtx.createMediaStreamSource(stream);
  const analyserNode = audioCtx.createAnalyser();
  analyserNode.fftSize = 1024;
  analyserNode.smoothingTimeConstant = 0.7;

  // ScriptProcessorNode captures raw PCM directly without requiring external/blob worklet URLs
  // (preventing CSP issues) and feeds into a zero-gain sink so speakers never echo.
  const processorNode = audioCtx.createScriptProcessor(4096, 1, 1);
  const silentSink = audioCtx.createGain();
  silentSink.gain.value = 0;

  const chunks: Float32Array[] = [];
  const analyserBuffer = new Float32Array(analyserNode.fftSize);
  let active = true;

  processorNode.onaudioprocess = (event: AudioProcessingEvent) => {
    if (!active) return;
    const inputBuffer = event.inputBuffer;
    const numChannels = inputBuffer.numberOfChannels;
    if (numChannels <= 0) return;

    if (numChannels === 1) {
      chunks.push(new Float32Array(inputBuffer.getChannelData(0)));
    } else {
      const len = inputBuffer.length;
      const mono = new Float32Array(len);
      const scale = 1 / numChannels;
      for (let ch = 0; ch < numChannels; ch += 1) {
        const chData = inputBuffer.getChannelData(ch);
        for (let i = 0; i < len; i += 1) {
          mono[i] += chData[i] * scale;
        }
      }
      chunks.push(mono);
    }
  };

  sourceNode.connect(analyserNode);
  analyserNode.connect(processorNode);
  processorNode.connect(silentSink);
  silentSink.connect(audioCtx.destination);

  const teardownGraph = async () => {
    if (!active) return;
    active = false;
    processorNode.onaudioprocess = null;

    try {
      sourceNode.disconnect();
    } catch {
      // Ignore already-disconnected errors
    }
    try {
      analyserNode.disconnect();
    } catch {
      // Ignore already-disconnected errors
    }
    try {
      processorNode.disconnect();
    } catch {
      // Ignore already-disconnected errors
    }
    try {
      silentSink.disconnect();
    } catch {
      // Ignore already-disconnected errors
    }

    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore stopped track errors
      }
    });

    if (audioCtx.state !== 'closed') {
      await audioCtx.close().catch(() => {});
    }
  };

  const getVolumeReading = (): LiveVolumeReading => {
    if (!active) {
      return { rms: 0, peak: 0, normalizedLevel: 0 };
    }
    analyserNode.getFloatTimeDomainData(analyserBuffer);
    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < analyserBuffer.length; i += 1) {
      const v = Number.isFinite(analyserBuffer[i]) ? analyserBuffer[i] : 0;
      const abs = Math.abs(v);
      if (abs > peak) peak = abs;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / analyserBuffer.length);
    // Boost normal speech RMS (~0.02..0.25) onto an intuitive [0, 1] visual curve
    const normalizedLevel = Math.min(1, Math.max(0, Math.sqrt(rms * 4.5)));
    return { rms, peak, normalizedLevel };
  };

  const stopAndEncode = async (): Promise<EncodedWavResult> => {
    const capturedRate = audioCtx.sampleRate || TARGET_SAMPLE_RATE;
    await teardownGraph();
    return encodeFloat32ChunksToWav16k(chunks, capturedRate);
  };

  const cancel = async (): Promise<void> => {
    await teardownGraph();
    chunks.length = 0;
  };

  return {
    getVolumeReading,
    stopAndEncode,
    cancel,
  };
}

/**
 * Validate a recorded WAV Blob before uploading to Azure Speech assessment.
 * Returns gentle, encouraging messages tailored for young PPDK learners whenever invalid.
 */
export function validateAudioBlob(
  blob: Blob,
  durationMs: number,
  peakAmplitude: number,
  rmsAmplitude?: number,
): AudioBlobValidationResult {
  if (!blob || blob.size <= MIN_AUDIO_BLOB_BYTES) {
    return {
      valid: false,
      reason: 'EMPTY_AUDIO',
      childMessage:
        "Oops! We didn't catch any sound yet. Tap the microphone and say the word out loud!",
    };
  }

  if (!Number.isFinite(durationMs) || durationMs < MIN_AUDIO_DURATION_MS) {
    return {
      valid: false,
      reason: 'TOO_SHORT',
      childMessage:
        'That was super quick! Hold on a little longer while you say the whole word clearly.',
    };
  }

  if (durationMs > MAX_AUDIO_DURATION_MS) {
    return {
      valid: false,
      reason: 'TOO_LONG',
      childMessage:
        'That recording was a bit too long! Try saying just the practice word clearly.',
    };
  }

  const tooQuietByPeak =
    !Number.isFinite(peakAmplitude) || peakAmplitude < MIN_PEAK_AMPLITUDE;
  const tooQuietByRms =
    rmsAmplitude !== undefined &&
    (!Number.isFinite(rmsAmplitude) || rmsAmplitude < MIN_RMS_AMPLITUDE);

  if (tooQuietByPeak || tooQuietByRms) {
    return {
      valid: false,
      reason: 'TOO_QUIET',
      childMessage:
        'Your voice was very quiet! Move a little closer and use your brave speaking voice.',
    };
  }

  return { valid: true };
}
