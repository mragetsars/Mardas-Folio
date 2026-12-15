/** A native color input and its live, left-to-right value. */
export function createColorInput(
  documentRef,
  { id, inputClass = "", outputClass = "", format = (value) => value } = {},
) {
  const input = documentRef.createElement("input");
  input.type = "color";
  input.className = inputClass;
  const output = documentRef.createElement("output");
  output.className = outputClass;
  output.dir = "ltr";
  if (id) {
    input.id = id;
    output.htmlFor = id;
  }

  function updateReadout() {
    output.textContent = format(input.value);
  }

  input.addEventListener("input", updateReadout);
  return {
    input,
    output,
    setValue(value) {
      input.value = value;
      updateReadout();
    },
  };
}
