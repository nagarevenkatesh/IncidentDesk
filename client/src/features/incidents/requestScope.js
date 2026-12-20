export function createRequestScope() {
  let generation = 0;
  return {
    start() { generation += 1; return generation; },
    current() { return generation; },
    isCurrent(token) { return token === generation; },
    invalidate(token) { if (token === generation) generation += 1; },
  };
}

export function makeScopeKey(...parts) {
  return JSON.stringify(parts.map((part) => part ?? null));
}

export function valueForScope(value, valueScope, activeScope, fallback) {
  return valueScope === activeScope ? value : fallback;
}
