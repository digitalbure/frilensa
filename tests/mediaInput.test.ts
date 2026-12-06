import assert from 'node:assert/strict';
import { youtubeId, sniffImage } from '../src/lib/mediaInput';

const id = 'dQw4w9WgXcQ';
for (const u of [
  `https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?t=4`, `youtube.com/shorts/${id}`, `https://m.youtube.com/embed/${id}`,
  `https://www.youtube-nocookie.com/embed/${id}`, `https://youtube.com/live/${id}`, id
]) assert.equal(youtubeId(u), id, u);
for (const u of ['', 'https://vimeo.com/123456789', 'https://evil.com/watch?v=' + id, 'https://youtube.com.evil.com/watch?v=' + id, 'https://youtube.com/watch?v=short', 'javascript:alert(1)', 'https://youtube.com/watch?v=' + id + '"onload=1', null, 42])
  assert.equal(youtubeId(u), null, String(u));

const pad = (b: number[]) => Uint8Array.from([...b, ...new Array(16).fill(0)]);
assert.equal(sniffImage(pad([0xff, 0xd8, 0xff])), 'image/jpeg');
assert.equal(sniffImage(pad([0x89, 0x50, 0x4e, 0x47])), 'image/png');
assert.equal(sniffImage(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), 'image/webp');
assert.equal(sniffImage(pad([0x3c, 0x73, 0x76, 0x67])), null);
assert.equal(sniffImage(new Uint8Array(4)), null);
console.log('mediaInput ok');
