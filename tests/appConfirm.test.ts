import assert from "node:assert/strict";
import { appConfirm, confirmWording, registerConfirmHost } from "../src/lib/appConfirm";

// Wording: a question that deletes something says so on its button and starts on the safe choice.
const del = confirmWording("Delete this bill?");
assert.equal(del.danger, true); assert.equal(del.confirmLabel, "Delete"); assert.equal(del.cancelLabel, "Keep it");
assert.equal(confirmWording("Remove Sam? Their past pay runs stay.").confirmLabel, "Remove");
assert.equal(confirmWording("Leave Sam's books?").danger, true);
const post = confirmWording("Post this to the Facebook Page right now?");
assert.equal(post.danger, false); assert.equal(post.confirmLabel, "Continue"); assert.equal(post.cancelLabel, "Cancel");
assert.equal(confirmWording("Delete this?", { confirmLabel: "Yes, delete" }).confirmLabel, "Yes, delete");

(async () => {
  // With no dialog on screen nothing is confirmed, so nothing is deleted by accident.
  assert.equal(await appConfirm("Delete this bill?"), false);
  // With the dialog mounted, the answer is whatever the person chose.
  const seen: any[] = [];
  registerConfirmHost(req => { seen.push(req); req.resolve(req.message.startsWith("Delete")); });
  assert.equal(await appConfirm("Delete this bill?"), true);
  assert.equal(await appConfirm("Post it?"), false);
  assert.equal(seen.length, 2); assert.notEqual(seen[0].id, seen[1].id);
  registerConfirmHost(null);
  console.log("appConfirm tests passed");
})();
