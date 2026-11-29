/** Keep repeated connections readable in the Document and diagram editors. */
export function prepareEditorDiagram(svg) {
  if (!svg) return null;
  for (const marker of svg.querySelectorAll("marker"))
    marker.setAttribute("markerUnits", "userSpaceOnUse");

  const lanes = new Map();
  for (const edge of svg.querySelectorAll(".md2pdf-mermaid-edge")) {
    const path = edge.querySelector(":scope > path");
    const data = path?.getAttribute("d");
    if (!/^M [-\d.]+ [-\d.]+ C /.test(data)) continue;
    const points = data.match(/-?\d+(?:\.\d+)?/g)?.map(Number);
    if (points?.length !== 8 || !points.every(Number.isFinite)) continue;
    const key = [points.slice(0, 2).join(","), points.slice(6).join(",")].sort().join("/");
    const group = lanes.get(key) || [];
    group.push({ edge, path, points });
    lanes.set(key, group);
  }

  const box = svg.viewBox.baseVal;
  const bounds = [box.x, box.y, box.x + box.width, box.y + box.height];
  for (const group of lanes.values()) {
    if (group.length < 2) continue;
    const [x0, y0, c1x, c1y, c2x, c2y, x1, y1] = group[0].points;
    const axis = c1x === x0 && c2x === x1 && (c1y !== y0 || c2y !== y1) ? 0 : 1;
    const labelSize = axis === 0 ? "width" : "height";
    const sizes = group.map(({ edge }) =>
      Number(edge.querySelector(".md2pdf-mermaid-edge-label-bg")?.getAttribute(labelSize) || 0),
    );
    const step = Math.max(22, ...sizes) + 8;
    group.forEach(({ edge, path, points }, index) => {
      const offset = (index - (group.length - 1) / 2) * step;
      if (!offset) return;
      // Move the center of this cubic by one lane while keeping both anchors.
      const controlOffset = (offset * 4) / 3;
      points[2 + axis] += controlOffset;
      points[4 + axis] += controlOffset;
      const [x, y, a, b, c, d, endX, endY] = points;
      path.setAttribute("d", `M ${x} ${y} C ${a} ${b}, ${c} ${d}, ${endX} ${endY}`);
      const label = edge.querySelector(".md2pdf-mermaid-edge-label-group");
      label?.setAttribute(
        "transform",
        axis === 0 ? `translate(${offset} 0)` : `translate(0 ${offset})`,
      );
      bounds[axis] = Math.min(bounds[axis], points[2 + axis] - 12, points[4 + axis] - 12);
      bounds[axis + 2] = Math.max(bounds[axis + 2], points[2 + axis] + 12, points[4 + axis] + 12);
      const background = label?.querySelector("rect");
      if (background) {
        const lead = Number(background.getAttribute(axis === 0 ? "x" : "y")) + offset;
        bounds[axis] = Math.min(bounds[axis], lead - 8);
        bounds[axis + 2] = Math.max(bounds[axis + 2], lead + sizes[index] + 8);
      }
    });
  }

  const [left, top, right, bottom] = bounds;
  if (left !== box.x || top !== box.y || right - left !== box.width || bottom - top !== box.height)
    svg.setAttribute("viewBox", `${left} ${top} ${right - left} ${bottom - top}`);
  return svg;
}
