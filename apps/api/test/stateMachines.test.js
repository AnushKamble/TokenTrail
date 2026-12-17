import { describe, it, expect } from 'vitest';
import { AUTHORIZATION_STATUS, TOKEN_STATE } from '@tokentrail/contracts';
import {
  assertAuthorizationTransition,
  canTransitionAuthorization,
} from '../src/authorization/stateMachine.js';
import {
  assertTokenTransition,
  canTransitionToken,
} from '../src/tokens/stateMachine.js';

describe('Authorization state machine', () => {
  it('allows valid lifecycle transitions', () => {
    expect(canTransitionAuthorization(AUTHORIZATION_STATUS.RECEIVED, AUTHORIZATION_STATUS.VALIDATED)).toBe(true);
    expect(canTransitionAuthorization(AUTHORIZATION_STATUS.VALIDATED, AUTHORIZATION_STATUS.APPROVED)).toBe(true);
    expect(canTransitionAuthorization(AUTHORIZATION_STATUS.VALIDATED, AUTHORIZATION_STATUS.DECLINED)).toBe(true);
    expect(canTransitionAuthorization(AUTHORIZATION_STATUS.VALIDATED, AUTHORIZATION_STATUS.REVIEW)).toBe(true);
    expect(canTransitionAuthorization(AUTHORIZATION_STATUS.APPROVED, AUTHORIZATION_STATUS.REVERSED)).toBe(true);
    expect(canTransitionAuthorization(AUTHORIZATION_STATUS.APPROVED, AUTHORIZATION_STATUS.SETTLED)).toBe(true);
  });

  it('rejects invalid, unknown, or terminal transitions with 409 conflict and allows valid assertions', () => {
    expect(canTransitionAuthorization('UNKNOWN_STATE', AUTHORIZATION_STATUS.APPROVED)).toBe(false);
    expect(canTransitionAuthorization(AUTHORIZATION_STATUS.DECLINED, AUTHORIZATION_STATUS.APPROVED)).toBe(false);
    expect(canTransitionAuthorization(AUTHORIZATION_STATUS.SETTLED, AUTHORIZATION_STATUS.REVERSED)).toBe(false);
    expect(canTransitionAuthorization(AUTHORIZATION_STATUS.RECEIVED, AUTHORIZATION_STATUS.APPROVED)).toBe(false);

    expect(() =>
      assertAuthorizationTransition(AUTHORIZATION_STATUS.RECEIVED, AUTHORIZATION_STATUS.VALIDATED),
    ).not.toThrow();

    expect(() =>
      assertAuthorizationTransition(AUTHORIZATION_STATUS.DECLINED, AUTHORIZATION_STATUS.APPROVED),
    ).toThrow(/Invalid authorization state transition/);
  });
});

describe('Token state machine', () => {
  it('allows ACTIVE <-> SUSPENDED and terminal REPLACED / EXPIRED transitions', () => {
    expect(canTransitionToken(TOKEN_STATE.ACTIVE, TOKEN_STATE.SUSPENDED)).toBe(true);
    expect(canTransitionToken(TOKEN_STATE.SUSPENDED, TOKEN_STATE.ACTIVE)).toBe(true);
    expect(canTransitionToken(TOKEN_STATE.ACTIVE, TOKEN_STATE.REPLACED)).toBe(true);
    expect(canTransitionToken(TOKEN_STATE.SUSPENDED, TOKEN_STATE.EXPIRED)).toBe(true);
  });

  it('rejects transitions out of REPLACED, EXPIRED, or unknown state and allows valid assertions', () => {
    expect(canTransitionToken('UNKNOWN_TOKEN_STATE', TOKEN_STATE.ACTIVE)).toBe(false);
    expect(canTransitionToken(TOKEN_STATE.REPLACED, TOKEN_STATE.ACTIVE)).toBe(false);
    expect(canTransitionToken(TOKEN_STATE.EXPIRED, TOKEN_STATE.ACTIVE)).toBe(false);

    expect(() =>
      assertTokenTransition(TOKEN_STATE.ACTIVE, TOKEN_STATE.SUSPENDED),
    ).not.toThrow();

    expect(() =>
      assertTokenTransition(TOKEN_STATE.EXPIRED, TOKEN_STATE.ACTIVE),
    ).toThrow(/Invalid token state transition/);
  });
});
