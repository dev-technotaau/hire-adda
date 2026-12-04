import '@testing-library/jest-dom';
import { TextDecoder, TextEncoder } from 'util';

// The jsdom environment has no TextEncoder or TextDecoder, which jsdom itself
// needs to load: a test that parses with its own JSDOM failed to run in CI
// (rich-text-paste, 18–19 Nov 2026). Node's, where the environment lacks them.
if (typeof globalThis.TextEncoder === 'undefined') {
  Object.assign(globalThis, { TextEncoder, TextDecoder });
}

// Mock next/navigation
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    prefetch: jest.fn(),
    refresh: jest.fn(),
  }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

// Mock next/image
jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    // `fill` and `priority` are next/image-only props; a bare <img> would warn
    // about unknown DOM attributes, so strip them.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { fill, priority, ...rest } = props;
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...rest} />;
  },
}));

// Mock Firebase (signing out, and who's online). In tests it loads its Node
// build, which needs a `fetch` the jsdom environment doesn't have, so a test
// that reached it through lib/api couldn't start (1 Dec 2026).
jest.mock('@/lib/firebase', () => ({
  getFirebaseApp: jest.fn(),
  getFirebaseDatabase: jest.fn(() => null),
  getFirebaseFirestore: jest.fn(() => null),
  signInToFirebase: jest.fn(async () => undefined),
  signOutFirebase: jest.fn(async () => undefined),
}));

// A test that asks for the node environment has no window
if (typeof window !== 'undefined') {
  // Mock window.matchMedia
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });

  // Mock IntersectionObserver
  class MockIntersectionObserver {
    observe = jest.fn();
    unobserve = jest.fn();
    disconnect = jest.fn();
  }
  Object.defineProperty(window, 'IntersectionObserver', {
    writable: true,
    value: MockIntersectionObserver,
  });

  // Mock ResizeObserver
  class MockResizeObserver {
    observe = jest.fn();
    unobserve = jest.fn();
    disconnect = jest.fn();
  }
  Object.defineProperty(window, 'ResizeObserver', {
    writable: true,
    value: MockResizeObserver,
  });
}

// Suppress console.error/warn in tests unless explicitly tested
const originalError = console.error;
const originalWarn = console.warn;

beforeAll(() => {
  console.error = (...args: unknown[]) => {
    const msg = typeof args[0] === 'string' ? args[0] : '';
    // Suppress React act() warnings and expected test errors
    if (msg.includes('act(') || msg.includes('Not implemented')) return;
    originalError.call(console, ...args);
  };
  console.warn = (...args: unknown[]) => {
    const msg = typeof args[0] === 'string' ? args[0] : '';
    if (msg.includes('act(')) return;
    originalWarn.call(console, ...args);
  };
});

afterAll(() => {
  console.error = originalError;
  console.warn = originalWarn;
});
