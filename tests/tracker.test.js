import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockCreateFromOptions, mockForVisionTasks } = vi.hoisted(() => ({
  mockCreateFromOptions: vi.fn(),
  mockForVisionTasks: vi.fn()
}));

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: mockForVisionTasks },
  HandLandmarker: { createFromOptions: mockCreateFromOptions }
}));

import { createTracker, isBenignMediaPipeLog } from '../src/vision/tracker.js';

describe('isBenignMediaPipeLog', () => {
  it('matches known benign MediaPipe/TFLite messages', () => {
    expect(isBenignMediaPipeLog('INFO: Created TensorFlow Lite XNNPACK delegate for CPU.')).toBe(true);
    expect(isBenignMediaPipeLog('W1205 13:02:23.769999 2210688 gl_context.cc:1136] OpenGL error checking is disabled')).toBe(true);
    expect(isBenignMediaPipeLog('W1205 13:02:23.769999 2210688 inference_feedback_manager.cc:121] Feedback manager requires a model with a single signature inference.')).toBe(true);
    expect(isBenignMediaPipeLog('W1205 13:02:23.769999 2210688 landmark_projection_calculator.cc:81] Using NORM_RECT without IMAGE_DIMENSIONS')).toBe(true);
  });

  it('does not suppress real errors or unrelated warnings', () => {
    expect(isBenignMediaPipeLog('Aborted(1)')).toBe(false);
    expect(isBenignMediaPipeLog('E1205 13:02:23.769999 1 graph.cc:99] Fatal failure')).toBe(false);
    expect(isBenignMediaPipeLog('W1205 13:02:23.769999 1 something_else.cc:12] Unexpected warning')).toBe(false);
    expect(isBenignMediaPipeLog(null)).toBe(false);
  });
});

describe('createTracker', () => {
  let origChrome;
  let origFetch;

  beforeEach(() => {
    origChrome = globalThis.chrome;
    origFetch = globalThis.fetch;
    globalThis.chrome = { runtime: { getURL: (p) => `chrome-extension://id/${p}` } };
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true });
    mockForVisionTasks.mockResolvedValue({ wasmLoaderPath: 'loader', wasmBinaryPath: 'wasm' });
  });

  afterEach(() => {
    globalThis.chrome = origChrome;
    globalThis.fetch = origFetch;
    delete globalThis.dbg;
    vi.restoreAllMocks();
  });

  it('filters benign MediaPipe logs and restores globals on close', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const closeMock = vi.fn();

    mockCreateFromOptions.mockImplementation(async () => {
      const boundErr = console.error.bind(console);
      boundErr('INFO: Created TensorFlow Lite XNNPACK delegate for CPU.');
      boundErr('Real error message');
      globalThis.dbg('W1205 13:02:23.769999 1 gl_context.cc:1136] OpenGL error checking is disabled');
      globalThis.dbg('W1205 13:02:23.769999 1 other.cc:10] Real warning');
      return { close: closeMock };
    });

    const tracker = await createTracker();
    expect(infoSpy).toHaveBeenCalledWith('INFO: Created TensorFlow Lite XNNPACK delegate for CPU.');
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(errSpy).toHaveBeenCalledWith('Real error message');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith('W1205 13:02:23.769999 1 other.cc:10] Real warning');

    // console.error is restored immediately after createTracker()
    console.error('INFO: after init');
    expect(errSpy).toHaveBeenCalledWith('INFO: after init');

    // dbg remains active for per-frame inference warnings until close()
    globalThis.dbg('W1205 13:02:23.769999 1 landmark_projection_calculator.cc:81] Using NORM_RECT');
    expect(warnSpy).toHaveBeenCalledTimes(1);

    tracker.close();
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect('dbg' in globalThis).toBe(false);
  });

  it('restores console.error and dbg if createFromOptions throws', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockCreateFromOptions.mockRejectedValueOnce(new Error('WASM init failed'));

    await expect(createTracker()).rejects.toThrow('WASM init failed');
    expect('dbg' in globalThis).toBe(false);
    console.error('INFO: still calls original');
    expect(errSpy).toHaveBeenCalledWith('INFO: still calls original');
  });
});
