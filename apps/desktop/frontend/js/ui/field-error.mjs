export function renderFieldError(input, problem, message) {
  input.setAttribute("aria-invalid", String(Boolean(message)));
  problem.textContent = message;
}
