import {decode, encode} from '../src/utils/base64';

test('encodes the stair lift commands', () => {
  expect(encode('UP')).toBe('VVA=');
  expect(encode('DN')).toBe('RE4=');
});

test('decode reverses encode', () => {
  expect(decode(encode('UP'))).toBe('UP');
  expect(decode(encode('DN'))).toBe('DN');
});
