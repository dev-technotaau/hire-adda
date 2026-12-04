/**
 * What tests get for `isomorphic-dompurify`, unless they mock it themselves:
 * the real one. Its jsdom needs an ES module that Jest can't load, so Node
 * loads it instead (jest.environment.js). Left out of the build
 * (tsconfig.build.json).
 */
declare const requireWithNode: (name: string) => unknown;

const real = requireWithNode('isomorphic-dompurify') as typeof import('isomorphic-dompurify');

export = real;
