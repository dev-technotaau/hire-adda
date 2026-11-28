/**
 * The job card's note on a job's level against the candidate's (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md E1, F1).
 */
import { render, screen } from '@testing-library/react';
import StageFitNote, { levelFit } from '../StageFitNote';

describe('StageFitNote', () => {
  it('says a job asks far more than an experienced candidate has', () => {
    render(
      <StageFitNote
        job={{ experienceMin: 8, experienceMax: 12 }}
        candidate={{ years: 4, fresher: false }}
      />,
    );
    expect(screen.getByText('Asks 8+ years; you have 4 years')).toBeInTheDocument();
  });

  it('tells a fresher a job asks for experience', () => {
    render(
      <StageFitNote
        job={{ experienceMin: 2, experienceMax: 4 }}
        candidate={{ years: 0, fresher: true }}
      />,
    );
    expect(screen.getByText('Asks 2+ years')).toBeInTheDocument();
  });

  it('says a job is below an experienced candidate’s level', () => {
    render(
      <StageFitNote
        job={{ experienceMin: 0, experienceMax: 2 }}
        candidate={{ years: 7, fresher: false }}
      />,
    );
    expect(screen.getByText(/Below your level/)).toBeInTheDocument();
  });

  it('says nothing when the job fits, or its experience is unknown', () => {
    const { container } = render(
      <>
        <StageFitNote
          job={{ experienceMin: 3, experienceMax: 6 }}
          candidate={{ years: 4, fresher: false }}
        />
        <StageFitNote
          job={{ experienceMin: 0, experienceMax: null, experienceKnown: false }}
          candidate={{ years: 9, fresher: false }}
        />
      </>,
    );
    expect(container).toBeEmptyDOMElement();
    expect(levelFit({ experienceMin: 5, experienceMax: 8 }, 4)).toBe('FITS');
  });
});
