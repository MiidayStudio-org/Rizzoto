/*
 * YEH FILE KYA KARTI HAI: Dish ki photo chhoti karna.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - shrinkPhoto: phone ki badi photo ko chhoti JPEG banata hai
 */

const SIZE = 640;
/** What the server takes. */
const MAX_BYTES = 120_000;

/** A phone photo is many MB; guests need a small square. Returns base64 JPEG. */
export async function shrinkPhoto(file: File): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error('This file is not a photo we can open. Try a JPG or PNG.');
  });
  const side = Math.min(picture.width, picture.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(SIZE, side);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff'; // see-through parts would turn black
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(
    picture,
    (picture.width - side) / 2,
    (picture.height - side) / 2,
    side,
    side,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  picture.close();
  for (const quality of [0.82, 0.7, 0.55, 0.4]) {
    const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
    if (data.length * 0.75 <= MAX_BYTES) return data;
  }
  throw new Error('This photo is too large. Please choose another one.');
}
