import test from 'node:test';
import assert from 'node:assert/strict';
import { createSingleFlightRequest } from '../../client/src/services/singleFlight.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('single-flight requests share concurrent work and clear after settlement', async () => {
  const flight = createSingleFlightRequest();
  const pending = deferred();
  let calls = 0;
  const first = flight.run(() => { calls += 1; return pending.promise; });
  const second = flight.run(() => { calls += 1; return Promise.resolve('wrong'); });
  assert.equal(first, second);
  await Promise.resolve();
  assert.equal(calls, 1);
  pending.resolve('shared');
  assert.equal(await first, 'shared');
  assert.equal(await flight.run(() => Promise.resolve('fresh')), 'fresh');
});

test('single-flight rejection clears for retry and clearing does not let stale work replace new work', async () => {
  const flight = createSingleFlightRequest();
  const oldRequest = deferred();
  const first = flight.run(() => oldRequest.promise);
  flight.clear();
  const fresh = flight.run(() => Promise.resolve('current'));
  assert.equal(await fresh, 'current');
  oldRequest.resolve('stale');
  assert.equal(await first, 'stale');
  assert.equal(await flight.run(() => Promise.resolve('after-stale')), 'after-stale');

  const rejected = flight.run(() => Promise.reject(new Error('temporary')));
  await assert.rejects(rejected, /temporary/);
  assert.equal(await flight.run(() => Promise.resolve('recovered')), 'recovered');
});
