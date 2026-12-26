import { z } from 'zod';
import { PERSON_NAME, PERSON_NAME_MAX } from '../utils/person-name';

/** Someone's first or last name, wherever an account gets one (utils/person-name.ts) */
export const personName = (label: 'First name' | 'Last name') =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(PERSON_NAME_MAX, `${label} must be at most ${PERSON_NAME_MAX} characters`)
    .regex(PERSON_NAME, `${label} can only contain letters, spaces, hyphens, and apostrophes`);
