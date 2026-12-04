/**
 * The colours of the community feed's cards (docs/community-feed/PLAN.md
 * 5.10). Each has its own gradient. __tests__/cards.test.ts checks all of a
 * card's words against its whole gradient, not just at one point.
 */

export interface CardLook {
  /** Its gradient, from the top left */
  stops: readonly [string, string, string];
  /** White words, instead of the site's own dark ones */
  dark?: true;
  /** Its border, and its small label and links */
  border: string;
  label: string;
  /** Its button, and the words on it */
  button: readonly [background: string, words: string];
}

export const CARD_LOOKS = {
  alerts: {
    stops: ['#dbe9fb', '#f6faff', '#d9f1fd'],
    border: '#b5d0ef',
    label: '#1a4f96',
    button: ['#1e5caf', '#ffffff'],
  },
  premium: {
    stops: ['#0f172a', '#12366d', '#174c94'],
    dark: true,
    border: '#12366d',
    label: '#ffd9a0',
    button: ['#f5880a', '#0b1f45'],
  },
  resume: {
    stops: ['#e6e3ff', '#faf9ff', '#e0eaff'],
    border: '#c9c4f7',
    label: '#4338ca',
    button: ['#4338ca', '#ffffff'],
  },
  openJobs: {
    stops: ['#0b3b6f', '#0f5c9c', '#0b6b8f'],
    dark: true,
    border: '#0f5c9c',
    label: '#c6ecff',
    button: ['#ffffff', '#0b3b6f'],
  },
  popular: {
    stops: ['#eef2fb', '#ffffff', '#fdf1de'],
    border: '#cfd9ea',
    label: '#1a4f96',
    button: ['#1e5caf', '#ffffff'],
  },
  fakeJobs: {
    stops: ['#ffe4e1', '#fffaf8', '#ffecd2'],
    border: '#f3c3bb',
    label: '#991b1b',
    button: ['#b42318', '#ffffff'],
  },
  channel: {
    stops: ['#04362c', '#075e54', '#0c6b5f'],
    dark: true,
    border: '#075e54',
    label: '#b7f7cf',
    button: ['#25d366', '#04291d'],
  },
  hiring: {
    stops: ['#ffeccc', '#fffaf1', '#dfe9f8'],
    border: '#efcf9c',
    label: '#8a4304',
    button: ['#133d7a', '#ffffff'],
  },
  pay: {
    stops: ['#d3f5df', '#f7fef9', '#e9f8cf'],
    border: '#a8dfbc',
    label: '#166534',
    button: ['#15803d', '#ffffff'],
  },
  walkIns: {
    stops: ['#ffe6cf', '#fffaf4', '#ffe0e6'],
    border: '#f5c79f',
    label: '#9a3412',
    button: ['#c2410c', '#ffffff'],
  },
  workMode: {
    stops: ['#cff3f2', '#f6fefe', '#dcebff'],
    border: '#9fdcdc',
    label: '#155e75',
    button: ['#0e7490', '#ffffff'],
  },
  interview: {
    stops: ['#fff0b8', '#fffdf3', '#ffe3c4'],
    border: '#ecd27a',
    label: '#854d0e',
    button: ['#92400e', '#ffffff'],
  },
  anonymous: {
    stops: ['#1c1538', '#3b2a78', '#4b3a9e'],
    dark: true,
    border: '#3b2a78',
    label: '#ddd2ff',
    button: ['#ffffff', '#2e2163'],
  },
  feedback: {
    stops: ['#ffe1ec', '#fff9fb', '#efe4ff'],
    border: '#f0bcd2',
    label: '#9d174d',
    button: ['#9d174d', '#ffffff'],
  },
} as const satisfies Record<string, CardLook>;

export type CardName = keyof typeof CARD_LOOKS;

/** The words on a card, besides its small label: its heading, then the rest */
export const CARD_WORDS = {
  light: ['#0f172a', '#334155'],
  dark: ['#ffffff', '#e2e8f0'],
} as const;

/** A card's look, as its style */
export const cardStyle = (name: CardName) => {
  const { stops, border } = CARD_LOOKS[name];
  return {
    borderColor: border,
    backgroundColor: stops[1],
    backgroundImage: `linear-gradient(135deg, ${stops[0]}, ${stops[1]} 55%, ${stops[2]})`,
  };
};
