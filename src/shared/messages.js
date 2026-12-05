export const MSG = Object.freeze({
  ENABLE: 'ENABLE',
  GET_PREFS: 'GET_PREFS',
  PREFS: 'PREFS',
  START: 'START',
  STOP: 'STOP',
  GET_STATUS: 'GET_STATUS',
  SCROLL_DELTA: 'SCROLL_DELTA',
  RESET_MOTION: 'RESET_MOTION',
  STATUS: 'STATUS',
  PREVIEW_STATE: 'PREVIEW_STATE',
  PREVIEW_FRAME: 'PREVIEW_FRAME'
});

export const STATUS = Object.freeze({
  OFF: 'off',
  INITIALIZING: 'initializing',
  CAMERA_DENIED: 'camera-denied',
  NO_HAND: 'no-hand',
  READY: 'ready',
  SCROLLING: 'scrolling',
  PAUSED: 'paused',
  ERROR: 'error'
});

export const STATUS_LABELS = Object.freeze({
  off: 'Off',
  initializing: 'Initializing',
  'camera-denied': 'Camera denied',
  'no-hand': 'No hand',
  ready: 'Ready',
  scrolling: 'Scrolling',
  paused: 'Paused',
  error: 'Error'
});

/** Statuses that only make sense while a tracking session is live. */
export const LIVE_STATUSES = new Set(['ready', 'scrolling', 'no-hand', 'paused']);
