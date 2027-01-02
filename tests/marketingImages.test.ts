import assert from 'node:assert/strict';
import { ASPECTS, aspectFor, canDecide, imageLimitProblem, imageProblem, imagePrompt, IMAGE_ID, MAX_IMAGES_PER_POST, MAX_PROMPT } from '../packages/marketing-core/src/marketingImages';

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
console.log('marketing images ok');
