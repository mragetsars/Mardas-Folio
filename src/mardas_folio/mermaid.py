from __future__ import annotations

import hashlib
import html
import math
import re
from dataclasses import dataclass, field
from itertools import pairwise

FLOWCHART_HEADER_RE = re.compile(r"^\s*(?:flowchart|graph)\s+([A-Za-z]{2})\b", re.IGNORECASE)
# A node id starts with a letter or underscore of any script, so Persian ids work too.
NODE_ID_RE = re.compile(r"^\s*([^\W\d][\w.-]*)")
ARABIC_RE = re.compile(r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]")
# Space between neighbours across the flow, and between layers along it.
NODE_GAP_X = 40
NODE_GAP_Y = 26
LAYER_GAP_X = 64
LAYER_GAP_Y = 52
# Room for one more parallel edge in a gap, the bend radius of an edge and an edge's offset
# from the drawing's side for a returning edge.
TRACK = 8
CORNER = 7
LANE = 18
PADDING = 12
MIN_NODE_W = 96
MAX_NODE_W = 198
TEXT_LINE_H = 15
TEXT_PAD_X = 16
TEXT_PAD_Y = 12


@dataclass(slots=True)
class MermaidNode:
    node_id: str
    label: str
    shape: str = "rect"
    order: int = 0
    x: float = 0
    y: float = 0
    width: float = MIN_NODE_W
    height: float = 46
    lines: list[str] = field(default_factory=list)


@dataclass(slots=True)
class MermaidEdge:
    source: str
    target: str
    label: str = ""
    kind: str = "arrow"


@dataclass(slots=True)
class MermaidDiagram:
    direction: str
    nodes: dict[str, MermaidNode] = field(default_factory=dict)
    edges: list[MermaidEdge] = field(default_factory=list)


@dataclass(slots=True)
class ParsedEdge:
    left: str
    right: str
    label: str = ""
    kind: str = "arrow"


def render_mermaid_to_svg(source: str) -> str | None:
    """Render a practical, offline subset of Mermaid flowcharts to SVG.

    The project intentionally avoids online Mermaid/CDN dependencies during PDF
    generation. This renderer covers the common flowchart syntax used in project
    reports and guides: ``flowchart``/``graph`` declarations, TD/TB/LR/RL/BT
    directions, rectangle/rounded/circle/diamond/parallelogram nodes, and the
    usual solid, dotted, thick, and labelled edges.
    """
    diagram = parse_mermaid_flowchart(source)
    if not diagram or not diagram.nodes:
        return None
    # SHA-1 is used only for a deterministic SVG marker ID, not security.
    marker_id = (
        "md2pdf-mermaid-arrow-"
        + hashlib.sha1(source.encode("utf-8"), usedforsecurity=False).hexdigest()[:10]
    )
    return _diagram_to_svg(diagram, marker_id=marker_id)


def parse_mermaid_flowchart(source: str) -> MermaidDiagram | None:
    statements = _logical_statements(source)
    direction = "TD"
    body_start = 0
    for index, statement in enumerate(statements):
        match = FLOWCHART_HEADER_RE.match(statement)
        if match:
            direction = _normalize_direction(match.group(1))
            body_start = index + 1
            break
    else:
        return None

    diagram = MermaidDiagram(direction=direction)
    for statement in statements[body_start:]:
        stripped = statement.strip()
        if not stripped or _is_unsupported_control_line(stripped):
            continue
        for segment in _split_chained_edges(stripped):
            parsed = _parse_edge(segment)
            if parsed:
                left = _parse_node_expr(parsed.left)
                right = _parse_node_expr(parsed.right)
                if left and right:
                    _upsert_node(diagram, left)
                    _upsert_node(diagram, right)
                    diagram.edges.append(
                        MermaidEdge(left.node_id, right.node_id, parsed.label, parsed.kind)
                    )
                continue
            node = _parse_node_expr(segment)
            if node:
                _upsert_node(diagram, node)
    return diagram


def _logical_statements(source: str) -> list[str]:
    statements: list[str] = []
    for raw_line in source.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("%%"):
            continue
        if "%%" in line:
            line = line.split("%%", 1)[0].strip()
        for part in line.split(";"):
            part = part.strip()
            if part:
                statements.append(part)
    return statements


def _normalize_direction(value: str) -> str:
    direction = value.strip().upper()
    if direction == "TB":
        return "TD"
    return direction if direction in {"TD", "BT", "LR", "RL"} else "TD"


def _is_unsupported_control_line(line: str) -> bool:
    lowered = line.lower()
    prefixes = (
        "subgraph ",
        "end",
        "classdef ",
        "class ",
        "style ",
        "click ",
        "linkstyle ",
        "accdescr",
        "acctitle",
    )
    return lowered.startswith(prefixes)


