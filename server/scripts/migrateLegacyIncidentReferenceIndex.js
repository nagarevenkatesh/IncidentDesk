import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { parseEnvironment } from '../src/config/env.js';
import { Incident } from '../src/models/Incident.js';
import { Counter } from '../src/models/Counter.js';

function exactAscendingSingleFieldIndex(index, field) {
  const entries = Object.entries(index?.key ?? {});
  return entries.length === 1 && entries[0][0] === field && entries[0][1] === 1;
}

function validReferenceNumberUniqueIndex(index) {
  return exactAscendingSingleFieldIndex(index, 'referenceNumber')
    && index.unique === true
    && index.sparse !== true
    && index.partialFilterExpression === undefined;
}

export function planLegacyReferenceIndexMigration({ indexes, schemaIndexes, legacyReferenceValueCount, missingReferenceNumberCount, duplicateReferenceNumberGroups }) {
  const schemaReferenceIndexes = schemaIndexes.filter(([keys, options]) => exactAscendingSingleFieldIndex({ key: keys }, 'referenceNumber') && options?.unique === true);
  const referenceNumberIndexes = indexes.filter(validReferenceNumberUniqueIndex);
  const legacyReferenceIndexes = indexes.filter((index) => exactAscendingSingleFieldIndex(index, 'reference') && index.unique === true);
  const blockers = [];
  if (schemaReferenceIndexes.length !== 1) blockers.push('Incident schema must declare exactly one unique referenceNumber index');
  if (referenceNumberIndexes.length !== 1) blockers.push('Database must contain exactly one unique referenceNumber index');
  if (legacyReferenceIndexes.length > 1) blockers.push('More than one unique single-field reference index exists; inspect manually');
  if (missingReferenceNumberCount > 0) blockers.push('Some incidents lack referenceNumber; resolve data compatibility before index removal');
  if (duplicateReferenceNumberGroups > 0) blockers.push('Duplicate referenceNumber values exist; resolve them before index removal');
  const legacyIndex = legacyReferenceIndexes[0] ?? null;
  if (!legacyIndex) blockers.push('No obsolete unique single-field reference index is present');
  return {
    canRemove: blockers.length === 0,
    blockers,
    schemaReferenceNumberUnique: schemaReferenceIndexes.length === 1,
    referenceNumberIndexes,
    legacyIndex,
    legacyReferenceValueCount,
    missingReferenceNumberCount,
    duplicateReferenceNumberGroups,
  };
}

export async function removeLegacyReferenceIndex({ collection, expectedIndexName, confirmedIndexName }) {
  if (!expectedIndexName || confirmedIndexName !== expectedIndexName) throw new Error('Removal requires explicit confirmation of the exact legacy index name');
  const before = await collection.indexes();
  const currentIndexes = before.filter(validReferenceNumberUniqueIndex);
  if (currentIndexes.length !== 1) throw new Error('Refusing removal: the current unique referenceNumber index is not verified');
  const named = before.find((index) => index.name === expectedIndexName);
  if (!named) return { removed: false, alreadyAbsent: true, preservedIndex: currentIndexes[0].name };
  if (!named.unique || !exactAscendingSingleFieldIndex(named, 'reference')) throw new Error('Refusing removal: the named index is not exactly a unique single-field reference index');
  await collection.dropIndex(expectedIndexName);
  const after = await collection.indexes();
  const preserved = after.filter(validReferenceNumberUniqueIndex);
  if (after.some((index) => index.name === expectedIndexName) || preserved.length !== 1) {
    throw new Error('Post-removal verification failed; inspect indexes before any further action');
  }
  return { removed: true, alreadyAbsent: false, preservedIndex: preserved[0].name };
}

