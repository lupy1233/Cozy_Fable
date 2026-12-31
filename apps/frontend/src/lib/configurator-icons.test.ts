import { FLOW_REGISTRY } from '@marketplace/shared';
import { describe, expect, it } from 'vitest';
import { resolveConfiguratorIcon } from './configurator-icons';
import { ROOM_ICONS } from './room-icons';

// Lista de desene e scrisa de mana (vezi configurator-icons.tsx): o intrebare noua cu o iconita lipsa ar arata cutia
// de rezerva, iar o cerere veche ar pierde desenul ei.
function iconNames(from: unknown, found = new Set<string>(), seen = new Set<unknown>()): Set<string> {
  if (!from || typeof from !== 'object' || seen.has(from)) return found;
  seen.add(from);
  for (const [key, value] of Object.entries(from)) {
    if (key === 'icon' && typeof value === 'string') found.add(value);
    else iconNames(value, found, seen);
  }
  return found;
}

describe('iconitele formularului', () => {
  it('toate versiunile intrebarilor si toate camerele au desenul lor', () => {
    const names = new Set([...iconNames(FLOW_REGISTRY), ...Object.values(ROOM_ICONS)]);
    expect(names.size).toBeGreaterThan(50);
    expect([...names].filter((n) => !resolveConfiguratorIcon(n))).toEqual([]);
  });

  it('un nume necunoscut nu gaseste nimic, nici macar pe cele din Object', () => {
    for (const n of ['nu-exista', 'constructor', 'toString']) expect(resolveConfiguratorIcon(n)).toBeUndefined();
  });
});
