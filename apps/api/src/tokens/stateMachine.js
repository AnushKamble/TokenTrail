import { ERROR_CODES, TOKEN_STATE } from '@tokentrail/contracts';

export const TOKEN_TRANSITIONS = Object.freeze({
  [TOKEN_STATE.ACTIVE]: Object.freeze([
    TOKEN_STATE.SUSPENDED,
    TOKEN_STATE.REPLACED,
    TOKEN_STATE.EXPIRED,
  ]),
  [TOKEN_STATE.SUSPENDED]: Object.freeze([
    TOKEN_STATE.ACTIVE,
    TOKEN_STATE.REPLACED,
    TOKEN_STATE.EXPIRED,
  ]),
  [TOKEN_STATE.REPLACED]: Object.freeze([]),
  [TOKEN_STATE.EXPIRED]: Object.freeze([]),
});

export function canTransitionToken(fromState, toState) {
  const allowed = TOKEN_TRANSITIONS[fromState];
  if (!allowed) return false;
  return allowed.includes(toState);
}

export function assertTokenTransition(fromState, toState) {
  if (!canTransitionToken(fromState, toState)) {
    const err = new Error(`Invalid token state transition: ${fromState} -> ${toState}`);
    err.statusCode = 409;
    err.code = ERROR_CODES.INVALID_STATE_TRANSITION;
    throw err;
  }
}
