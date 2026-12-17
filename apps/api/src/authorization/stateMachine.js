import { AUTHORIZATION_STATUS, ERROR_CODES } from '@tokentrail/contracts';

export const AUTHORIZATION_TRANSITIONS = Object.freeze({
  [AUTHORIZATION_STATUS.RECEIVED]: Object.freeze([AUTHORIZATION_STATUS.VALIDATED]),
  [AUTHORIZATION_STATUS.VALIDATED]: Object.freeze([
    AUTHORIZATION_STATUS.APPROVED,
    AUTHORIZATION_STATUS.DECLINED,
    AUTHORIZATION_STATUS.REVIEW,
  ]),
  [AUTHORIZATION_STATUS.APPROVED]: Object.freeze([
    AUTHORIZATION_STATUS.REVERSED,
    AUTHORIZATION_STATUS.SETTLED,
  ]),
  [AUTHORIZATION_STATUS.DECLINED]: Object.freeze([]),
  [AUTHORIZATION_STATUS.REVIEW]: Object.freeze([]),
  [AUTHORIZATION_STATUS.REVERSED]: Object.freeze([]),
  [AUTHORIZATION_STATUS.SETTLED]: Object.freeze([]),
});

export function canTransitionAuthorization(fromState, toState) {
  const allowed = AUTHORIZATION_TRANSITIONS[fromState];
  if (!allowed) return false;
  return allowed.includes(toState);
}

export function assertAuthorizationTransition(fromState, toState) {
  if (!canTransitionAuthorization(fromState, toState)) {
    const err = new Error(`Invalid authorization state transition: ${fromState} -> ${toState}`);
    err.statusCode = 409;
    err.code = ERROR_CODES.INVALID_STATE_TRANSITION;
    throw err;
  }
}
