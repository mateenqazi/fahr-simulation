import { keyboard } from './keyboard';
import { driving } from './driving';
import { FAULT_NAMES } from '../../core/exam/faults';
import { faults } from './faults';
import { page } from './page';
import { training } from './training';

/** All German texts. The names of the faults are already in both languages in the program. */
export const words: Readonly<Record<string, string>> = { ...Object.fromEntries(FAULT_NAMES.map(({ en, de }) => [en, de])), ...page, ...training, ...faults, ...driving, ...keyboard };
