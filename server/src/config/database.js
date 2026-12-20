import mongoose from 'mongoose';

let errorListenerAttached = false;

export async function connectDatabase(uri, { serverSelectionTimeoutMS = 5000 } = {}) {
  if (!errorListenerAttached) {
    mongoose.connection.on('error', () => console.error(`MongoDB connection error; state=${mongoose.connection.readyState}`));
    errorListenerAttached = true;
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS });
  return mongoose.connection;
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}

export function isDatabaseReady() {
  return mongoose.connection.readyState === 1;
}
