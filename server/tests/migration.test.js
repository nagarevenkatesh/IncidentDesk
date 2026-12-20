import test from 'node:test';
import assert from 'node:assert/strict';
import { planLegacyReferenceIndexMigration, removeLegacyReferenceIndex } from '../scripts/migrateLegacyIncidentReferenceIndex.js';

const schemaIndexes = [[{ referenceNumber: 1 }, { unique: true }]];
const currentIndex = { name: 'referenceNumber_1', key: { referenceNumber: 1 }, unique: true };
const legacyIndex = { name: 'legacy_reference_1', key: { reference: 1 }, unique: true };

function plan(overrides = {}) {
  return planLegacyReferenceIndexMigration({
    indexes: [currentIndex, legacyIndex],
    schemaIndexes,
    legacyReferenceValueCount: 0,
    missingReferenceNumberCount: 0,
    duplicateReferenceNumberGroups: 0,
    ...overrides,
  });
}

test('legacy index plan identifies only the exact unique reference index and its options', () => {
  const sparsePartial = { ...legacyIndex, sparse: true, partialFilterExpression: { reference: { $type: 'string' } } };
  const result = plan({ indexes: [currentIndex, sparsePartial] });
  assert.equal(result.canRemove, true);
  assert.equal(result.legacyIndex.name, 'legacy_reference_1');
  assert.equal(result.legacyIndex.unique, true);
  assert.equal(result.legacyIndex.sparse, true);
  assert.deepEqual(result.legacyIndex.partialFilterExpression, { reference: { $type: 'string' } });
  assert.equal(result.referenceNumberIndexes[0].name, 'referenceNumber_1');
});

test('legacy index migration is blocked when current references are missing, duplicated, or not uniquely indexed', () => {
  assert.equal(plan({ missingReferenceNumberCount: 1 }).canRemove, false);
  assert.equal(plan({ duplicateReferenceNumberGroups: 1 }).canRemove, false);
  assert.equal(plan({ indexes: [legacyIndex] }).canRemove, false);
  assert.equal(plan({ indexes: [{ ...currentIndex, sparse: true }, legacyIndex] }).canRemove, false);
  assert.equal(plan({ indexes: [{ ...currentIndex, partialFilterExpression: { referenceNumber: { $type: 'string' } } }, legacyIndex] }).canRemove, false);
});

test('index removal requires the exact approved name and preserves referenceNumber uniqueness', async () => {
  const indexes = [currentIndex, legacyIndex];
  const dropped = [];
  const collection = {
    async indexes() { return indexes; },
    async dropIndex(name) { dropped.push(name); indexes.splice(indexes.findIndex((index) => index.name === name), 1); },
  };

  await assert.rejects(removeLegacyReferenceIndex({ collection, expectedIndexName: 'legacy_reference_1' }), /explicit confirmation/);
  const result = await removeLegacyReferenceIndex({ collection, expectedIndexName: 'legacy_reference_1', confirmedIndexName: 'legacy_reference_1' });

  assert.deepEqual(dropped, ['legacy_reference_1']);
  assert.deepEqual(result, { removed: true, alreadyAbsent: false, preservedIndex: 'referenceNumber_1' });
  assert.deepEqual(indexes, [currentIndex]);
});

test('repeating an approved migration is an idempotent no-op when the exact legacy index is absent', async () => {
  let dropCalls = 0;
  const collection = { async indexes() { return [currentIndex]; }, async dropIndex() { dropCalls += 1; } };
  const result = await removeLegacyReferenceIndex({ collection, expectedIndexName: 'legacy_reference_1', confirmedIndexName: 'legacy_reference_1' });
  assert.deepEqual(result, { removed: false, alreadyAbsent: true, preservedIndex: 'referenceNumber_1' });
  assert.equal(dropCalls, 0);
});
