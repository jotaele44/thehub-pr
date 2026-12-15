import { describe, expect, it } from 'vitest';
import { createFederationTranslator } from '@pr-federation/react';
import { messages } from '@/i18n';
import { describeStore, storeBasisText } from './storeBasis';

describe('what the served store is', () => {
  it('says a bounded sample is a sample, with what was kept of what a full run produced', () => {
    const store = {
      kind: 'bounded-sample', cap_per_stream: 400,
      streams: { alerts: { sampled: 400, actual: 4399 }, entities: { sampled: 825, actual: 48224, closure_added: 425 } },
    };
    const described = describeStore(store);
    expect(described.sample).toBe(true);
    expect(described.text).toBe(
      'The Hub store is a bounded sample (at most 400 records per stream): alerts 400 of 4399, entities 825 of 48224. '
      + 'Counts and densities describe this sample, not Puerto Rico; how representative it is has not been established.',
    );
  });

  it('never calls a store of unknown basis complete', () => {
    for (const store of [undefined, null, {}, { kind: 'not_recorded' }, { kind: 'unreadable', basis: 'x' }]) {
      const described = describeStore(store);
      expect(described.sample).toBeNull();
      expect(described.text).toBe('The Hub store does not record how it was built, so these counts are not known to be totals.');
    }
  });

  it('names a kind it does not know without asserting totals', () => {
    const described = describeStore({ kind: 'snapshot-2026', streams: {} });
    expect(described.sample).toBeNull();
    expect(described.text).toBe('The Hub store declares itself "snapshot-2026"; these counts are not asserted to be totals.');
  });
});

describe('the same sentence in the language on screen', () => {
  const english = createFederationTranslator(messages, 'en');
  const spanish = createFederationTranslator(messages, 'es-PR');
  const stores = [
    undefined, { kind: 'unreadable' }, { kind: 'snapshot-2026', streams: {} },
    { kind: 'bounded-sample' }, { kind: 'bounded-sample', cap_per_stream: 400 },
    { kind: 'bounded-sample', streams: { alerts: { sampled: 4, actual: 9 } } },
    { kind: 'bounded-sample', cap_per_stream: 400, streams: { alerts: { sampled: 400, actual: 4399 }, entities: { sampled: 825, actual: 48224 } } },
  ];

  it('is word for word the receipt sentence in English, for every kind of store', () => {
    for (const store of stores) expect(storeBasisText(english, store)).toBe(describeStore(store).text);
  });

  it('is Spanish in Spanish, with the stream names and the declared kind left as recorded', () => {
    expect(storeBasisText(spanish, stores[6])).toBe(
      'El almacén del Hub es una muestra acotada (como máximo 400 registros por flujo): alerts 400 de 4399, entities 825 de 48224. '
      + 'Los conteos y las densidades describen esta muestra, no a Puerto Rico; no se ha establecido cuán representativa es.',
    );
    expect(storeBasisText(spanish, undefined)).toBe('El almacén del Hub no registra cómo se construyó, por lo que no se sabe si estos conteos son totales.');
    expect(storeBasisText(spanish, stores[2])).toBe('El almacén del Hub se declara «snapshot-2026»; no se afirma que estos conteos sean totales.');
    for (const store of stores) expect(storeBasisText(spanish, store)).not.toMatch(/gis\.store/);
  });
});
