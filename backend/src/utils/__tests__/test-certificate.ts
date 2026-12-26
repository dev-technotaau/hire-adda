import { createHash, generateKeyPairSync, randomBytes, sign } from 'crypto';

/**
 * A certificate for a test's own TLS server, made on the spot: no key is ever
 * kept in the repository. It has the same form as the crawler proxy's real one
 * (infra/crawler-proxy/setup.sh): P-256, signed by itself, for one name, not a
 * certificate authority, for servers only.
 */

const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const n = body.length;
  const length = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
};
const sequence = (...parts: Buffer[]) => der(0x30, ...parts);
const octets = (content: Buffer) => der(0x04, content);

function oid(dotted: string): Buffer {
  const [a, b, ...rest] = dotted.split('.').map(Number) as [number, number, ...number[]];
  const bytes = [a * 40 + b];
  for (const part of rest) {
    const groups = [part & 0x7f];
    for (let left = part >> 7; left > 0; left >>= 7) groups.unshift((left & 0x7f) | 0x80);
    bytes.push(...groups);
  }
  return der(0x06, Buffer.from(bytes));
}

/** UTCTime: YYMMDDHHMMSSZ, good until 2049 */
const time = (at: Date) =>
  der(0x17, Buffer.from(`${at.toISOString().slice(2, 19).replace(/[-:T]/g, '')}Z`));

const extension = (id: string, critical: boolean, value: Buffer) =>
  sequence(oid(id), ...(critical ? [der(0x01, Buffer.from([0xff]))] : []), octets(value));

export interface TestCertificate {
  cert: string;
  key: string;
  expiresAt: Date;
}

export function testCertificate(
  name: string,
  { from = new Date(Date.now() - 86_400_000), days = 30 } = {}
): TestCertificate {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ecdsaWithSha256 = sequence(oid('1.2.840.10045.4.3.2'));
  const commonName = sequence(der(0x31, sequence(oid('2.5.4.3'), der(0x0c, Buffer.from(name)))));
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const keyId = createHash('sha1').update(spki).digest();
  const expiresAt = new Date(Math.floor(from.getTime() / 1000) * 1000 + days * 86_400_000);
  const body = sequence(
    der(0xa0, der(0x02, Buffer.from([2]))), // version 3
    der(0x02, Buffer.concat([Buffer.from([1]), randomBytes(8)])),
    ecdsaWithSha256,
    commonName,
    sequence(time(from), time(expiresAt)),
    commonName,
    spki,
    der(
      0xa3,
      sequence(
        extension('2.5.29.14', false, octets(keyId)),
        extension('2.5.29.17', false, sequence(der(0x82, Buffer.from(name)))),
        extension('2.5.29.19', true, sequence()), // CA:FALSE
        extension('2.5.29.15', true, der(0x03, Buffer.from([7, 0x80]))), // digitalSignature
        extension('2.5.29.37', false, sequence(oid('1.3.6.1.5.5.7.3.1'))) // serverAuth
      )
    )
  );
  const signature = Buffer.concat([Buffer.from([0]), sign('sha256', body, privateKey)]);
  const whole = sequence(body, ecdsaWithSha256, der(0x03, signature)).toString('base64');
  return {
    cert: `-----BEGIN CERTIFICATE-----\n${whole.match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`,
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    expiresAt,
  };
}
