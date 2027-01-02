import assert from 'node:assert/strict';
import { openAiSizeFor, LOGO_CORNERS, logoPlacement, attachProblem, pictureChangedProblem, ASPECTS, aspectFor, canDecide, imageLimitProblem, imageProblem, imagePrompt, IMAGE_ID, MAX_IMAGES_PER_POST, MAX_PROMPT } from '../packages/marketing-core/src/marketingImages';

// Ratios: known ones pass, others go to the nearest, junk is square
for (const a of ASPECTS) assert.equal(aspectFor(a), a);
assert.equal(aspectFor('1.91:1'), '16:9'); assert.equal(aspectFor('5:4'), '4:3'); assert.equal(aspectFor('banana'), '1:1'); assert.equal(aspectFor(''), '1:1');

// The prompt keeps the brief, drops addresses and headline-text lines, and always carries the fixed rules
const brief = ['A feed image (4:5) for Frilensa\'s Facebook.', 'Idea: Paid before Christmas.', 'Look: clean and bright.', 'Brand colours: primary #0EA5E9.', 'Logo: https://frilensa.example/logo.png (small, in a corner).', 'At most 7 words of headline text on the image, large and readable on a phone. Leave space for the logo.'].join('\n');
const p = imagePrompt(brief, '4:5');
assert.match(p, /Paid before Christmas/); assert.match(p, /#0EA5E9/); assert.match(p, /ratio 4:5/);
assert.ok(!/https?:/.test(p), 'an address reached the prompt'); assert.ok(!/headline text on the image/.test(p), 'a request for text reached the prompt');
assert.match(p, /no words, letters, numbers, logos/); assert.match(p, /no children/); assert.match(p, /corner for the logo/);
assert.ok(imagePrompt('x'.repeat(9000), '1:1').length <= MAX_PROMPT);

// Briefs that can't make a picture
assert.match(imageProblem('short') || '', /too short/); assert.match(imageProblem('x'.repeat(3300)) || '', /too long/); assert.equal(imageProblem(brief), null);

// The per-post limit ignores rejected pictures
const mk = (status: any) => ({ status });
assert.equal(imageLimitProblem(Array(MAX_IMAGES_PER_POST - 1).fill(mk('draft'))), null);
assert.match(imageLimitProblem(Array(MAX_IMAGES_PER_POST).fill(mk('approved'))) || '', /already has/);
assert.equal(imageLimitProblem([...Array(MAX_IMAGES_PER_POST).fill(mk('draft')).slice(1), mk('rejected')]), null);

// Decisions
assert.equal(canDecide('draft', 'approved'), true); assert.equal(canDecide('approved', 'approved'), false); assert.equal(canDecide('rejected', 'draft'), true);

assert.ok(IMAGE_ID.test('img_0123456789abcdef')); assert.ok(!IMAGE_ID.test('img_../../x'));
// Putting a picture on a scheduled post: its own post, approved; and still as approved when it goes out
const rec = (o: any = {}) => ({ slug: 's', n: 2, status: 'approved', decidedAt: 't1', ...o });
assert.equal(attachProblem(rec(), 's', 2), null);
assert.match(attachProblem(rec({ n: 3 }), 's', 2) || '', /isn't one of this post's/); assert.match(attachProblem(rec({ slug: 'x' }), 's', 2) || '', /isn't one of/); assert.match(attachProblem(undefined, 's', 2) || '', /isn't one of/);
assert.match(attachProblem(rec({ status: 'draft' }), 's', 2) || '', /Approve the picture/); assert.match(attachProblem(rec({ status: 'rejected' }), 's', 2) || '', /Approve the picture/);
assert.equal(pictureChangedProblem(rec(), 't1'), null);
assert.match(pictureChangedProblem(undefined, 't1') || '', /deleted/); assert.match(pictureChangedProblem(rec({ status: 'rejected' }), 't1') || '', /no longer approved/);
assert.match(pictureChangedProblem(rec({ decidedAt: 't2' }), 't1') || '', /changed after/);
console.log('marketing images ok');

// ---- Logo placement ----
{
  const inside = (p: any, W: number, H: number) => p && p.x >= 0 && p.y >= 0 && p.x + p.w <= W && p.y + p.h <= H;
  const br = logoPlacement(1080, 1080, 400, 100)!;
  assert.deepEqual(br, { x: 1080 - 43 - 173, y: 1080 - 43 - 43, w: 173, h: 43 });
  assert.deepEqual(logoPlacement(1080, 1080, 400, 100, 'top-left')!, { x: 43, y: 43, w: 173, h: 43 });
  for (const c of LOGO_CORNERS) for (const [W, H] of [[1080, 1080], [1920, 1080], [1080, 1920], [200, 100]]) for (const [lw, lh] of [[400, 100], [100, 400], [50, 50]])
    assert.ok(inside(logoPlacement(W, H, lw, lh, c), W, H), `${c} ${W}x${H} logo ${lw}x${lh}`);
  // A tall logo is kept to 30% of the height, keeping its proportions
  const tall = logoPlacement(1000, 1000, 100, 400)!; assert.equal(tall.h, 300); assert.equal(tall.w, 75);
  assert.equal(logoPlacement(0, 1000, 10, 10), null); assert.equal(logoPlacement(1000, 1000, 10, NaN), null);
}
console.log('logo placement ok');

// ---- OpenAI image sizes obey the model's rules, and every aspect we offer has one ----
{
  for (const a of ASPECTS) {
    const [w, h] = openAiSizeFor(a).split('x').map(Number);
    assert.ok(w % 16 === 0 && h % 16 === 0 && w <= 3840 && h <= 3840, `${a} edges`);
    assert.ok(w * h >= 655_360 && w * h <= 8_294_400, `${a} pixels`);
    assert.ok(w / h >= 1 / 3 && w / h <= 3, `${a} ratio`);
    assert.ok(Math.abs(w / h - Number(a.split(':')[0]) / Number(a.split(':')[1])) < 0.02, `${a} is close to its own ratio`);
  }
  assert.equal(openAiSizeFor('nope'), '1088x1088');
}
console.log('openai sizes ok');
