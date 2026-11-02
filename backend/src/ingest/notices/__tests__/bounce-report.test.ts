/**
 * Bounce reports (ingest/notices/bounce-report.ts). The samples follow what reached
 * noreply@ in 2026: delivery reports from Postfix, Microsoft 365 and Gmail, plain-text
 * failures from Gmail and Google Groups, and the other mail that lands there.
 */
import { readBounceReport } from '../bounce-report';

const NOTICE = '11111111-2222-4333-8444-555555555555';

function deliveryReport(fields: string[], quoted = `X-HA-Notice: ${NOTICE}`): string {
  return [
    'From: MAILER-DAEMON@mail.hireadda.in (Mail Delivery System)',
    'To: noreply@hireadda.in',
    'Subject: Undelivered Mail Returned to Sender',
    'Date: Fri, 30 Oct 2026 05:50:00 +0000',
    'Auto-Submitted: auto-replied',
    'Content-Type: multipart/report; report-type=delivery-status;',
    '\tboundary="b"',
    '',
    '--b',
    'Content-Type: text/plain',
    '',
    'This is the mail system at host mail.hireadda.in.',
    '',
    '--b',
    'Content-Type: message/delivery-status',
    '',
    'Reporting-MTA: dns; mail.hireadda.in',
    '',
    ...fields,
    '',
    '--b',
    'Content-Type: message/rfc822',
    '',
    quoted,
    'Subject: Your open roles are listed on Hire Adda',
    '',
    '--b--',
  ].join('\r\n');
}

function plainMail(headers: string[], body: string[]): string {
  return [...headers, '', ...body, '----- Original message -----', `X-HA-Notice: ${NOTICE}`].join(
    '\r\n'
  );
}

const MAIL_SYSTEM = [
  'From: Mail Delivery Subsystem <mailer-daemon@googlemail.com>',
  'To: noreply@hireadda.in',
  'Date: Thu, 29 Oct 2026 22:45:10 -0700',
  'Auto-Submitted: auto-replied',
  'Content-Type: text/plain; charset="UTF-8"',
];

