/**
 * Base64 encoding utility for BLE command transmission.
 *
 * react-native-ble-plx requires all data to be Base64-encoded when writing
 * to BLE characteristics. This utility converts raw byte strings to Base64.
 *
 * Example usage for wheelchair commands:
 *   encode(String.fromCharCode(0))  → "AA==" (STOP)
 *   encode(String.fromCharCode(1))  → "AQ==" (MOVE UP)
 *   encode(String.fromCharCode(2))  → "Ag==" (MOVE DOWN)
 */

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Encode a binary string to Base64.
 * Used to convert raw command bytes before writing to BLE characteristic.
 */
export function encode(input: string): string {
  let output = '';
  for (let i = 0; i < input.length; i += 3) {
    const a = input.charCodeAt(i);
    const b = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
    const c = i + 2 < input.length ? input.charCodeAt(i + 2) : 0;

    const index1 = a >> 2;
    const index2 = ((a & 3) << 4) | (b >> 4);
    const index3 = ((b & 15) << 2) | (c >> 6);
    const index4 = c & 63;

    output += CHARS[index1] + CHARS[index2];
    output += i + 1 < input.length ? CHARS[index3] : '=';
    output += i + 2 < input.length ? CHARS[index4] : '=';
  }
  return output;
}

/**
 * Decode a Base64 string to a binary string.
 */
export function decode(input: string): string {
  let output = '';
  const clean = input.replace(/=+$/, '');

  for (let i = 0; i < clean.length; i += 4) {
    const a = CHARS.indexOf(clean[i]);
    const b = CHARS.indexOf(clean[i + 1]);
    const c = i + 2 < clean.length ? CHARS.indexOf(clean[i + 2]) : 0;
    const d = i + 3 < clean.length ? CHARS.indexOf(clean[i + 3]) : 0;

    output += String.fromCharCode((a << 2) | (b >> 4));
    if (i + 2 < clean.length) {
      output += String.fromCharCode(((b & 15) << 4) | (c >> 2));
    }
    if (i + 3 < clean.length) {
      output += String.fromCharCode(((c & 3) << 6) | d);
    }
  }
  return output;
}
