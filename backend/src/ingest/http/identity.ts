/**
 * How the engine identifies itself on every request (rule L1): a fixed bot
 * identity, never a browser user agent, no logins, no IP rotation. The /bot
 * page explains what it collects and how to opt out.
 */
export const BOT_USER_AGENT = 'HireAddaBot/1.0 (+https://hireadda.in/bot)';
export const BOT_FROM = 'bot@hireadda.in';
/** The token matched against robots.txt groups */
export const ROBOTS_TOKEN = 'HireAddaBot';
