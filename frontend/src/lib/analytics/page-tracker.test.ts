/**
 * The page tracker's helpers (visitor analytics, 16 Nov 2026): what a click
 * was on and where it sat, the words kept (never a number or an email), and
 * a script error's message without addresses, numbers or emails.
 */
import { labelOf } from './element-label';
import { cleanErrorMessage, describeElement, placeOf } from './page-tracker';
import { normaliseTag } from '@/components/super-admin/visits/tags';

function el(html: string): Element {
  document.body.innerHTML = html;
  return document.body.querySelector('[data-target]') as Element;
}

describe('labelOf', () => {
  it('prefers the element’s own label, then its words', () => {
    expect(
      labelOf(el('<a data-target data-track-label="Hero sign-up" href="/auth/register">Go</a>')),
    ).toBe('Hero sign-up');
    expect(labelOf(el('<button data-target>  Post a   job </button>'))).toBe('Post a job');
  });

  it('keeps the words of different parts apart, and a sentence whole', () => {
    expect(
      labelOf(
        el(
          '<a data-target href="/community"><span>Community Feed<b>New</b></span><span>New jobs and news</span></a>',
        ),
      ),
    ).toBe('Community Feed New New jobs and news');
    const button = el('<button data-target></button>');
    // As React writes "{count} jobs": two pieces of one text
    button.append(document.createTextNode('12'), document.createTextNode(' jobs'));
    expect(labelOf(button)).toBe('12 jobs');
  });

  it('keeps no number to call and no email', () => {
    expect(labelOf(el('<a data-target href="tel:1">Call 98765 43210</a>'))).toBeUndefined();
    expect(labelOf(el('<a data-target href="#">write to hr@example.com</a>'))).toBeUndefined();
  });
});

describe('placeOf', () => {
  it('names the landmark, or the marked area', () => {
    expect(placeOf(el('<header><a data-target href="/">x</a></header>'))).toBe('header');
    expect(
      placeOf(
        el('<section data-track-area="pricing_table"><a data-target href="/">x</a></section>'),
      ),
    ).toBe('pricing_table');
    expect(placeOf(el('<div><a data-target href="/">x</a></div>'))).toBe('page');
  });
});

describe('describeElement', () => {
  it('names the element by its kind and markers, with a link’s page', () => {
    expect(
      describeElement(
        el('<a data-target data-track-cta="hero_signup" href="/auth/register?x=1">Join</a>'),
        false,
      ),
    ).toBe('a[cta=hero_signup][href=/auth/register]');
    expect(describeElement(el('<button data-target id="apply">Apply</button>'), false)).toBe(
      'button#apply',
    );
  });

  it('knows a form field by its label’s words, as before its id was its own', () => {
    expect(
      describeElement(
        el('<input data-target id="first-name-ra" data-field="first-name" type="text">'),
        false,
      ),
    ).toBe('input#first-name[type=text]');
  });

  it('drops ids the page made up, and links in the signed-in areas', () => {
    expect(describeElement(el('<button data-target id="radix-:r1:">x</button>'), false)).toBe(
      'button',
    );
    // React's ids can have no digit in them
    expect(describeElement(el('<h2 data-target id="modal-title-_r_a_">x</h2>'), false)).toBe('h2');
    expect(describeElement(el('<a data-target href="/employer/candidates/123">x</a>'), true)).toBe(
      'a',
    );
  });
});

describe('cleanErrorMessage', () => {
  it('keeps the words, not the addresses, numbers or emails', () => {
    expect(
      cleanErrorMessage(
        'Failed to fetch https://api.hireadda.in/v1/jobs?token=abc for 9876543210 a@b.co',
      ),
    ).toBe('Failed to fetch api.hireadda.in/v1/jobs for # (email)');
  });
});

describe('campaign tags', () => {
  it('are written as the API writes them', () => {
    expect(normaliseTag('  Diwali Hiring 2026! ')).toBe('diwali-hiring-2026');
  });
});
