/**
 * Reading a logo off an employer's website (ingest/companies/website-logo.ts). The markup follows
 * what real home pages did when this was built, Nov 2026, including the pages that fooled the
 * first version: a link to docs.unity.com, Medtronic's chevrons on `href="#"`, Vikram Solar's
 * `/esop` and sister foundation, Illumina's promo cards, Galderma's `<body class="has-header-...">`.
 */
import {
  afterCareersLogo,
  careersLogoOf,
  largestIconFrame,
  logoCandidatesFrom,
  lookOnWhite,
  pageNamesOf,
  siteBelongsTo,
} from '../website-logo';

const page = (body: string, head = '', bodyAttrs = '') =>
  `<!doctype html><html><head>${head}</head><body ${bodyAttrs}>${body}</body></html>`;

const pictured = (html: string, company: string, url = 'https://www.acme.com/') =>
  logoCandidatesFrom(html, url, company).filter((c) => c.how !== 'default-icon');

describe('siteBelongsTo', () => {
  it.each([
    ['Intel', 'https://www.intel.com/'],
    ['Hoffmann-La Roche', 'https://www.roche.com/'],
    ['Arctic Wolf Networks', 'https://arcticwolf.com'],
    ['London Stock Exchange Group', 'https://www.lseg.com'],
    ['The Bank of New York Mellon', 'https://bny.com'],
    ['Bristol Myers Squibb', 'https://bms.com'],
    ['Commonwealth Bank', 'https://www.commbank.com.au/'],
    ['F5', 'https://f5.com'],
    ['GE Healthcare', 'https://www.gehealthcare.com'],
    ['Weir Group', 'https://global.weir'],
    ['Kotak Mahindra Bank', 'https://kotak.bank.in'],
    ['Tiger Analytics Inc.', 'https://www.tigeranalytics.com/'],
  ])('%s on %s', (name, url) => {
    expect(siteBelongsTo(name, url)).toBe(true);
  });

  it('says no to a domain that is someone else’s', () => {
    expect(siteBelongsTo('Splunk', 'https://www.cisco.com/', ['Cisco'])).toBe(false);
    expect(siteBelongsTo('Ajaib', 'https://apply.workable.com/', ['Workable'])).toBe(false);
  });

  it('takes the page’s own name when the domain says nothing', () => {
    expect(siteBelongsTo('Alphabet', 'https://abc.xyz/', ['Alphabet Inc.'])).toBe(true);
  });

  it('reads the names a page gives itself', () => {
    const html = page(
      '',
      `<title>Home | Acme</title><meta property="og:site_name" content="Acme Corp">
       <script type="application/ld+json">{"@type":"Organization","name":"Acme Corporation"}</script>`
    );
    expect(pageNamesOf(html)).toEqual(['Home | Acme', 'Acme Corp', 'Acme Corporation']);
  });
});

