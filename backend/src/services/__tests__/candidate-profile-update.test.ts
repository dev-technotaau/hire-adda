/**
 * The super admin's candidate edit (9 Nov 2026): the API's names and values
 * become the profile's columns and values, so the edit reaches Prisma in a
 * form it takes (it used to fail on expectedSalary and noticePeriod).
 */
import { candidateProfileUpdate } from '../candidate-profile-update';

describe('candidateProfileUpdate', () => {
  it('maps the API names onto the columns', () => {
    expect(
      candidateProfileUpdate({
        expectedSalary: 1200000,
        currentSalary: 900000,
        phoneNumber: '+919800000000',
        industry: 'Fintech',
        travelWillingness: 40,
        workPermit: 'Not needed',
        isPwD: false,
        headline: 'Data analyst',
      })
    ).toEqual({
      expectedSalaryMin: 1200000,
      currSalary: 900000,
      phone: '+919800000000',
      currentIndustry: 'Fintech',
      travelWillingnessPercent: 40,
      workPermitStatus: 'Not needed',
      isPhysicallyChallenged: false,
      headline: 'Data analyst',
    });
  });

  it('turns a notice period in days into the profile choice', () => {
    expect(candidateProfileUpdate({ noticePeriod: 0 })).toEqual({ noticePeriod: 'IMMEDIATE' });
    expect(candidateProfileUpdate({ noticePeriod: 30 })).toEqual({ noticePeriod: 'THIRTY_DAYS' });
    expect(candidateProfileUpdate({ noticePeriod: 45 })).toEqual({ noticePeriod: 'SIXTY_DAYS' });
    expect(candidateProfileUpdate({ noticePeriod: 120 })).toEqual({
      noticePeriod: 'MORE_THAN_NINETY_DAYS',
    });
  });

  it('reads open to work, dates and choices', () => {
    const update = candidateProfileUpdate({
      openToWork: true,
      dateOfBirth: '1997-02-04',
      gender: 'female',
      preferredJobTypes: ['full_time', 'CONTRACT'],
      availabilityDate: '',
    }) as Record<string, unknown>;
    expect(update.openToWork).toBe('OPEN_TO_OFFERS');
    expect(update.dob).toEqual(new Date('1997-02-04'));
    expect(update.gender).toBe('FEMALE');
    expect(update.preferredJobType).toEqual(['FULL_TIME', 'CONTRACT']);
    expect(update.dateOfAvailability).toBeNull();
  });

  it('lets a column name win over its alias', () => {
    expect(candidateProfileUpdate({ expectedSalary: 1, expectedSalaryMin: 2 })).toEqual({
      expectedSalaryMin: 2,
    });
  });

  it('refuses a value the profile cannot hold, naming the field', () => {
    expect(() => candidateProfileUpdate({ gender: 'ROBOT' })).toThrow(/gender/);
    expect(() => candidateProfileUpdate({ dateOfBirth: 'yesterday' })).toThrow(/dateOfBirth/);
    expect(() => candidateProfileUpdate({ preferredWorkModes: ['MOON'] })).toThrow(
      /preferredWorkModes/
    );
  });
});
