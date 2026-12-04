const { TestEnvironment } = require('jest-environment-node');

/**
 * Jest's usual environment, with one more global: `requireWithNode(name)`,
 * for a package Jest can't load itself. This file runs outside Jest's
 * sandbox, so its `require` is Node's, which can load ES modules, and each
 * worker loads the package only once. See src/__mocks__/isomorphic-dompurify.ts.
 */
module.exports = class extends TestEnvironment {
    async setup() {
        await super.setup();
        this.global.requireWithNode = (name) => require(name);
    }
};
