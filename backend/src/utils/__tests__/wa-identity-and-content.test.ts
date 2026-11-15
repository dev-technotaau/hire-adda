/**
 * Who sent a WhatsApp message and what it says.
 *
 * Pinned here: a customer whose number Meta withholds (they use a username) is
 * still identified by their user ID, and an outbound send goes to `recipient`
 * only when there is no number; and a message WhatsApp would not pass on is
 * named for what it was, never left as an empty "Message type unknown" bubble.
 */

jest.mock('../whatsapp-metrics', () => ({
  waInboundUnsupportedTotal: { inc: jest.fn() },
}));

import {
  contactHandle,
  contactSuppressionKey,
  graphRecipient,
  identityOfRecipient,
  identityOfSender,
  identityOfThread,
  isIdentifiable,
} from '../wa-identity';
import { describeUnsupported, editedText, extractInbound } from '../wa-inbound-content';
import { previewForMessage } from '../wa-preview';

describe('identityOfSender', () => {
  it('reads the number, user ID, username and name together', () => {
    const id = identityOfSender({ from: '919876543210', from_user_id: 'IN.111' }, [
      { wa_id: '919876543210', user_id: 'IN.111', profile: { name: 'Asha', username: 'asha_k' } },
    ]);
    expect(id).toEqual({
      phone: '919876543210',
      bsuid: 'IN.111',
      parentBsuid: null,
      username: 'asha_k',
      profileName: 'Asha',
    });
  });

  it('keeps a customer whose number Meta withholds, by user ID', () => {
    const id = identityOfSender({ from_user_id: 'US.222' }, [
      { user_id: 'US.222', profile: { name: 'Sam', username: 'sam' } },
    ]);
    expect(id.phone).toBeNull();
    expect(id.bsuid).toBe('US.222');
    expect(id.username).toBe('sam');
    expect(isIdentifiable(id)).toBe(true);
  });

  it('is not identifiable with neither a number nor a user ID', () => {
    expect(isIdentifiable(identityOfSender({}, []))).toBe(false);
  });

  it('matches the right contacts[] entry when there are several', () => {
    const id = identityOfSender({ from_user_id: 'US.2' }, [
      { user_id: 'US.1', profile: { name: 'One' } },
      { user_id: 'US.2', profile: { name: 'Two' } },
    ]);
    expect(id.profileName).toBe('Two');
  });
});

describe('identityOfRecipient and identityOfThread', () => {
  it('reads who a Business-app echo went to', () => {
    const id = identityOfRecipient({ to: '919000000001', to_user_id: 'IN.9' }, []);
    expect(id).toMatchObject({ phone: '919000000001', bsuid: 'IN.9' });
  });

  it('reads a history thread, falling back to a numeric thread id as the phone', () => {
    expect(identityOfThread({ id: '919000000002', context: {} }).phone).toBe('919000000002');
    expect(
      identityOfThread({ id: 'abc', context: { user_id: 'IN.5', username: 'r' } })
    ).toMatchObject({ phone: null, bsuid: 'IN.5', username: 'r' });
  });
});

describe('graphRecipient', () => {
  it('addresses by number whenever there is one', () => {
    expect(graphRecipient('919876543210', 'IN.1')).toEqual({ to: '919876543210' });
  });
  it('falls back to the user ID as `recipient`', () => {
    expect(graphRecipient(null, 'US.1')).toEqual({ recipient: 'US.1' });
  });
  it('has nowhere to send without either', () => {
    expect(graphRecipient(null, null)).toBeNull();
  });
});

