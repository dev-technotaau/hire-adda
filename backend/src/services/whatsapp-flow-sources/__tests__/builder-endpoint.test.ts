/**
 * Our Flow endpoint's answers to forms built on the Flows page that read
 * choice lists: the first screen with its lists, the next screen with the
 * answers carried and its lists, and only the screens the routing allows.
 */
const mockLists = new Map([['branches', [{ id: 'andheri', title: 'Andheri' }]]]);
jest.mock('../../whatsapp-flow-lists.service', () => ({
  choiceItemsByKey: jest.fn(
    async (keys: string[]) => new Map(keys.map((k) => [k, mockLists.get(k) ?? []]))
  ),
}));

import { builderExchange, builderInit, isBuilderEndpointDesign } from '../builder-endpoint';

const design = {
  version: '7.0',
  data_api_version: '3.0',
  routing_model: { NAME: ['BRANCH'], BRANCH: [] },
  screens: [
    {
      id: 'NAME',
      layout: { type: 'SingleColumnLayout', children: [] },
    },
    {
      id: 'BRANCH',
      terminal: true,
      data: {
        full_name: { type: 'string', __example__: 'x' },
        list_branches: { type: 'array', __example__: [] },
        list_cities: { type: 'array', __example__: [] },
      },
      layout: {
        type: 'SingleColumnLayout',
        children: [
          { type: 'Dropdown', name: 'branch', 'data-source': '${data.list_branches}' },
          { type: 'Dropdown', name: 'city', 'data-source': '${data.list_cities}' },
        ],
      },
    },
  ],
};

describe('builder endpoint', () => {
  it('knows a builder design that reads mockLists', () => {
    expect(isBuilderEndpointDesign(design)).toBe(true);
    expect(isBuilderEndpointDesign({ ...design, data_api_version: undefined })).toBe(false);
  });

  it('opens on the first screen', async () => {
    expect(await builderInit(design)).toEqual({ screen: 'NAME', data: {} });
  });

  it('goes on to the screen the button names, with the answers and its mockLists', async () => {
    expect(
      await builderExchange(design, 'NAME', { full_name: 'Asha', __next: 'BRANCH', stray: 'x' })
    ).toEqual({
      screen: 'BRANCH',
      data: {
        full_name: 'Asha',
        list_branches: [{ id: 'andheri', title: 'Andheri' }],
        list_cities: [{ id: 'none', title: 'Nothing to choose yet' }],
      },
    });
  });

  it('starts again rather than go where the routing does not allow', async () => {
    expect(await builderExchange(design, 'BRANCH', { __next: 'NAME' })).toEqual({
      screen: 'NAME',
      data: {},
    });
  });
});