def _split_chained_edges(statement: str) -> list[str]:
    # Keep the implementation conservative: most project documentation uses one
    # edge per line. A small helper still expands A --> B --> C into two edges.
    parts = re.split(r"\s+(-->|---|-.->|==>)\s+", statement)
    if len(parts) < 5:
        return [statement]
    result: list[str] = []
    current = parts[0]
    index = 1
    while index + 1 < len(parts):
        op = parts[index]
        right = parts[index + 1]
        result.append(f"{current} {op} {right}")
        current = right
        index += 2
    return result


def _parse_edge(line: str) -> ParsedEdge | None:
    patterns = [
        (re.compile(r"^(?P<left>.*?)\s*-->\|(?P<label>[^|]+)\|\s*(?P<right>.+)$"), "arrow"),
        (re.compile(r"^(?P<left>.*?)\s*==>\|(?P<label>[^|]+)\|\s*(?P<right>.+)$"), "thick"),
        (re.compile(r"^(?P<left>.*?)\s*-\.->\|(?P<label>[^|]+)\|\s*(?P<right>.+)$"), "dotted"),
        (re.compile(r"^(?P<left>.*?)\s*--\s*(?P<label>[^-]+?)\s*-->\s*(?P<right>.+)$"), "arrow"),
        (re.compile(r"^(?P<left>.*?)\s*-\.\s*(?P<label>[^.]+?)\s*\.->\s*(?P<right>.+)$"), "dotted"),
        (re.compile(r"^(?P<left>.*?)\s*-\.->\s*(?P<right>.+)$"), "dotted"),
        (re.compile(r"^(?P<left>.*?)\s*==>\s*(?P<right>.+)$"), "thick"),
        (re.compile(r"^(?P<left>.*?)\s*-->\s*(?P<right>.+)$"), "arrow"),
        (re.compile(r"^(?P<left>.*?)\s*---\s*(?P<right>.+)$"), "line"),
    ]
    for pattern, kind in patterns:
        match = pattern.match(line)
        if not match:
            continue
        left = match.group("left").strip()
        right = match.group("right").strip()
        if not left or not right:
            return None
        label = (match.groupdict().get("label") or "").strip()
        return ParsedEdge(left=left, right=right, label=label, kind=kind)
    return None


def _parse_node_expr(expr: str) -> MermaidNode | None:
    match = NODE_ID_RE.match(expr.strip())
    if not match:
        return None
    node_id = match.group(1)
    rest = expr[match.end() :].strip()
    label = node_id
    shape = "rect"

    patterns: list[tuple[str, str, str, str]] = [
        ("[[", "]]", "subroutine", "subroutine"),
        ("{{", "}}", "hexagon", "hexagon"),
        ("((", "))", "circle", "circle"),
        ("[(", ")]", "database", "database"),
        ("([", "])", "stadium", "stadium"),
        ("[/", "/]", "parallelogram", "parallelogram"),
        ("[\\", "\\]", "parallelogram", "parallelogram"),
        ("[", "]", "rect", "rect"),
        ("(", ")", "round", "round"),
        ("{", "}", "diamond", "diamond"),
    ]
    for opener, closer, _name, candidate_shape in patterns:
        if rest.startswith(opener):
            end = rest.find(closer, len(opener))
            if end != -1:
                label = rest[len(opener) : end]
                shape = candidate_shape
            break

    return MermaidNode(node_id=node_id, label=_clean_label(label), shape=shape)


def _clean_label(value: str) -> str:
    text = value.strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in {'"', "'"}:
        text = text[1:-1]
    return re.sub(r"\s+", " ", text).strip() or "node"


def _upsert_node(diagram: MermaidDiagram, node: MermaidNode) -> None:
    existing = diagram.nodes.get(node.node_id)
    if existing:
        if node.label != node.node_id:
            existing.label = node.label
        if node.shape != "rect":
            existing.shape = node.shape
        return
    node.order = len(diagram.nodes)
    diagram.nodes[node.node_id] = node


