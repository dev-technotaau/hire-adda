/**
 * Roles listed together on one careers page (19 Nov 2026): a heading naming a
 * role and lines about the job under it. A page of services with the same
 * kind of headings is no page of roles.
 */
import { roleStillListed, rolesOnPage } from '../job-roles-inline';

const URL_ = 'https://www.lexellence.in/career';

/** As Lexellence's careers page (Wix) lays its roles out */
const ROLES = `<html><head><title>Career | Lexellence</title></head><body>
  <header><nav><a href="/">Home</a><a href="/career">Career</a></nav></header>
  <main>
    <h1>CAREER</h1>
    <h2>Open Positions</h2>
    <div><h2>Account Executive</h2></div>
    <div><p>Qualification : B.com/ Mcom/ CA Inter</p><p>Experience : Fresher / 2 to 4 years</p>
      <p>Location: Ahmedabad</p></div>
    <div><h2>Audit Officer</h2></div>
    <div><p>Qualification : CA Inter / B.com / M.com</p><p>Experience : Fresher / 4 to 5 years</p></div>
    <h5>Apply For Position</h5>
    <form><input type="text" name="name"><input type="file" name="cv"><button>Submit</button></form>
  </main>
  <footer>© Lexellence</footer>
</body></html>`;

/** A services page laid out the same way (no job in it) */
const SERVICES = `<html><body><main>
  <h2>Choose Your Trade Category</h2>
  ${['Electrician', 'Plumbing Technician', 'Security Guard', 'Driver', 'Cook', 'Carpenter']
    .map(
      (t) =>
        `<h3>${t}</h3><p>Panel upgrades, repairs and installation for homes. Call us for a quote.</p>`
    )
    .join('')}
  <form><input type="text"><button>Request a call</button></form>
</main></body></html>`;

describe('rolesOnPage', () => {
  it('reads each role a page lists, with what it says under it', () => {
    const roles = rolesOnPage(ROLES, URL_);
    expect(roles.map((r) => [r.title, r.url])).toEqual([
      ['Account Executive', `${URL_}#account-executive`],
      ['Audit Officer', `${URL_}#audit-officer`],
    ]);
    expect(roles[0]).toMatchObject({
      '@type': 'JobPosting',
      experienceRequirements: 'Fresher / 2 to 4 years',
      jobLocation: { address: { addressLocality: 'Ahmedabad' } },
    });
    expect(String(roles[0]!.description)).toContain('Qualification : B.com/ Mcom/ CA Inter');
    expect(String(roles[0]!.description)).not.toContain('Audit Officer');
  });

  it('reads no roles from a page of services', () => {
    expect(rolesOnPage(SERVICES, 'https://example.com/careers')).toEqual([]);
  });

  it('needs a way to apply', () => {
    expect(rolesOnPage(ROLES.replace(/<form>[\s\S]*?<\/form>/, ''), URL_)).toEqual([]);
  });
});

describe('roleStillListed', () => {
  it('says whether the page still lists the role its anchor names', () => {
    expect(roleStillListed(ROLES, `${URL_}#audit-officer`)).toBe(true);
    expect(roleStillListed(ROLES, `${URL_}#tax-manager`)).toBe(false);
    expect(roleStillListed(ROLES, URL_)).toBeNull();
    expect(
      roleStillListed('<html><body>Careers</body></html>', `${URL_}#audit-officer`)
    ).toBeNull();
  });
});
