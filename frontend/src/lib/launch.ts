/**
 * The launch bar above the public header (components/launch/LaunchBar.tsx, 25
 * Dec 2026): it counts down to the official launch, turns into "Hire Adda is
 * live!" by itself, and goes at the end of January. The winter that the public
 * and sign-in pages wear goes with it (components/launch/Winter.tsx).
 *
 * To take it all out for good, delete this file, components/launch,
 * public/icons/logo-winter*.svg and public/images/og-l*.jpg, and the lines that
 * name them: `git grep -l "components/launch\|lib/launch\|launch-bar\|logo-winter\|data-still-season"`.
 * The logo stays as it is: `SeasonLogo` is then just `Logo`. So does the robot
 * (components/mascot), without `winter`.
 */

/** 1 January 2027, 00:00 in India */
export const LAUNCH_AT = Date.parse('2027-01-01T00:00:00+05:30');
/** "Hire Adda is live!" stays up through January */
export const LAUNCH_BAR_ENDS = Date.parse('2027-02-01T00:00:00+05:30');

export type LaunchPhase = 'countdown' | 'live' | 'over';

export const phaseAt = (now: number): LaunchPhase =>
  now < LAUNCH_AT ? 'countdown' : now < LAUNCH_BAR_ENDS ? 'live' : 'over';

/** The phase as the server draws a page */
export const phaseNow = (): LaunchPhase => phaseAt(Date.now());

/** Rounded up: the last second reads 01, and the bar says "live" where 00 would come */
export const secondsLeftAt = (now: number): number =>
  Math.max(0, Math.ceil((LAUNCH_AT - now) / 1000));

const dayInIndia = (at: number): number => Math.floor((at + 5.5 * 3_600_000) / 86_400_000);
/** By the calendar in India, as people say it: 5 on 27 December, 1 on New Year's Eve */
export const daysToLaunch = (now: number): number =>
  Math.max(0, dayInIndia(LAUNCH_AT) - dayInIndia(now));

/** Days, hours, minutes and seconds, two digits each */
export const clockOf = (secondsLeft: number): string[] =>
  [
    Math.floor(secondsLeft / 86_400),
    Math.floor(secondsLeft / 3_600) % 24,
    Math.floor(secondsLeft / 60) % 60,
    secondsLeft % 60,
  ].map((n) => String(n).padStart(2, '0'));

/** The phase in which the visitor closed the bar: closing the countdown doesn't close "live" */
export const LAUNCH_CLOSED_KEY = 'ha_launch_bar_closed';

/** Set once a visitor was wished a happy New Year (components/launch/NewYearMoment.tsx) */
export const NEW_YEAR_GREETED_KEY = 'ha_new_year_2027';

/** The variable that holds one digit of the clock until the page's own code runs */
export const digitVariable = (unit: number, place: number): string => `--launch-${unit}${place}`;

/**
 * Runs in <head>, before anything is drawn. A public page can be a copy kept
 * for up to an hour (lib/page-cache), and on a slow phone the page's own code
 * starts seconds later. So this gives the clock its digits at once, and hides
 * a bar the visitor has closed (or whose time is over) before it can flash.
 * Same sums as `secondsLeftAt` and `clockOf`: a test compares them.
 */
export const LAUNCH_HEAD_SCRIPT = `(function(){var e=document.documentElement,n=Date.now(),p=n<${LAUNCH_AT}?'countdown':n<${LAUNCH_BAR_ENDS}?'live':'over',c=null;try{c=localStorage.getItem('${LAUNCH_CLOSED_KEY}')}catch(x){}if(p==='over'||c===p){e.setAttribute('data-launch-bar','off');return}if(p==='countdown'){var s=Math.ceil((${LAUNCH_AT}-n)/1000);[Math.floor(s/86400),Math.floor(s/3600)%24,Math.floor(s/60)%60,s%60].forEach(function(v,i){v=(v<10?'0':'')+v;e.style.setProperty('--launch-'+i+'0','"'+v.charAt(0)+'"');e.style.setProperty('--launch-'+i+'1','"'+v.charAt(1)+'"')})}})()`;