def _diagram_to_svg(diagram: MermaidDiagram, *, marker_id: str) -> str:
    for node in diagram.nodes.values():
        _measure_node(node)
    routes = _Layout(diagram, _assign_ranks(diagram)).run()
    # Fit the view box to what is drawn: nodes, edges and their labels.
    xs: list[float] = []
    ys: list[float] = []
    for node in diagram.nodes.values():
        xs += [node.x, node.x + node.width]
        ys += [node.y, node.y + node.height]
    for route in routes:
        xs += [x for x, _ in route.points]
        ys += [y for _, y in route.points]
        if route.label_box is not None:
            x, y, w, h = route.label_box
            xs += [x, x + w]
            ys += [y, y + h]
    dx, dy = PADDING - min(xs), PADDING - min(ys)
    for node in diagram.nodes.values():
        node.x += dx
        node.y += dy
    for route in routes:
        route.shift(dx, dy)
    width = max(xs) + dx + PADDING
    height = max(ys) + dy + PADDING
    node_svg = "\n".join(
        _node_svg(node) for node in sorted(diagram.nodes.values(), key=lambda item: item.order)
    )
    edge_svg = "\n".join(route.svg(marker_id) for route in routes)
    safe_title = html.escape("Mermaid flowchart")
    return f'''<svg class="md2pdf-mermaid-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.0f} {height:.0f}" role="img" aria-label="{safe_title}">
  <defs>
    <marker id="{html.escape(marker_id)}" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto" markerUnits="userSpaceOnUse">
      <path d="M0.5,1 L9.5,5 L0.5,9 L2.6,5 z" class="md2pdf-mermaid-arrow-head" />
    </marker>
  </defs>
  <g class="md2pdf-mermaid-edges">{edge_svg}</g>
  <g class="md2pdf-mermaid-nodes">{node_svg}</g>
</svg>'''


@dataclass(slots=True)
class _Slot:
    """A node, or the point where a long edge crosses a layer, in one layer of the drawing."""

    key: str
    rank: int
    across: float
    node: MermaidNode | None = None
    center: float = 0.0


@dataclass(slots=True)
class _Route:
    edge: MermaidEdge
    points: list[tuple[float, float]]
    label_at: tuple[float, float] | None = None
    label_box: tuple[float, float, float, float] | None = None

    def shift(self, dx: float, dy: float) -> None:
        self.points = [(x + dx, y + dy) for x, y in self.points]
        if self.label_at is not None:
            self.label_at = (self.label_at[0] + dx, self.label_at[1] + dy)
        if self.label_box is not None:
            x, y, w, h = self.label_box
            self.label_box = (x + dx, y + dy, w, h)

    def svg(self, marker_id: str) -> str:
        edge = self.edge
        classes = f"md2pdf-mermaid-edge md2pdf-mermaid-edge-{edge.kind}"
        marker = f' marker-end="url(#{html.escape(marker_id)})"' if edge.kind != "line" else ""
        label = ""
        if edge.label and self.label_at is not None and self.label_box is not None:
            x, y, w, h = self.label_box
            cx, cy = self.label_at
            direction = _text_direction(edge.label)
            label = (
                '<g class="md2pdf-mermaid-edge-label-group">'
                f'<rect class="md2pdf-mermaid-edge-label-bg" x="{x:.1f}" y="{y:.1f}" '
                f'width="{w:.1f}" height="{h:.1f}" rx="{h / 2:.1f}" />'
                f'<text class="md2pdf-mermaid-edge-label" x="{cx:.1f}" y="{cy:.1f}" '
                f'text-anchor="middle" direction="{direction}" unicode-bidi="plaintext">'
                f'<tspan x="{cx:.1f}" dy="0.35em">{html.escape(edge.label)}</tspan></text>'
                "</g>"
            )
        return f'<g class="{classes}"><path d="{_rounded_path(self.points)}"{marker} />{label}</g>'


def _rounded_path(points: list[tuple[float, float]]) -> str:
    """An orthogonal polyline with its bends rounded."""
    path = [f"M {points[0][0]:.1f} {points[0][1]:.1f}"]
    for before, corner, after in zip(points, points[1:], points[2:], strict=False):
        into = math.dist(before, corner)
        out = math.dist(corner, after)
        radius = min(CORNER, into / 2, out / 2)
        if radius < 0.5:
            path.append(f"L {corner[0]:.1f} {corner[1]:.1f}")
            continue
        ax = corner[0] + (before[0] - corner[0]) * radius / into
        ay = corner[1] + (before[1] - corner[1]) * radius / into
        bx = corner[0] + (after[0] - corner[0]) * radius / out
        by = corner[1] + (after[1] - corner[1]) * radius / out
        path.append(f"L {ax:.1f} {ay:.1f} Q {corner[0]:.1f} {corner[1]:.1f} {bx:.1f} {by:.1f}")
    path.append(f"L {points[-1][0]:.1f} {points[-1][1]:.1f}")
    return " ".join(path)