async function inspectAndMaybeMigrate() {
  const apply = process.argv.includes('--apply');
  const indexArgument = process.argv.indexOf('--index-name');
  const requestedIndexName = indexArgument >= 0 ? process.argv[indexArgument + 1] : undefined;
  if (process.argv.includes('--apply') && !requestedIndexName) throw new Error('Usage: run without flags for dry run; removal requires --apply --index-name <exact-index-name>');
  const config = parseEnvironment();
  // Keep both dry-run inspection and the explicit one-index migration from triggering Mongoose index creation.
  Incident.schema.set('autoIndex', false);
  Incident.schema.set('autoCreate', false);
  Counter.schema.set('autoIndex', false);
  Counter.schema.set('autoCreate', false);
  await mongoose.connect(config.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  try {
    const database = mongoose.connection.db;
    if (database.databaseName !== 'incidentdesk') throw new Error('Refusing migration: configured application database is not incidentdesk');
    const collections = await database.listCollections({ name: 'incidents' }).toArray();
    if (collections.length !== 1) throw new Error('Refusing migration: incidents collection does not exist');
    const collection = database.collection('incidents');
    const indexes = await collection.indexes();
    let counterIndexes = [];
    let counterCollectionExists = false;
    try {
      counterIndexes = await database.collection('counters').indexes();
      counterCollectionExists = true;
    } catch (error) {
      if (error?.code !== 26 && error?.codeName !== 'NamespaceNotFound') throw error;
    }
    const currentYear = new Date().getUTCFullYear();
    const [legacyReferenceValueCount, missingReferenceNumberCount, duplicateGroups, currentYearReferences] = await Promise.all([
      collection.countDocuments({ reference: { $exists: true, $nin: [null, ''] } }),
      collection.countDocuments({ $or: [{ referenceNumber: { $exists: false } }, { referenceNumber: null }, { referenceNumber: '' }] }),
      collection.aggregate([
        { $match: { referenceNumber: { $type: 'string' } } },
        { $group: { _id: '$referenceNumber', count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
        { $count: 'groups' },
      ]).toArray(),
      collection.aggregate([
        { $match: { referenceNumber: { $regex: `^INC-${currentYear}-[0-9]+$` } } },
        { $project: { sequence: { $convert: { input: { $arrayElemAt: [{ $split: ['$referenceNumber', '-'] }, 2] }, to: 'long', onError: 0, onNull: 0 } } } },
        { $group: { _id: null, count: { $sum: 1 }, maxSequence: { $max: '$sequence' } } },
      ]).toArray(),
    ]);
    const counter = await Counter.findById(`incident:${currentYear}`).select('sequence').lean();
    const plan = planLegacyReferenceIndexMigration({
      indexes,
      schemaIndexes: Incident.schema.indexes(),
      legacyReferenceValueCount,
      missingReferenceNumberCount,
      duplicateReferenceNumberGroups: duplicateGroups[0]?.groups ?? 0,
    });
    const report = {
      database: database.databaseName,
      currentYear,
      indexes: indexes.map(({ name, key, unique, sparse, partialFilterExpression }) => ({ name, key, unique: Boolean(unique), sparse: Boolean(sparse), partialFilterExpression: partialFilterExpression ?? null })),
      counterCollectionExists,
      counterIndexes: counterIndexes.map(({ name, key, unique, sparse, partialFilterExpression }) => ({ name, key, unique: Boolean(unique), sparse: Boolean(sparse), partialFilterExpression: partialFilterExpression ?? null })),
      schemaReferenceNumberUnique: plan.schemaReferenceNumberUnique,
      data: {
        documentsWithLegacyReference: legacyReferenceValueCount,
        documentsMissingReferenceNumber: missingReferenceNumberCount,
        duplicateReferenceNumberGroups: duplicateGroups[0]?.groups ?? 0,
        currentYearReferenceSummary: currentYearReferences[0] ?? { count: 0, maxSequence: null },
        currentYearCounterSequence: counter?.sequence ?? null,
      },
      blockers: plan.blockers,
      mode: apply ? 'apply-requested' : 'dry-run',
    };
    stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (!apply) return;
    if (!indexes.some((index) => index.name === requestedIndexName)
      && plan.schemaReferenceNumberUnique
      && plan.referenceNumberIndexes.length === 1
      && missingReferenceNumberCount === 0
      && (duplicateGroups[0]?.groups ?? 0) === 0) {
      stdout.write(`${JSON.stringify({ migration: { removed: false, alreadyAbsent: true, preservedIndex: plan.referenceNumberIndexes[0].name } }, null, 2)}\n`);
      return;
    }
    if (!plan.canRemove || !plan.legacyIndex || plan.legacyIndex.name !== requestedIndexName) {
      throw new Error('Refusing removal: dry-run checks failed or the exact index name does not match');
    }
    const prompt = createInterface({ input: stdin, output: stdout });
    try {
      const confirmation = await prompt.question(`Type DROP incidents.${requestedIndexName} to remove only this obsolete index: `);
      if (confirmation !== `DROP incidents.${requestedIndexName}`) throw new Error('Index removal cancelled; no database changes were made');
    } finally {
      prompt.close();
    }
    const result = await removeLegacyReferenceIndex({ collection, expectedIndexName: requestedIndexName, confirmedIndexName: requestedIndexName });
    stdout.write(`${JSON.stringify({ migration: result }, null, 2)}\n`);
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  inspectAndMaybeMigrate().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
