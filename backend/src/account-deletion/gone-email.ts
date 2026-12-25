/**
 * An address that can never be anyone's (RFC 2606), where a column needs one
 * and the person's own was taken out with their account.
 */
export const goneEmail = (id: string): string => `deleted-${id}@deleted.invalid`;

/** Whether it is one of those: a page then says the account was deleted. */
export const isGoneEmail = (email: string): boolean => email.endsWith('@deleted.invalid');

/** What a list shows for them in place of a name. */
export const GONE_NAME = 'Deleted account';