def _simplify(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Drop repeated points and the middle of three points on one line."""
    kept: list[tuple[float, float]] = []
    for point in points:
        if kept and math.dist(kept[-1], point) < 0.5:
            continue
        if len(kept) >= 2:
            (ax, ay), (bx, by) = kept[-2], kept[-1]
            if (abs(ax - bx) < 0.5 and abs(bx - point[0]) < 0.5) or (
                abs(ay - by) < 0.5 and abs(by - point[1]) < 0.5
            ):
                kept[-1] = point
                continue
        kept.append(point)
    return kept


class _Layout:
    """A layered drawing of a flowchart with orthogonal, rounded edges.

    Nodes take the layers ``_assign_ranks`` gives them. A forward edge that spans several
    layers gets a bend point in each layer it crosses, so it can run between the nodes there;
    nodes are ordered within their layers to reduce crossings and centred over their
    neighbours, which straightens chains. Edges bend only in the gaps between layers, on
    tracks of their own where they would otherwise overlap. An edge that returns to an
    earlier layer runs in a lane along the drawing's side, so it never retraces another.
    Coordinates are worked out along the flow ("main") and across it ("cross") and turned
    into x and y for the diagram's direction at the end.
    """

    def __init__(self, diagram: MermaidDiagram, ranks: dict[str, int]) -> None:
        self.diagram = diagram
        self.ranks = ranks
        self.horizontal = diagram.direction in {"LR", "RL"}
        self.reverse = diagram.direction in {"BT", "RL"}
        self.node_gap = NODE_GAP_Y if self.horizontal else NODE_GAP_X
        self.layer_gap = LAYER_GAP_X if self.horizontal else LAYER_GAP_Y
        self.slots: dict[str, _Slot] = {}
        self.layers: dict[int, list[_Slot]] = {}
        self.up: dict[str, list[str]] = {}
        self.down: dict[str, list[str]] = {}
        self.chains: list[tuple[MermaidEdge, list[str]]] = []
        self.returning: list[MermaidEdge] = []
        self.level: list[MermaidEdge] = []
        self.loops: list[MermaidEdge] = []

    # Sizes ----------------------------------------------------------------------------
    def across(self, node: MermaidNode) -> float:
        return node.height if self.horizontal else node.width

    def along(self, node: MermaidNode) -> float:
        return node.width if self.horizontal else node.height

    def label_size(self, edge: MermaidEdge) -> tuple[float, float]:
        return _estimate_text_width(edge.label, font_size=11, padding=14), 18.0

    # Structure ------------------------------------------------------------------------
    def build(self) -> None:
        for node in sorted(self.diagram.nodes.values(), key=lambda item: item.order):
            slot = _Slot(node.node_id, self.ranks.get(node.node_id, 0), self.across(node), node)
            self.add(slot)
        for index, edge in enumerate(self.diagram.edges):
            if edge.source not in self.diagram.nodes or edge.target not in self.diagram.nodes:
                continue
            source, target = self.ranks[edge.source], self.ranks[edge.target]
            if edge.source == edge.target:
                self.loops.append(edge)
            elif target > source:
                chain = [edge.source]
                for rank in range(source + 1, target):
                    slot = _Slot(f"\0{index}:{rank}", rank, 0.0)
                    self.add(slot)
                    chain.append(slot.key)
                chain.append(edge.target)
                for a, b in pairwise(chain):
                    self.down[a].append(b)
                    self.up[b].append(a)
                self.chains.append((edge, chain))
            elif target == source:
                self.level.append(edge)
            else:
                self.returning.append(edge)

    def add(self, slot: _Slot) -> None:
        self.slots[slot.key] = slot
        self.layers.setdefault(slot.rank, []).append(slot)
        self.up[slot.key] = []
        self.down[slot.key] = []

    # Order within layers --------------------------------------------------------------
    def crossings(self) -> int:
        index = {slot.key: i for layer in self.layers.values() for i, slot in enumerate(layer)}
        total = 0
        for rank in sorted(self.layers)[:-1]:
            pairs = [
                (index[slot.key], index[below])
                for slot in self.layers[rank]
                for below in self.down[slot.key]
            ]
            total += sum(
                1
                for i, (a1, b1) in enumerate(pairs)
                for a2, b2 in pairs[i + 1 :]
                if (a1 - a2) * (b1 - b2) < 0
            )
        return total

    def order(self) -> None:
        ranks = sorted(self.layers)
        best = (self.crossings(), {rank: list(layer) for rank, layer in self.layers.items()})

        def sweep(sequence: list[int], neighbours: dict[str, list[str]]) -> None:
            index = {slot.key: i for layer in self.layers.values() for i, slot in enumerate(layer)}
            for rank in sequence:
                layer = self.layers[rank]

                def weight(slot: _Slot) -> float:
                    near = neighbours[slot.key]
                    if not near:
                        return float(index[slot.key])
                    return sum(index[key] for key in near) / len(near)

                layer.sort(key=weight)
                for i, slot in enumerate(layer):
                    index[slot.key] = i

        for _ in range(4):
            sweep(ranks[1:], self.up)
            sweep(ranks[-2::-1], self.down)
            count = self.crossings()
            if count < best[0]:
                best = (count, {rank: list(layer) for rank, layer in self.layers.items()})
        self.layers = best[1]

    # Positions across the flow ----------------------------------------------------------
    def separation(self, a: _Slot, b: _Slot) -> float:
        if a.node is not None and b.node is not None:
            gap = self.node_gap
        elif a.node is not None or b.node is not None:
            gap = self.node_gap * 0.5
        else:
            gap = TRACK * 1.5
        return (a.across + b.across) / 2 + gap

    def place(self, layer: list[_Slot], wanted: list[float]) -> None:
        count = len(layer)
        left = list(wanted)
        for i in range(1, count):
            left[i] = max(wanted[i], left[i - 1] + self.separation(layer[i - 1], layer[i]))
        right = list(wanted)
        for i in range(count - 2, -1, -1):
            right[i] = min(wanted[i], right[i + 1] - self.separation(layer[i], layer[i + 1]))
        centers = [(a + b) / 2 for a, b in zip(left, right, strict=True)]
        for i in range(1, count):
            centers[i] = max(centers[i], centers[i - 1] + self.separation(layer[i - 1], layer[i]))
        for slot, center in zip(layer, centers, strict=True):
            slot.center = center

    def position(self) -> None:
        ranks = sorted(self.layers)
        for rank in ranks:
            layer = self.layers[rank]
            cursor = 0.0
            for i, slot in enumerate(layer):
                if i:
                    cursor += self.separation(layer[i - 1], slot)
                slot.center = cursor
            middle = (layer[0].center + layer[-1].center) / 2
            for slot in layer:
                slot.center -= middle

        def mean(keys: list[str], fallback: float) -> float:
            return sum(self.slots[key].center for key in keys) / len(keys) if keys else fallback

        for _ in range(6):
            for rank in ranks[1:]:
                layer = self.layers[rank]
                self.place(layer, [mean(self.up[slot.key], slot.center) for slot in layer])
            for rank in ranks[-2::-1]:
                layer = self.layers[rank]
                self.place(layer, [mean(self.down[slot.key], slot.center) for slot in layer])

    # Gaps and tracks --------------------------------------------------------------------
    def tracks(self) -> dict[tuple[int, int], int]:
        """Track numbers of the bends between layers, and the gaps' track counts."""
        assigned: dict[tuple[int, int], int] = {}
        self.track_count: dict[int, int] = {}
        for rank in sorted(self.layers)[:-1]:
            bends = []
            for number, (_, chain) in enumerate(self.chains):
                for a, b in pairwise(chain):
                    if self.slots[a].rank != rank:
                        continue
                    x1, x2 = self.slots[a].center, self.slots[b].center
                    if abs(x1 - x2) > 0.5:
                        bends.append((min(x1, x2), max(x1, x2), a, number))
            bends.sort()
            lanes: list[list[tuple[float, float, str]]] = []
            for low, high, group, number in bends:
                for track, taken in enumerate(lanes):
                    if all(
                        group == owner or high + TRACK < start or low > end + TRACK
                        for start, end, owner in taken
                    ):
                        taken.append((low, high, group))
                        assigned[(rank, number)] = track
                        break
                else:
                    lanes.append([(low, high, group)])
                    assigned[(rank, number)] = len(lanes) - 1
            self.track_count[rank] = len(lanes)
        return assigned

    def run(self) -> list[_Route]:
        self.build()
        self.order()
        self.position()
        assigned = self.tracks()
        ranks = sorted(self.layers)
        labelled: dict[int, float] = {}
        for edge, chain in self.chains:
            if edge.label:
                rank = self.slots[chain[-2]].rank
                width, height = self.label_size(edge)
                labelled[rank] = max(labelled.get(rank, 0.0), width if self.horizontal else height)
        depth = {
            rank: max((self.along(s.node) for s in self.layers[rank] if s.node), default=0.0)
            for rank in ranks
        }
        start: dict[int, float] = {}
        end: dict[int, float] = {}
        bend_zone: dict[int, float] = {}
        cursor = 0.0
        for rank in ranks:
            start[rank] = cursor
            cursor += depth[rank]
            end[rank] = cursor
            tracks = self.track_count.get(rank, 0)
            zone = self.layer_gap + max(0, tracks - 1) * TRACK
            room = labelled.get(rank, 0.0)
            # The bends sit in the first part of the gap; a label gets the stretch after them.
            bend_zone[rank] = zone / 2 if not room else min(zone / 2, 18 + tracks * TRACK / 2)
            cursor += zone + (room + 12 if room else 0.0)

        def node_box(key: str) -> tuple[float, float, float, float]:
            """Cross start, cross end, main start and main end of a node."""
            slot = self.slots[key]
            node = slot.node
            assert node is not None
            size = self.along(node)
            main = start[slot.rank] + (depth[slot.rank] - size) / 2
            return slot.center - slot.across / 2, slot.center + slot.across / 2, main, main + size

        routes: list[_Route] = []
        for number, (edge, chain) in enumerate(self.chains):
            _, _, _, source_end = node_box(chain[0])
            _, _, target_start, _ = node_box(chain[-1])
            points = [(self.slots[chain[0]].center, source_end)]
            for a, b in pairwise(chain):
                rank = self.slots[a].rank
                x1, x2 = self.slots[a].center, self.slots[b].center
                if abs(x1 - x2) > 0.5:
                    tracks = self.track_count.get(rank, 1)
                    track = assigned[(rank, number)]
                    main = end[rank] + bend_zone[rank] + (track - (tracks - 1) / 2) * TRACK
                    points += [(x1, main), (x2, main)]
            points.append((self.slots[chain[-1]].center, target_start))
            route = _Route(edge, _simplify(points))
            if edge.label:
                (x1, m1), (x2, m2) = route.points[-2], route.points[-1]
                self.label(route, ((x1 + x2) / 2, (m1 + m2) / 2))
            routes.append(route)

        # Edges back to an earlier layer, in lanes beyond the drawing's far side.
        far = max(slot.center + slot.across / 2 for slot in self.slots.values())
        for lane, edge in enumerate(
            sorted(
                self.returning,
                key=lambda item: self.ranks[item.source] - self.ranks[item.target],
            )
        ):
            _, source_far, source_start, source_end = node_box(edge.source)
            _, target_far, target_start, target_end = node_box(edge.target)
            line = far + LANE + lane * (TRACK * 1.5)
            if self.outermost(edge.source) and self.outermost(edge.target):
                # Nothing lies beyond either node: leave and enter by the far sides.
                source_mid = (source_start + source_end) / 2
                target_mid = (target_start + target_end) / 2
                points = [
                    (source_far, source_mid),
                    (line, source_mid),
                    (line, target_mid),
                    (target_far, target_mid),
                ]
            else:
                # Otherwise run out through the gaps, where no node stands in the way.
                source_x = self.slots[edge.source].center
                target_x = self.slots[edge.target].center
                below = source_end + 10 + lane * 4
                above = target_start - 10 - lane * 4
                points = [
                    (source_x, source_end),
                    (source_x, below),
                    (line, below),
                    (line, above),
                    (target_x, above),
                    (target_x, target_start),
                ]
            route = _Route(edge, points)
            if edge.label:
                self.label(route, (line, (points[1][1] + points[-2][1]) / 2))
            routes.append(route)

        # Edges within one layer: straight between neighbours, otherwise under the layer.
        index = {slot.key: i for layer in self.layers.values() for i, slot in enumerate(layer)}
        for below, edge in enumerate(self.level):
            low_source, high_source, source_start, source_end = node_box(edge.source)
            low_target, high_target, target_start, target_end = node_box(edge.target)
            if abs(index[edge.source] - index[edge.target]) == 1:
                forward = index[edge.target] > index[edge.source]
                main = (max(source_start, target_start) + min(source_end, target_end)) / 2
                points = [
                    (high_source if forward else low_source, main),
                    (low_target if forward else high_target, main),
                ]
            else:
                rank = self.ranks[edge.source]
                main = end[rank] + TRACK * (1.5 + below)
                source_x = self.slots[edge.source].center
                target_x = self.slots[edge.target].center
                points = [
                    (source_x, source_end),
                    (source_x, main),
                    (target_x, main),
                    (target_x, target_end),
                ]
            route = _Route(edge, points)
            if edge.label:
                (x1, m1), (x2, m2) = points[len(points) // 2 - 1], points[len(points) // 2]
                self.label(route, ((x1 + x2) / 2, (m1 + m2) / 2))
            routes.append(route)

        for edge in self.loops:
            _, high, main_start, main_end = node_box(edge.source)
            middle = (main_start + main_end) / 2
            reach = high + LANE
            route = _Route(
                edge,
                [(high, middle - 7), (reach, middle - 7), (reach, middle + 7), (high, middle + 7)],
            )
            if edge.label:
                self.label(route, (reach, middle))
            routes.append(route)

        self.finish(start, end, depth, routes)
        return routes

    def outermost(self, key: str) -> bool:
        """No node of its layer lies further out (another edge's line may: it only crosses)."""
        nodes = [slot for slot in self.layers[self.slots[key].rank] if slot.node is not None]
        return nodes[-1].key == key

    def label(self, route: _Route, at: tuple[float, float]) -> None:
        width, height = self.label_size(route.edge)
        across, along = (height, width) if self.horizontal else (width, height)
        route.label_at = at
        route.label_box = (at[0] - across / 2, at[1] - along / 2, across, along)

    def finish(
        self,
        start: dict[int, float],
        end: dict[int, float],
        depth: dict[int, float],
        routes: list[_Route],
    ) -> None:
        """Turn (cross, main) into (x, y) for the diagram's direction."""
        total = max(end.values(), default=0.0)

        def point(cross: float, main: float) -> tuple[float, float]:
            if self.reverse:
                main = total - main
            return (main, cross) if self.horizontal else (cross, main)

        for slot in self.slots.values():
            node = slot.node
            if node is None:
                continue
            size = self.along(node)
            main = start[slot.rank] + (depth[slot.rank] - size) / 2
            if self.reverse:
                main = total - main - size
            if self.horizontal:
                node.x, node.y = main, slot.center - node.height / 2
            else:
                node.x, node.y = slot.center - node.width / 2, main
        for route in routes:
            route.points = [point(cross, main) for cross, main in route.points]
            if route.label_at is not None and route.label_box is not None:
                route.label_at = point(*route.label_at)
                x, y, w, h = route.label_box
                if self.horizontal:
                    route.label_box = (
                        route.label_at[0] - h / 2,
                        route.label_at[1] - w / 2,
                        h,
                        w,
                    )
                else:
                    route.label_box = (route.label_at[0] - w / 2, route.label_at[1] - h / 2, w, h)


def _assign_ranks(diagram: MermaidDiagram) -> dict[str, int]:
    """Layers along the flow: each node one below the deepest node that leads to it.

    A cycle is broken where it closes: a depth-first walk from the diagram's starting nodes,
    in the order they were written, marks each edge back to a node still being walked. Such
    an edge returns to an earlier layer (a "retry" or "revise" loop) and is drawn as one.
    """
    names = [node.node_id for node in sorted(diagram.nodes.values(), key=lambda n: n.order)]
    outgoing: dict[str, list[str]] = {name: [] for name in names}
    incoming = dict.fromkeys(names, 0)
    for edge in diagram.edges:
        if edge.source in outgoing and edge.target in outgoing and edge.source != edge.target:
            outgoing[edge.source].append(edge.target)
            incoming[edge.target] += 1
    walking, done = set(), set()
    returning: set[tuple[str, str]] = set()
    starts = [name for name in names if not incoming[name]] + names
    for start in starts:
        if start in done:
            continue
        stack = [(start, iter(outgoing[start]))]
        walking.add(start)
        while stack:
            name, targets = stack[-1]
            target = next(targets, None)
            if target is None:
                stack.pop()
                walking.discard(name)
                done.add(name)
            elif target in walking:
                returning.add((name, target))
            elif target not in done:
                walking.add(target)
                stack.append((target, iter(outgoing[target])))
    ranks = dict.fromkeys(names, 0)
    forward = {
        name: [target for target in outgoing[name] if (name, target) not in returning]
        for name in names
    }
    waiting = dict.fromkeys(names, 0)
    for targets in forward.values():
        for target in targets:
            waiting[target] += 1
    queue = [name for name in names if not waiting[name]]
    for name in queue:
        for target in forward[name]:
            ranks[target] = max(ranks[target], ranks[name] + 1)
            waiting[target] -= 1
            if not waiting[target]:
                queue.append(target)
    return ranks


def _measure_node(node: MermaidNode) -> None:
    node.lines = _wrap_label(node.label)
    max_chars = max((len(line) for line in node.lines), default=4)
    node.width = min(MAX_NODE_W, max(MIN_NODE_W, max_chars * 7.0 + TEXT_PAD_X * 2))
    node.height = max(40, len(node.lines) * TEXT_LINE_H + TEXT_PAD_Y * 2)
    if node.shape == "circle":
        diameter = max(node.width, node.height, 64)
        node.width = node.height = min(max(diameter, 64), 124)
    if node.shape == "diamond":
        # A diamond's text sits in its middle half: it needs about half as much again.
        node.width = max(node.width * 1.45, 112)
        node.height = max(node.height * 1.5, 66)
    if node.shape in {"database", "hexagon", "subroutine", "stadium"}:
        node.width = max(node.width + 14, 112)
        node.height = max(node.height + (12 if node.shape == "database" else 6), 48)


def _wrap_label(label: str, max_chars: int = 22) -> list[str]:
    words = label.split()
    if not words:
        return [label]
    lines: list[str] = []
    current = ""
    for word in words:
        if len(word) > max_chars:
            if current:
                lines.append(current)
                current = ""
            chunks = [word[i : i + max_chars] for i in range(0, len(word), max_chars)]
            lines.extend(chunks[:-1])
            current = chunks[-1]
            continue
        candidate = f"{current} {word}".strip()
        if len(candidate) <= max_chars:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines[:4]


def _node_svg(node: MermaidNode) -> str:
    x, y, w, h = node.x, node.y, node.width, node.height
    safe_id = html.escape(node.node_id)
    # A cylinder's label sits in its body, under the rim.
    rim = min(10, h * 0.2) if node.shape == "database" else 0.0
    text = _node_text_svg(node, x + w / 2, y + h / 2 + rim / 2)
    if node.shape == "circle":
        shape = f'<ellipse class="md2pdf-mermaid-node-shape" cx="{x + w / 2:.1f}" cy="{y + h / 2:.1f}" rx="{w / 2:.1f}" ry="{h / 2:.1f}" />'
    elif node.shape == "diamond":
        points = f"{x + w / 2:.1f},{y:.1f} {x + w:.1f},{y + h / 2:.1f} {x + w / 2:.1f},{y + h:.1f} {x:.1f},{y + h / 2:.1f}"
        shape = f'<polygon class="md2pdf-mermaid-node-shape" points="{points}" />'
    elif node.shape == "hexagon":
        inset = min(26, w * 0.18)
        points = f"{x + inset:.1f},{y:.1f} {x + w - inset:.1f},{y:.1f} {x + w:.1f},{y + h / 2:.1f} {x + w - inset:.1f},{y + h:.1f} {x + inset:.1f},{y + h:.1f} {x:.1f},{y + h / 2:.1f}"
        shape = f'<polygon class="md2pdf-mermaid-node-shape" points="{points}" />'
    elif node.shape == "parallelogram":
        skew = min(22, w * 0.16)
        points = f"{x + skew:.1f},{y:.1f} {x + w:.1f},{y:.1f} {x + w - skew:.1f},{y + h:.1f} {x:.1f},{y + h:.1f}"
        shape = f'<polygon class="md2pdf-mermaid-node-shape" points="{points}" />'
    elif node.shape == "database":
        curve = rim
        body = f"M{x:.1f},{y + curve:.1f} C{x:.1f},{y:.1f} {x + w:.1f},{y:.1f} {x + w:.1f},{y + curve:.1f} L{x + w:.1f},{y + h - curve:.1f} C{x + w:.1f},{y + h:.1f} {x:.1f},{y + h:.1f} {x:.1f},{y + h - curve:.1f} Z"
        top = f"M{x:.1f},{y + curve:.1f} C{x:.1f},{y + curve * 2:.1f} {x + w:.1f},{y + curve * 2:.1f} {x + w:.1f},{y + curve:.1f}"
        shape = f'<path class="md2pdf-mermaid-node-shape" d="{body}" /><path class="md2pdf-mermaid-node-shape md2pdf-mermaid-node-detail" d="{top}" />'
    else:
        rx = (
            h / 2
            if node.shape == "stadium"
            else (14 if node.shape in {"round", "subroutine"} else 6)
        )
        shape = f'<rect class="md2pdf-mermaid-node-shape" x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" rx="{rx:.1f}" />'
        if node.shape == "subroutine":
            pad = min(14, w * 0.12)
            shape += f'<path class="md2pdf-mermaid-node-shape md2pdf-mermaid-node-detail" d="M{x + pad:.1f},{y:.1f} V{y + h:.1f} M{x + w - pad:.1f},{y:.1f} V{y + h:.1f}" />'
    return f'<g class="md2pdf-mermaid-node md2pdf-mermaid-node-{html.escape(node.shape)}" data-node-id="{safe_id}">{shape}{text}</g>'


def _node_text_svg(node: MermaidNode, center_x: float, center_y: float) -> str:
    count = len(node.lines)
    # The label's lines are centred on the shape: each line sits on its middle baseline.
    start_y = center_y - ((count - 1) * TEXT_LINE_H) / 2
    direction = _text_direction(node.label)
    tspans = []
    for index, line in enumerate(node.lines):
        dy = 0 if index == 0 else TEXT_LINE_H
        tspans.append(f'<tspan x="{center_x:.1f}" dy="{dy:.1f}">{html.escape(line)}</tspan>')
    return (
        f'<text class="md2pdf-mermaid-node-label" x="{center_x:.1f}" y="{start_y:.1f}" '
        f'text-anchor="middle" direction="{direction}" unicode-bidi="plaintext">{"".join(tspans)}</text>'
    )


def _text_direction(text: str) -> str:
    return "rtl" if ARABIC_RE.search(text or "") else "ltr"


def _estimate_text_width(value: str, *, font_size: float, padding: float) -> float:
    """Estimate an SVG text label background width without a browser.

    The offline Mermaid renderer does not shape text while it is
    building SVG. A deterministic estimate is sufficient for compact edge-label
    chips and avoids the older stroked-text halo, which looked good visually but
    produced duplicated glyph extraction in some PDF viewers.
    """
    width = 0.0
    for char in value:
        if char.isspace():
            width += font_size * 0.34
        elif ord(char) > 0x2FF:
            width += font_size * 0.72
        elif char in "ilI.,'`|!":
            width += font_size * 0.32
        elif char in "mwMW@#%&":
            width += font_size * 0.82
        else:
            width += font_size * 0.58
    return max(28.0, width + padding)