describe('contact handles and suppression keys', () => {
  it('names a contact by number, then @username, then user ID', () => {
    expect(contactHandle({ phone: '+91987', waUsername: 'a' })).toBe('+91987');
    expect(contactHandle({ phone: null, waUsername: 'a', waUserId: 'US.1' })).toBe('@a');
    expect(contactHandle({ phone: 'erased:x', waUserId: 'US.1' })).toBe('US.1');
  });
  it('keys a number-less contact by its user ID', () => {
    expect(contactSuppressionKey({ phone: '+91987', waUserId: 'US.1' })).toBe('+91987');
    expect(contactSuppressionKey({ phone: null, waUserId: 'US.1' })).toBe('bsuid:US.1');
    expect(contactSuppressionKey({ phone: null, waUserId: null })).toBeNull();
  });
});

describe('messages WhatsApp would not pass on', () => {
  it('names a poll, with what to do about it', () => {
    const msg = {
      type: 'unsupported',
      unsupported: { type: 'poll_creation' },
      errors: [{ code: 131051, title: 'Message type unknown' }],
    };
    const out = extractInbound(msg);
    expect(out.type).toBe('UNSUPPORTED');
    expect(out.text).toBe('Sent a poll');
    expect(out.payload.unsupported).toMatchObject({ type: 'poll_creation', label: 'Sent a poll' });
    expect(out.payload.unsupported.hint).toMatch(/poll/i);
  });

  it('keeps Meta’s title for a kind added after this list', () => {
    const d = describeUnsupported({
      type: 'unsupported',
      unsupported: { type: 'hologram' },
      errors: [{ code: 131051, title: 'Message type unknown' }],
    });
    expect(d.label).toBe('Sent a hologram message');
    expect(d.hint).toContain('Message type unknown');
  });

  it('treats error 131060 as a message that is no longer available', () => {
    const d = describeUnsupported({ type: 'unsupported', errors: [{ code: 131060 }] });
    expect(d.errorCode).toBe(131060);
    expect(d.label).toBeTruthy();
  });

  it('labels a type this build does not model instead of dropping it', () => {
    const out = extractInbound({ type: 'brand_new_kind', brand_new_kind: { x: 1 } });
    expect(out.type).toBe('UNSUPPORTED');
    expect(out.text).toBeTruthy();
    expect(out.payload.raw).toEqual({ x: 1 });
  });
});

describe('interactive replies', () => {
  it('reads a product the customer sent, with the price in units', () => {
    const out = extractInbound({
      type: 'interactive',
      interactive: {
        type: 'product',
        product: {
          retailer_id: 'SKU-1',
          title: 'Blue mug',
          currency_code: 'INR',
          price_amount: 499000,
        },
      },
    });
    expect(out.payload.product).toMatchObject({
      retailerId: 'SKU-1',
      title: 'Blue mug',
      currency: 'INR',
      price: 499,
    });
    expect(out.text).toContain('Blue mug');
  });

  it('reads an answer to a call request', () => {
    const out = extractInbound({
      type: 'interactive',
      interactive: {
        type: 'call_permission_reply',
        call_permission_reply: { response: 'accept', is_permanent: true },
      },
    });
    expect(out.text).toBe('Allowed calls from this business');
  });
});

describe('editedText', () => {
  it('reads an edited text and an edited caption', () => {
    expect(editedText({ message: { type: 'text', text: { body: 'new' } } })).toBe('new');
    expect(editedText({ message: { type: 'image', image: { caption: 'cap' } } })).toBe('cap');
    expect(editedText({})).toBeNull();
  });
});

describe('previewForMessage', () => {
  it('says who deleted a message instead of quoting it', () => {
    expect(previewForMessage('TEXT', 'secret', null, { revoked: true, inbound: true })).toBe(
      'Deleted by the customer'
    );
    expect(previewForMessage('TEXT', 'secret', null, { revoked: true, inbound: false })).toBe(
      'Deleted in the WhatsApp Business app'
    );
  });

  it('uses the description of something WhatsApp would not pass on', () => {
    expect(previewForMessage('UNSUPPORTED', 'Sent a poll')).toBe('Sent a poll');
    expect(previewForMessage('UNSUPPORTED', null)).toBe('Unsupported message');
  });
});
