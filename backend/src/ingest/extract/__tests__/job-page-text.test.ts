/**
 * A job read from its page's own content (owner decision, 19 Nov 2026), for
 * job pages with no JobPosting markup: careful by construction.
 */
import { jobFromPageText } from '../job-page-text';

const URL_ = 'https://www.acme.in/careers/sales-officer-mumbai';

const page = (body: string, head = '<title>Sales Officer | Acme Paints</title>') =>
  `<html><head>${head}</head><body>
    <header><nav><a href="/">Home</a><a href="/careers">Careers</a></nav></header>
    ${body}
    <footer>© Acme Paints. <a href="/privacy">Privacy</a></footer>
  </body></html>`;

const DESCRIPTION = `
  <div class="job-description">
    <p>Job Location: Mumbai, Maharashtra</p>
    <p>Experience: 2-4 years in paint or building-material sales</p>
    <h3>Responsibilities</h3>
    <ul>
      <li>Grow dealer sales across the western suburbs and meet monthly targets.</li>
      <li>Visit dealers and contractors, take orders and follow up on collections.</li>
      <li>Report market intelligence on competitor pricing and new launches.</li>
    </ul>
    <h3>Qualifications</h3>
    <ul><li>Graduate in any discipline; an MBA in marketing is a plus.</li>
    <li>Two-wheeler and a valid licence. This is a full-time role.</li></ul>
  </div>`;

describe('jobFromPageText', () => {
  it('reads an open role: title, description, place, experience, type', () => {
    const { posting, closed } = jobFromPageText(
      page(
        `<main><h1>Sales Officer</h1>${DESCRIPTION}<a class="btn" href="/apply?id=12">Apply now</a></main>`
      ),
      URL_
    );
    expect(closed).toBe(false);
    expect(posting).toMatchObject({
      '@type': 'JobPosting',
      title: 'Sales Officer',
      url: URL_,
      jobLocation: { address: { addressLocality: 'Mumbai, Maharashtra' } },
      experienceRequirements: '2-4 years in paint or building-material sales',
      employmentType: 'full-time',
    });
    expect(String(posting!.description)).toContain('Grow dealer sales');
    expect(String(posting!.description)).not.toContain('Privacy');
  });

  it('takes the title from the page title when the page has no heading', () => {
    const { posting } = jobFromPageText(
      page(`<div>${DESCRIPTION}<a href="mailto:hr@acme.in">Send your CV</a></div>`),
      URL_
    );
    expect(posting?.title).toBe('Sales Officer');
  });

  it('finds the role in any part of the page title, never the firm’s name (K G Somani)', () => {
    const { posting } = jobFromPageText(
      page(
        `<div><h2>Senior Audit Associate</h2>${DESCRIPTION}<a href="mailto:hr@kgs.in">Apply</a></div>`,
        '<title>K G Somani &amp; Co LLP | Job Openings : Senior Audit Associate</title>'
      ),
      URL_
    );
    expect(posting?.title).toBe('Senior Audit Associate');
  });

  it('reads a page that says the role is closed as gone', () => {
    const { posting, closed } = jobFromPageText(
      page(
        `<main><h1>Sales Officer</h1><p>This position has been filled.</p>${DESCRIPTION}</main>`
      ),
      URL_
    );
    expect(posting).toBeNull();
    expect(closed).toBe(true);
  });

  it("never reads a script's or a hidden template's closed notice as the page's", () => {
    const { posting, closed } = jobFromPageText(
      page(
        `<main><h1>Sales Officer</h1>${DESCRIPTION}<button>Apply</button>
         <template id="closed"><p>This job is no longer available.</p></template>
         <div hidden>Applications are closed</div>
         <script>var closedText = "This job is no longer available";</script></main>`
      ),
      URL_
    );
    expect(closed).toBe(false);
    expect(posting?.title).toBe('Sales Officer');
  });

  it("reads no job from a careers site's other pages", () => {
    const life = jobFromPageText(
      page(
        `<main><h1>Life at Acme</h1><p>${'We grow together, learn every day and celebrate our people. '.repeat(10)}</p><a href="/careers/openings">Apply now</a></main>`,
        '<title>Life at Acme | Careers</title>'
      ),
      'https://www.acme.in/careers/life-at-acme'
    );
    expect(life.posting).toBeNull();
    const listing = jobFromPageText(
      page(
        `<main><h1>Current Openings</h1>${DESCRIPTION}<a href="/apply">Apply</a></main>`,
        '<title>Current Openings</title>'
      ),
      'https://www.acme.in/careers/'
    );
    expect(listing.posting).toBeNull();
  });

  it('needs a way to apply, and a description that talks about the job', () => {
    expect(
      jobFromPageText(page(`<main><h1>Sales Officer</h1>${DESCRIPTION}</main>`), URL_).posting
    ).toBeNull();
    expect(
      jobFromPageText(
        page(
          `<main><h1>Sales Officer</h1><p>${'Acme Paints has been colouring homes since 1952. '.repeat(10)}</p><button>Apply</button></main>`
        ),
        URL_
      ).posting
    ).toBeNull();
  });
});
