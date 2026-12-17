import {
  normalizeOnboardingIntent,
  onboardingIntentPresentation,
  onboardingPrimaryActionKey,
} from "../../core/onboarding.mjs";

export function createOnboarding({ root, getModalManager, t, onComplete, start }) {
  const elements = (selector) => [...root.querySelectorAll(selector)];
  const sections = elements("[data-onboarding-step]");
  const dots = elements("[data-onboarding-dot]");
  const choices = elements("[data-onboarding-action]");
  const next = root.querySelector("#onboarding-next");
  const back = root.querySelector("#onboarding-back");
  const skip = root.querySelector("#skip-onboarding");
  const summary = root.querySelector("#onboarding-intent-summary");
  let step = 0;
  let intent = null;
  let binding;

  function showStep(index) {
    step = index;
    for (const [position, section] of sections.entries()) {
      section.classList.toggle("hidden", position !== step);
    }
    const current = sections[step];
    root.setAttribute("aria-labelledby", current.querySelector("h2").id);
    root.setAttribute("aria-describedby", current.querySelector("p").id);
    for (const [position, dot] of dots.entries()) dot.classList.toggle("active", position <= step);
    back.classList.toggle("hidden", step === 0);
    next.textContent = t(onboardingPrimaryActionKey(step, intent));

    const presentation = onboardingIntentPresentation(intent);
    summary.classList.toggle("hidden", !presentation);
    if (!presentation) return;
    root.querySelector("#onboarding-intent-icon").textContent = presentation.icon;
    root.querySelector("#onboarding-intent-title").textContent = t(presentation.titleKey);
    root.querySelector("#onboarding-intent-detail").textContent = t(presentation.detailKey);
  }

  function complete(launch = null) {
    onComplete();
    getModalManager().close(root, { restoreFocus: !launch });
    if (launch) start(launch);
  }

  return {
    open(returnFocus) {
      intent = null;
      showStep(0);
      getModalManager().open(root, { initialFocus: choices[0], returnFocus });
    },
    bind() {
      binding?.abort();
      binding = new AbortController();
      const { signal } = binding;
      for (const choice of choices) {
        choice.addEventListener(
          "click",
          () => {
            intent = normalizeOnboardingIntent(choice.dataset.onboardingAction);
            showStep(1);
            next.focus();
          },
          { signal },
        );
      }
      back.addEventListener(
        "click",
        () => {
          if (step === 0) return;
          showStep(step - 1);
          if (step === 0) {
            const previous = choices.find((choice) => choice.dataset.onboardingAction === intent);
            (previous || choices[0]).focus();
          }
        },
        { signal },
      );
      next.addEventListener(
        "click",
        () => {
          if (step < sections.length - 1) showStep(step + 1);
          else complete(intent);
        },
        { signal },
      );
      skip.addEventListener("click", () => complete(), { signal });
    },
  };
}
