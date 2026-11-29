import { base64ToBytes } from '../bytes';

it('decodes base64 to the original bytes', () => {
  const bytes = Uint8Array.from([0, 1, 127, 128, 255]);
  expect(Array.from(base64ToBytes(Buffer.from(bytes).toString('base64')))).toEqual(Array.from(bytes));
});