describe('logoCandidatesFrom', () => {
  it('puts what the site declares for search engines first, in any of its shapes', () => {
    const html = page(
      '<header><a href="/"><img src="/header.svg" alt="Acme logo"></a></header>',
      `<script type="application/ld+json">{"@graph":[
         {"@type":"Organization","logo":{"@id":"https://www.acme.com/#logo"}},
         {"@type":"ImageObject","@id":"https://www.acme.com/#logo","url":"/declared.png"}
       ]}</script>`
    );
    const first = pictured(html, 'Acme');
    expect(first[0]).toEqual({ how: 'structured-data', url: 'https://www.acme.com/declared.png' });
    expect(first[1]).toEqual({ how: 'page-logo', url: 'https://www.acme.com/header.svg' });
  });

  it('takes a publisher’s logo and microdata too', () => {
    const html = page(
      '<img itemprop="logo" src="/micro.png">',
      `<script type="application/ld+json">{"@type":"WebSite","publisher":{"logo":"/pub.png"}}</script>`
    );
    expect(
      pictured(html, 'Acme')
        .filter((c) => c.how === 'structured-data')
        .map((c) => c.url)
    ).toEqual(['https://www.acme.com/pub.png', 'https://www.acme.com/micro.png']);
  });

  it('finds the header logo that links home, under a language’s root as well', () => {
    const html = page('<nav><a href="/in-en/"><img src="/x.svg" class="brand"></a></nav>');
    expect(pictured(html, 'Acme', 'https://www.acme.com/in-en/')[0]).toEqual({
      how: 'page-logo',
      url: 'https://www.acme.com/x.svg',
    });
  });

  it('prefers a lazy image’s real address to its placeholder', () => {
    const html = page(
      `<header><a href="/"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/real-logo.png"></a></header>`
    );
    expect(pictured(html, 'Acme')[0].url).toBe('https://www.acme.com/real-logo.png');
  });

  it('does not take a link to another part of the company for a link home', () => {
    const html = page(
      `<nav>
         <a href="https://docs.acme.com"><svg viewBox="0 0 256 256" width="1rem"><path d="M0 0"/></svg></a>
         <a href="https://learn.acme.com/"><img src="/learn.png"></a>
       </nav>`
    );
    expect(pictured(html, 'Acme')).toEqual([]);
  });

  it('does not take # or a two-word path for a link home', () => {
    const html = page(
      `<nav>
         <a href="#"><span class="shape-chevron"><svg viewBox="0 0 7.6 11.9"><path d="M1 0"/></svg></span></a>
         <a href="/esop"><img src="/news-arw.svg"></a>
       </nav>`
    );
    expect(pictured(html, 'Acme')).toEqual([]);
  });

  it('does not treat a whole page as a header because of a class on <body>', () => {
    const html = page(
      `<div><a href="/our-brands"><img src="/styles/brand_logo/nemo.png" alt="Nemo"></a></div>`,
      '',
      'class="has-header-background path-frontpage"'
    );
    expect(pictured(html, 'Galderma')).toEqual([]);
  });

  it('does not take a promo picture for a logo because it names the company', () => {
    const html = page(
      `<nav class="global-nav__menu"><a href="/products/x.html">
         <img class="promo-card" src="/nav-kits.jpg" alt="Acme 5-base solution"></a></nav>`
    );
    expect(pictured(html, 'Acme')).toEqual([]);
  });

  it('leaves out social icons, flags and the like, even on the company’s own host', () => {
    const html = page(
      `<header>
         <a href="/"><img src="/general-mills-facebook.svg"></a>
         <a href="/"><img src="/images/flag-india.png"></a>
         <a href="/"><img src="/search.svg" alt="Search General Mills"></a>
       </header>`
    );
    expect(pictured(html, 'General Mills')).toEqual([]);
  });

  it('leaves out customers’ logos', () => {
    const html = page(
      `<section class="customers"><img src="/c/globex.svg" alt="Globex logo">
       <img src="/c/initech-logo.svg" alt="Our client Initech"></section>`
    );
    expect(pictured(html, 'Acme')).toEqual([]);
  });

  it('does not hold the company’s own name against it', () => {
    const html = page(`<header><a href="/"><img src="/hero-logo.svg" alt="Hero"></a></header>`);
    expect(pictured(html, 'Hero MotoCorp')[0].url).toBe('https://www.acme.com/hero-logo.svg');
  });

  it('leaves a sister brand’s logo until after the icons, when the site’s own links home', () => {
    const html = page(
      `<nav class="navbar">
         <a class="navbar-brand" href="https://www.acme.com"><img src="/own-logo.png" alt="Acme Logo"></a>
         <a class="nav-link" href="https://www.acmefoundation.org/"><img src="/f-logo.png" alt="Acme Foundation Logo"></a>
       </nav>`,
      '<link rel="apple-touch-icon" sizes="180x180" href="/touch.png"><link rel="icon" sizes="32x32" href="/small.png">'
    );
    expect(pictured(html, 'Acme')).toEqual([
      { how: 'page-logo', url: 'https://www.acme.com/own-logo.png' },
      { how: 'touch-icon', url: 'https://www.acme.com/touch.png' },
      { how: 'other-logo', url: 'https://www.acme.com/f-logo.png' },
      { how: 'site-icon', url: 'https://www.acme.com/small.png' },
    ]);
  });

  it('takes the first picture in a header that says logo, when nothing links home', () => {
    const html = page(
      `<header class="site-header"><img src="/first-logo.svg"><img src="/second-logo.svg"></header>`
    );
    expect(pictured(html, 'Acme').map((c) => c.url)).toEqual([
      'https://www.acme.com/first-logo.svg',
    ]);
  });

  it('ignores a card’s heading', () => {
    const html = page(`<div class="card-header"><img src="/globex-logo.svg"></div>`);
    expect(pictured(html, 'Acme')).toEqual([]);
  });

  it('brings an inline SVG logo out, able to stand alone', () => {
    const html = page(
      `<header><a href="/" class="logo"><svg viewBox="0 0 120 40" class="mark"><path d="M0 0h10v10z"/></svg></a></header>`
    );
    const [logo] = pictured(html, 'Acme');
    expect(logo.how).toBe('page-logo');
    expect(logo.url).toBe('https://www.acme.com/');
    const svg = logo.bytes?.toString('utf8') ?? '';
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox="0 0 120 40"');
  });

  it('skips an inline SVG that only points at a symbol elsewhere on the page', () => {
    const html = page(
      `<svg style="display:none"><symbol id="m"><path d="M0 0"/></symbol></svg>
       <header><a href="/" class="logo"><svg><use href="#m"/></svg></a></header>`
    );
    expect(pictured(html, 'Acme')).toEqual([]);
  });

  it('skips an icon-sized drawing, unless it says it is the logo', () => {
    const icon = `<header><a href="/"><svg viewBox="0 0 24 24"><path d="M0 0"/></svg></a></header>`;
    expect(pictured(page(icon), 'Acme')).toEqual([]);
    const logo = `<header><a href="/" aria-label="Acme logo"><svg viewBox="0 0 24 24"><path d="M0 0"/></svg></a></header>`;
    expect(pictured(page(logo), 'Acme')).toHaveLength(1);
  });

  it('reads a logo written into the page as a data: image', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>';
    const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    const html = page(`<header><a href="/"><img src="${src}" alt="Acme"></a></header>`);
    expect(pictured(html, 'Acme')[0].bytes?.toString('utf8')).toBe(svg);
  });

  it('counts a share image only when its address says it is the logo', () => {
    expect(
      pictured(page('', '<meta property="og:image" content="/img/acme-logo.png">'), 'Acme')[0]
    ).toEqual({ how: 'page-logo', url: 'https://www.acme.com/img/acme-logo.png' });
    expect(
      pictured(page('', '<meta property="og:image" content="/img/banner.jpg">'), 'Acme')
    ).toEqual([]);
  });

  it('puts icons biggest first, then the usual addresses', () => {
    const html = page(
      '',
      `<link rel="icon" href="/fav-16.png" sizes="16x16">
       <link rel="apple-touch-icon" href="/apple.png">
       <link rel="icon" type="image/svg+xml" href="/icon.svg">
       <meta name="msapplication-TileImage" content="/tile-144x144.png">`
    );
    expect(logoCandidatesFrom(html, 'https://www.acme.com/', 'Acme').map((c) => c.url)).toEqual([
      'https://www.acme.com/icon.svg',
      'https://www.acme.com/apple.png',
      'https://www.acme.com/tile-144x144.png',
      'https://www.acme.com/fav-16.png',
      'https://www.acme.com/apple-touch-icon.png',
      'https://www.acme.com/favicon.ico',
    ]);
  });

  it('honours <base href>', () => {
    const html = page(
      '<header><a href="/"><img src="logo.png"></a></header>',
      '<base href="https://www.acme.com/en/">'
    );
    expect(pictured(html, 'Acme')[0].url).toBe('https://www.acme.com/en/logo.png');
  });

  it('marks what comes after the careers site’s own logo', () => {
    const ranks = logoCandidatesFrom(
      page(
        '<header><a href="/"><img src="/logo.svg"></a></header><img src="/acme-other-logo.png">',
        '<link rel="apple-touch-icon" href="/touch.png">'
      ),
      'https://www.acme.com/',
      'Acme'
    ).map((c) => [c.how, afterCareersLogo(c)]);
    expect(ranks).toEqual([
      ['page-logo', false],
      ['touch-icon', true],
      ['other-logo', true],
      ['default-icon', true],
      ['default-icon', true],
    ]);
  });
});

