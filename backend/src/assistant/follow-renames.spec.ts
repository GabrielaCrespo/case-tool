import { describe, expect, it } from 'vitest';
import type { RawAction } from '../ai/uml-actions.js';
import { followRenames } from './follow-renames.js';

const rename = (className: string, newName: string): RawAction => ({ action: 'UPDATE_CLASS', className, newName });
const unlink = (sourceClass: string, targetClass: string): RawAction => ({
  action: 'DELETE_RELATIONSHIP',
  sourceClass,
  targetClass,
});

describe('followRenames', () => {
  it('después de renombrar, el nombre viejo pasa a ser el nuevo', () => {
    const actions = followRenames([rename('PRESONA', 'PERSONA'), unlink('PRESONA', 'CLIENTE')], ['PRESONA', 'CLIENTE']);
    expect(actions[1]).toEqual(unlink('PERSONA', 'CLIENTE'));
  });

  it('sigue renombres encadenados y no distingue mayúsculas', () => {
    const actions = followRenames(
      [rename('A', 'B'), rename('b', 'C'), { action: 'DELETE_ATTRIBUTE', className: 'a', attributeName: 'x' }],
      ['A'],
    );
    expect(actions[2]).toMatchObject({ className: 'C' });
  });

  it('cambia los destinos de una relación nueva', () => {
    const actions = followRenames(
      [
        rename('PRESONA', 'PERSONA'),
        {
          action: 'CREATE_RELATIONSHIP',
          relationshipType: 'INHERITANCE',
          sourceClass: 'PRESONA',
          targetClasses: ['CLIENTE', 'PRESONA'],
          sourceMultiplicity: null,
          targetMultiplicity: null,
          name: null,
        },
      ],
      ['PRESONA', 'CLIENTE'],
    );
    expect(actions[1]).toMatchObject({ sourceClass: 'PERSONA', targetClasses: ['CLIENTE', 'PERSONA'] });
  });

  it('no toca un nombre que todavía existe ni las acciones anteriores al renombre', () => {
    const actions = followRenames(
      [unlink('PRESONA', 'CLIENTE'), rename('PRESONA', 'PERSONA'), { action: 'CREATE_CLASS', className: 'PRESONA', attributes: [], position: null }, unlink('PRESONA', 'CLIENTE')],
      ['PRESONA', 'CLIENTE'],
    );
    expect(actions[0]).toEqual(unlink('PRESONA', 'CLIENTE'));
    // Se volvió a crear una clase con el nombre viejo: ya es esa.
    expect(actions[3]).toEqual(unlink('PRESONA', 'CLIENTE'));
  });
});
