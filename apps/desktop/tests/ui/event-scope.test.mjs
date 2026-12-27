import assert from "node:assert/strict";
import { test } from "node:test";
import { createEventScope } from "../../frontend/js/ui/event-scope.mjs";

test("renewing shell bindings releases previous handlers and resources exactly once", () => {
  const owner = createEventScope();
  const target = new EventTarget();
  const actions = [];
  for (const id of ["first", "next"]) {
    const scope = owner.renew();
    scope.listen(target, "open", () => actions.push(id));
    scope.onDispose(() => actions.push("release " + id));
    target.dispatchEvent(new Event("open"));
  }
  owner.dispose();
  owner.dispose();
  target.dispatchEvent(new Event("open"));
  assert.deepEqual(actions, ["first", "release first", "next", "release next"]);
});

test("a late subscription is released immediately after disposal", () => {
  const owner = createEventScope();
  const { onDispose } = owner.renew();
  owner.dispose();
  let calls = 0;
  onDispose(() => calls++);
  assert.equal(calls, 1);
});
