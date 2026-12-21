// Development-only handle on the live MapLibre maps, for the runtime receipt
// spec (server/frontend/tests/runtime-receipt.spec.mjs). It compares what a map
// holds and draws with the backend payload that feeds it, which needs the map
// object itself. Each map registers under a name (its data-testid) in
// globalThis.__thehubMaps while it is mounted.
//
// Production builds carry none of this: import.meta.env.DEV is false there, so
// the bundler drops the body and no global is ever set.
export function exposeMap(name, map, extra = {}) {
  if (!import.meta.env.DEV) return () => {};
  const registry = (globalThis.__thehubMaps ??= {});
  const entry = { map, ...extra };
  registry[name] = entry;
  return () => {
    if (registry[name] === entry) delete registry[name];
  };
}