describe('readBounceReport', () => {
  it("reads a delivery report and tidies the receiving system's words", () => {
    const report = readBounceReport(
      deliveryReport([
        'Final-Recipient: rfc822; Careers@Example.com',
        'Action: failed',
        'Status: 5.1.1',
        'Diagnostic-Code: smtp; 550-5.1.1 The email account that you tried to reach does not exist. Please try',
        " 550-5.1.1 double-checking the recipient's email address for typos or",
        ' 550-5.1.1 unnecessary spaces. For more information, go to',
        ' 550 5.1.1 https://support.google.com/mail/?p=NoSuchUser a1b2 - gsmtp',
      ])
    );
    expect(report).toEqual({
      noticeId: NOTICE,
      failedRecipient: 'careers@example.com',
      status: '5.1.1',
      diagnostic:
        "The email account that you tried to reach does not exist. Please try double-checking the recipient's email address for typos or unnecessary spaces.",
      reportedAt: new Date('2026-10-30T05:50:00Z'),
    });
  });

  it('drops the server reference from a diagnosis', () => {
    const report = readBounceReport(
      deliveryReport([
        'Final-Recipient: rfc822; careers@example.com',
        'Action: failed',
        'Status: 5.4.14',
        'Diagnostic-Code: smtp; 554 5.4.14 Hop count exceeded - possible mail loop ATTR34 [TYO1EPF0000]',
      ])
    );
    expect(report?.diagnostic).toBe('Hop count exceeded - possible mail loop ATTR34');
  });

  it('keeps the code when a report gives no diagnosis', () => {
    const report = readBounceReport(
      deliveryReport([
        'Final-Recipient: rfc822; careers@example.com',
        'Action: failed',
        'Status: 5.0.0 (permanent failure)',
      ])
    );
    expect(report?.status).toBe('5.0.0');
    expect(report?.diagnostic).toBeNull();
  });

  it('counts a message retried until it gave up', () => {
    const report = readBounceReport(
      deliveryReport([
        'Final-Recipient: rfc822; careers@example.com',
        'Action: failed',
        'Status: 4.4.1',
        'Diagnostic-Code: X-Postfix; connect to mx.example.com: Connection timed out',
      ])
    );
    expect(report?.status).toBe('4.4.1');
    expect(report?.diagnostic).toBe('connect to mx.example.com: Connection timed out');
  });

  it('ignores a delivery report that is still trying', () => {
    expect(
      readBounceReport(
        deliveryReport([
          'Final-Recipient: rfc822; careers@example.com',
          'Action: delayed',
          'Status: 4.4.7',
        ])
      )
    ).toBeNull();
  });

  it('ignores a report that a message arrived', () => {
    expect(
      readBounceReport(
        deliveryReport([
          'Final-Recipient: rfc822; careers@example.com',
          'Action: delivered',
          'Status: 2.0.0',
        ])
      )
    ).toBeNull();
  });

  it('gives the address when a report quotes no headers', () => {
    const report = readBounceReport(
      deliveryReport(
        ['Final-Recipient: rfc822; careers@example.com', 'Action: failed', 'Status: 5.1.1'],
        'Subject: not quoted in full'
      )
    );
    expect(report?.noticeId).toBeNull();
    expect(report?.failedRecipient).toBe('careers@example.com');
  });

  it("reads Gmail's plain-text failure", () => {
    const report = readBounceReport(
      plainMail(
        [
          ...MAIL_SYSTEM,
          'Subject: Delivery Status Notification (Failure)',
          'X-Failed-Recipients: careers@example.com',
        ],
        [
          '** Address not found **',
          '',
          "Your message wasn't delivered to careers@example.com.",
          '',
          'The response was:',
          '',
          '550 5.1.1 The email account that you tried to reach does not exist.',
          '',
        ]
      )
    );
    expect(report).toEqual({
      noticeId: NOTICE,
      failedRecipient: 'careers@example.com',
      status: '5.1.1',
      diagnostic: 'The email account that you tried to reach does not exist.',
      reportedAt: new Date('2026-10-30T05:45:10Z'),
    });
  });

  it("reads Google Groups' refusal", () => {
    const report = readBounceReport(
      plainMail(
        [
          ...MAIL_SYSTEM,
          'Subject: Delivery Status Notification (Failure)',
          'X-Failed-Recipients: careers@example.com',
        ],
        [
          'Hello noreply@hireadda.in,',
          '',
          "We're writing to let you know that the group you tried to contact (careers) may not exist.",
          '',
        ]
      )
    );
    expect(report?.noticeId).toBe(NOTICE);
    expect(report?.status).toBeNull();
    expect(report?.diagnostic).toBe(
      "We're writing to let you know that the group you tried to contact (careers) may not exist."
    );
  });

  it("ignores Gmail's plain-text delay", () => {
    expect(
      readBounceReport(
        plainMail(
          [
            ...MAIL_SYSTEM,
            'Subject: Delivery Status Notification (Delay)',
            'X-Failed-Recipients: careers@example.com',
          ],
          ['** Delivery incomplete **', '', 'Gmail will retry for 46 more hours.', '']
        )
      )
    ).toBeNull();
  });

  it('ignores an auto-reply that quotes the notice', () => {
    expect(
      readBounceReport(
        plainMail(
          [
            'From: Careers <careers@example.com>',
            'Subject: Auto Reply from Example Careers',
            'Auto-Submitted: auto-replied',
          ],
          ['Thank you for your interest.', '']
        )
      )
    ).toBeNull();
  });

  it('ignores a person writing from a postmaster address', () => {
    expect(
      readBounceReport(
        plainMail(
          ['From: Postmaster <postmaster@example.com>', 'Subject: Re: your open roles'],
          ['Please stop writing to this address.', '']
        )
      )
    ).toBeNull();
  });

  it('leaves the time empty when the date cannot be read', () => {
    const report = readBounceReport(
      deliveryReport([
        'Final-Recipient: rfc822; careers@example.com',
        'Action: failed',
        'Status: 5.1.1',
      ]).replace('Date: Fri, 30 Oct 2026 05:50:00 +0000', 'Date: not a date')
    );
    expect(report?.reportedAt).toBeNull();
  });
});
