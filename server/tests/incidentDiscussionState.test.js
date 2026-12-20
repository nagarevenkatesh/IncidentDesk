import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequestScope, makeScopeKey, valueForScope } from '../../client/src/features/incidents/requestScope.js';

test('incident navigation hides prior discussion immediately during loading and after failure', () => {
  const incidentA = makeScopeKey('incident-a', 'user-1', 'admin', true);
  const incidentB = makeScopeKey('incident-b', 'user-1', 'reporter', false);
  const priorInternalNotes = [{ id: 'private', visibility: 'internal', body: 'Sensitive note' }];
  assert.deepEqual(valueForScope(priorInternalNotes, incidentA, incidentB, []), []);
  const failedNewScope = { value: priorInternalNotes, error: 'Request failed', scope: incidentA };
  assert.deepEqual(valueForScope(failedNewScope.value, failedNewScope.scope, incidentB, []), []);
  assert.notEqual(incidentA, incidentB);
});

test('late load-more and submission completions cannot update a newer request scope', async () => {
  const scope = createRequestScope();
  let releaseLoadMore;
  let releaseSubmission;
  const oldToken = scope.start();
  const loadMore = new Promise((resolve) => { releaseLoadMore = resolve; }).then(() => scope.isCurrent(oldToken) ? 'loaded' : null);
  const submission = new Promise((resolve) => { releaseSubmission = resolve; }).then(() => scope.isCurrent(oldToken) ? 'posted' : null);
  scope.start();
  releaseLoadMore(); releaseSubmission();
  assert.deepEqual(await Promise.all([loadMore, submission]), [null, null]);
  const currentToken = scope.current();
  scope.invalidate(currentToken);
  assert.equal(scope.isCurrent(currentToken), false);
});

test('discussion state key changes with incident, user identity, role, and internal-note permission', () => {
  const currentUser = makeScopeKey('incident-a', 'user-1', 'technician', true);
  assert.notEqual(currentUser, makeScopeKey('incident-a', 'user-2', 'reporter', false));
  assert.notEqual(currentUser, makeScopeKey('incident-a', 'user-1', 'technician', false));
});