describe('careersLogoOf', () => {
  const og = (url: string) => page('', `<meta property="og:image" content="${url}">`);
  const job = 'https://hitachi.wd1.myworkdayjobs.com/hitachi/job/Chennai/Sales_R1';

  it('takes the logo a Workday job page names', () => {
    expect(careersLogoOf(og('https://cigna.wd5.myworkdayjobs.com/cc/assets/logo'), job)).toBe(
      'https://cigna.wd5.myworkdayjobs.com/cc/assets/logo'
    );
  });

  it('mends the address some Workday sites write with the site’s name for a host', () => {
    expect(careersLogoOf(og('https://hitachi/assets/logo'), job)).toBe(
      'https://hitachi.wd1.myworkdayjobs.com/hitachi/assets/logo'
    );
  });

  it('turns down a share image that does not say it is a logo', () => {
    expect(
      careersLogoOf(og('https://www.workable.com/assets/facebook-preview.png'), job)
    ).toBeNull();
    expect(careersLogoOf(og('https://about.acme.com/og-image.jpg'), job)).toBeNull();
  });

  it('turns down the platform’s own logo', () => {
    expect(careersLogoOf(og('https://cdn.example.com/logos/greenhouse-logo.png'), job)).toBeNull();
  });

  it('has nothing to say about a page without one', () => {
    expect(careersLogoOf(page(''), job)).toBeNull();
  });
});

