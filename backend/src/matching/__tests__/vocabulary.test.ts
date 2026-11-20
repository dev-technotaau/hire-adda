import { roleSearchText } from '../vocabulary';

// "Searches for you" on the job search (20 Nov 2026): a profile's roles and
// headline as search words, never a sentence or a degree
describe('roleSearchText', () => {
  it.each([
    ['Frontend Developer (1+ year experience)', 'Frontend Developer'],
    ['Aspiring Data Analyst | SQL, Excel', 'Data Analyst'],
    ['React Developer with 2 years experience', 'React Developer'],
    ['Software Engineer 3+ years', 'Software Engineer'],
    ['Data Analyst - Fresher', 'Data Analyst'],
    ['Head of Marketing at Infosys', 'Head of Marketing'],
    ['UI/UX Designer', 'UI/UX Designer'],
    ['3D Artist', '3D Artist'],
    ['Java Developer, Spring Boot, Microservices', 'Java Developer'],
    ['  Sales Executive  ', 'Sales Executive'],
  ])('%s → %s', (text, expected) => {
    expect(roleSearchText(text)).toBe(expected);
  });

  it.each([
    ['Fresher'],
    ['Looking for a job in IT'],
    ['B.Tech graduate'],
    ['Final year student'],
    ['MBA Finance'],
    ['Passionate about building scalable systems for millions of users daily'],
    [''],
    [null],
  ])('no search from %p', (text) => {
    expect(roleSearchText(text)).toBe('');
  });
});
