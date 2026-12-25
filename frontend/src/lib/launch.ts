/**
 * The launch bar above the public header (components/launch/LaunchBar.tsx, 25
 * Dec 2026): it counts down to the official launch, turns into "Hire Adda is
 * live!" by itself, and goes at the end of January.
 *
 * To take it out for good, delete this file and components/launch, and the
 * lines that name them in app/layout.tsx, components/layout/PublicLayout.tsx,
 * components/layout/Header.tsx and app/globals.css.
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
