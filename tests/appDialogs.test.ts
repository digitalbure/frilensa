// appAlert and appPrompt replace the browser's alert() and prompt().
import assert from "node:assert/strict";
import { appAlert, appPrompt, registerConfirmHost } from "../src/lib/appConfirm";
(async () => {
  registerConfirmHost(null);
  assert.equal(await appPrompt("Why?"), null, "no host: nothing is answered for the person");
  await appAlert("Noted");
  let seen: any;
  registerConfirmHost(req => { seen = req; req.resolve(true, "typed reason"); });
  assert.equal(await appPrompt("Why?", { required: true }), "typed reason");
  assert.equal(seen.prompt.required, true);
  registerConfirmHost(req => { seen = req; req.resolve(false); });
  assert.equal(await appPrompt("Why?"), null, "cancel gives null");
  registerConfirmHost(req => { seen = req; req.resolve(true); });
  await appAlert("Allow pop-ups");
  assert.equal(seen.notice, true);
  registerConfirmHost(null);
  console.log("appAlert/appPrompt tests passed");
})();
