import { fold, type RawAction } from '../ai/uml-actions.js';

/**
 * Los modelos suelen renombrar una clase y, en la misma propuesta, seguir
 * llamándola por su nombre viejo («renombra PRESONA a PERSONA» y luego «borra
 * la herencia entre PRESONA y CLIENTE»). Como las acciones se aplican en orden,
 * el segundo paso ya no encuentra PRESONA y la propuesta entera se rechaza.
 *
 * Aquí, después de cada renombre, las acciones siguientes que todavía usan el
 * nombre viejo pasan a usar el nuevo. Un nombre que sigue existiendo en el
 * diagrama no se toca: sólo se corrige lo que, si no, fallaría seguro.
 */
export function followRenames(actions: RawAction[], existingClasses: readonly string[]): RawAction[] {
  const existing = new Set(existingClasses.map(fold));
  const renamed = new Map<string, string>();

  const current = (name: string): string => {
    let value = name;
    // Renombres encadenados: A → B → C.
    for (let hops = 0; hops < 10; hops++) {
      const next = renamed.get(fold(value));
      if (next === undefined) break;
      value = next;
    }
    return value;
  };

  return actions.map((original) => {
    const action = rewrite(original, current);

    switch (action.action) {
      case 'CREATE_CLASS':
        existing.add(fold(action.className));
        renamed.delete(fold(action.className));
        break;
      case 'UPDATE_CLASS':
        if (fold(action.className) !== fold(action.newName)) {
          existing.delete(fold(action.className));
          existing.add(fold(action.newName));
          renamed.set(fold(action.className), action.newName);
          renamed.delete(fold(action.newName));
        }
        break;
      case 'DELETE_CLASS':
        existing.delete(fold(action.className));
        break;
      default:
        break;
    }

    return action;
  });

  /** Sólo se corrige un nombre que ya no existe y que fue renombrado. */
  function rewrite(action: RawAction, resolve: (name: string) => string): RawAction {
    const fix = (name: string): string => (existing.has(fold(name)) ? name : resolve(name));

    switch (action.action) {
      case 'CREATE_RELATIONSHIP':
        return {
          ...action,
          sourceClass: fix(action.sourceClass),
          targetClasses: action.targetClasses.map(fix),
        };
      case 'UPDATE_RELATIONSHIP':
      case 'DELETE_RELATIONSHIP':
        return { ...action, sourceClass: fix(action.sourceClass), targetClass: fix(action.targetClass) };
      case 'MOVE_CLASS':
        return {
          ...action,
          className: fix(action.className),
          reference: action.reference === null ? null : { ...action.reference, className: fix(action.reference.className) },
        };
      case 'CREATE_CLASS':
        return action;
      default:
        return { ...action, className: fix(action.className) };
    }
  }
}
