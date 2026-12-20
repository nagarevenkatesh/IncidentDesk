export function createSingleFlightRequest() {
  let inFlight;
  return {
    run(factory) {
      if (inFlight) return inFlight;
      const request = Promise.resolve().then(factory);
      inFlight = request;
      request.then(
        () => { if (inFlight === request) inFlight = undefined; },
        () => { if (inFlight === request) inFlight = undefined; },
      );
      return request;
    },
    clear() { inFlight = undefined; },
  };
}
