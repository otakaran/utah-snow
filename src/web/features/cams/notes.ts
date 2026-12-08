// The words a cam tile shows when live video stops or needs a tap (spec §8.3). One place so tiles and players agree.
export const NOTE = {
  idle: 'Paused to save data – tap to resume',
  liveFailed: 'Live unavailable – tap to retry',
  unsupported: 'Live video does not play in this browser',
  offline: 'Live video needs a connection – tap to retry',
  ytError: 'Stream restarting',
  ytUnknown: 'Status unknown – tap to try',
  tapToLoad: 'Tap to load',
  noPicture: 'No picture right now. The source page may say why.',
} as const;
