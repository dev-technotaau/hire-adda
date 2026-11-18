import { z } from 'zod';
import { listItems } from '../utils/list-items';

/**
 * A list of skills as the API takes it: each entry split into the skills it
 * holds ("React, TypeScript", a pasted column), each kept once, letter case
 * aside (utils/list-items). Pipe it into a schema for limits on the result.
 */
export const skillsList = () => z.array(z.string()).transform((entries) => listItems(entries));