describe('lookOnWhite', () => {
  /** Draw 40×40 RGBA from a function of x, y. */
  const draw = (pixel: (x: number, y: number) => [number, number, number, number]) => {
    const data = new Uint8Array(40 * 40 * 4);
    for (let y = 0; y < 40; y++) {
      for (let x = 0; x < 40; x++) data.set(pixel(x, y), (y * 40 + x) * 4);
    }
    return data;
  };
  const CLEAR: [number, number, number, number] = [0, 0, 0, 0];
  const WHITE: [number, number, number, number] = [255, 255, 255, 255];
  const RED: [number, number, number, number] = [220, 20, 20, 255];
  const inBox = (x: number, y: number, a: number, b: number) => x >= a && x < b && y >= a && y < b;

  it('passes a dark logo on transparency', () => {
    expect(
      lookOnWhite(
        draw((x, y) => (inBox(x, y, 10, 30) ? RED : CLEAR)),
        40,
        40
      )
    ).toBe('ok');
  });

  it('passes a picture with a solid background', () => {
    expect(
      lookOnWhite(
        draw((x, y) => (inBox(x, y, 10, 30) ? RED : WHITE)),
        40,
        40
      )
    ).toBe('ok');
  });

  it('passes white inside a coloured shape', () => {
    const pixel = (x: number, y: number) =>
      inBox(x, y, 15, 25) ? WHITE : inBox(x, y, 5, 35) ? RED : CLEAR;
    expect(lookOnWhite(draw(pixel), 40, 40)).toBe('ok');
  });

  it('calls a white logo on transparency light', () => {
    expect(
      lookOnWhite(
        draw((x, y) => (inBox(x, y, 10, 30) ? WHITE : CLEAR)),
        40,
        40
      )
    ).toBe('light');
  });

  it('calls a coloured fragment with a white name light', () => {
    const pixel = (x: number, y: number) =>
      inBox(x, y, 2, 8) ? RED : y >= 12 && y < 16 && x >= 2 && x < 38 ? WHITE : CLEAR;
    expect(lookOnWhite(draw(pixel), 40, 40)).toBe('light');
  });

  it('calls an empty picture or one flat colour blank', () => {
    expect(
      lookOnWhite(
        draw(() => CLEAR),
        40,
        40
      )
    ).toBe('blank');
    expect(
      lookOnWhite(
        draw(() => WHITE),
        40,
        40
      )
    ).toBe('blank');
    expect(
      lookOnWhite(
        draw(() => RED),
        40,
        40
      )
    ).toBe('blank');
  });
});

describe('largestIconFrame', () => {
  const icon = (frames: Array<{ width: number; bytes: Buffer }>) => {
    const header = Buffer.alloc(6 + frames.length * 16);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(frames.length, 4);
    let offset = header.length;
    frames.forEach((f, i) => {
      const at = 6 + i * 16;
      header[at] = f.width === 256 ? 0 : f.width;
      header[at + 1] = f.width === 256 ? 0 : f.width;
      header.writeUInt32LE(f.bytes.length, at + 8);
      header.writeUInt32LE(offset, at + 12);
      offset += f.bytes.length;
    });
    return Buffer.concat([header, ...frames.map((f) => f.bytes)]);
  };
  const png = Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG'), Buffer.alloc(40, 1)]);
  const bmp = Buffer.alloc(60, 7);

  it('leaves other files alone', () => {
    expect(largestIconFrame(png)).toBeNull();
    expect(largestIconFrame(Buffer.from('<svg></svg>'))).toBeNull();
  });

  it('brings the biggest picture out as a PNG, when it is one', () => {
    const frame = largestIconFrame(
      icon([
        { width: 16, bytes: bmp },
        { width: 256, bytes: png },
        { width: 48, bytes: bmp },
      ])
    );
    expect(frame?.kind).toBe('png');
    expect(frame?.width).toBe(256);
    expect(frame?.bytes.equals(png)).toBe(true);
  });

  it('wraps a bitmap as a one-picture icon file', () => {
    const frame = largestIconFrame(
      icon([
        { width: 16, bytes: Buffer.alloc(10, 3) },
        { width: 48, bytes: bmp },
      ])
    );
    expect(frame?.kind).toBe('ico');
    expect(frame?.width).toBe(48);
    const out = frame?.bytes as Buffer;
    expect(out.readUInt16LE(4)).toBe(1);
    expect(out[6]).toBe(48);
    expect(out.readUInt32LE(14)).toBe(bmp.length);
    expect(out.readUInt32LE(18)).toBe(22);
    expect(out.subarray(22).equals(bmp)).toBe(true);
  });

  it('refuses a directory that runs past the file', () => {
    const broken = Buffer.alloc(22);
    broken.writeUInt16LE(1, 2);
    broken.writeUInt16LE(5, 4);
    expect(largestIconFrame(broken)).toBeNull();
  });
});
