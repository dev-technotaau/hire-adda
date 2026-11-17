import { headerText } from '../header-text';

/** The string Node makes of a header sent as UTF-8: one character per byte */
const asNodeReadsIt = (sent: string) => Buffer.from(sent, 'utf8').toString('latin1');

describe('headerText', () => {
  it('reads a UTF-8 place name that Node read as Latin-1', () => {
    expect(asNodeReadsIt('Jhānsi')).toBe('JhÄ\u0081nsi');
    expect(headerText(asNodeReadsIt('Jhānsi'))).toBe('Jhānsi');
    expect(headerText(asNodeReadsIt('São Paulo'))).toBe('São Paulo');
    expect(headerText(asNodeReadsIt('Île-de-France'))).toBe('Île-de-France');
    expect(headerText(asNodeReadsIt('Thị Trấn Thuận Châu'))).toBe('Thị Trấn Thuận Châu');
  });

  it('keeps plain ASCII as it is', () => {
    expect(headerText('Hyderabad')).toBe('Hyderabad');
    expect(headerText('IN')).toBe('IN');
    expect(headerText('28.6')).toBe('28.6');
  });

  it('keeps a real Latin-1 value, which is not valid UTF-8', () => {
    // "Café" sent as Latin-1: a lone 0xE9 byte, no UTF-8 reading of it
    expect(headerText('Café')).toBe('Café');
  });

  it('keeps a value already decoded (characters past Latin-1)', () => {
    expect(headerText('Jhānsi')).toBe('Jhānsi');
  });

  it('drops control characters, C0 and C1', () => {
    expect(headerText('Pu\u0000ne\u0085')).toBe('Pune');
  });
});
