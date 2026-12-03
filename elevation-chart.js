// Elevation chart: a small hand-drawn SVG area chart (no chart library), with a
// hover readout. profile = [[distance_mi, altitude_ft], ...].
(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const H = 150;
  const PAD = { top: 10, right: 8, bottom: 20, left: 44 };

  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  }

  function render(container, profile) {
    container.replaceChildren();
    if (!profile || profile.length < 2) return;
    // Draw at the container's real width so labels stay a normal size at any width.
    const W = Math.max(280, Math.round(container.getBoundingClientRect().width) || 600);
    const maxD = profile[profile.length - 1][0] || 1;
    const alts = profile.map((p) => p[1]);
    let minA = Math.min(...alts);
    let maxA = Math.max(...alts);
    if (maxA - minA < 20) {
      // Flat runs: keep a sensible vertical range instead of exaggerating noise.
      const mid = (maxA + minA) / 2;
      minA = mid - 10;
      maxA = mid + 10;
    }
    const x = (d) => PAD.left + (d / maxD) * (W - PAD.left - PAD.right);
    const y = (a) => PAD.top + (1 - (a - minA) / (maxA - minA)) * (H - PAD.top - PAD.bottom);
    const baseline = H - PAD.bottom;

    const line = profile.map(([d, a], i) => `${i ? "L" : "M"}${x(d).toFixed(1)},${y(a).toFixed(1)}`).join("");
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Elevation profile" });
    svg.append(
      svgEl("path", { class: "rogger-elev-area", d: `${line}L${x(maxD)},${baseline}L${x(0)},${baseline}Z` }),
      svgEl("path", { class: "rogger-elev-line", d: line })
    );
    // Axis labels: max/min elevation, start/end distance.
    const label = (text, attrs) => {
      const t = svgEl("text", { class: "rogger-elev-label", ...attrs });
      t.textContent = text;
      svg.append(t);
    };
    label(`${Math.round(maxA)} ft`, { x: PAD.left - 6, y: PAD.top + 4, "text-anchor": "end" });
    label(`${Math.round(minA)} ft`, { x: PAD.left - 6, y: baseline, "text-anchor": "end" });
    label("0 mi", { x: PAD.left, y: H - 4, "text-anchor": "start" });
    label(`${maxD.toFixed(2)} mi`, { x: W - PAD.right, y: H - 4, "text-anchor": "end" });

    const cursor = svgEl("line", { class: "rogger-elev-cursor", y1: PAD.top, y2: baseline, visibility: "hidden" });
    const dot = svgEl("circle", { class: "rogger-elev-dot", r: 3.5, visibility: "hidden" });
    svg.append(cursor, dot);
    const readout = document.createElement("div");
    readout.className = "rogger-elev-readout";
    readout.textContent = " ";

    svg.addEventListener("mousemove", (e) => {
      const rect = svg.getBoundingClientRect();
      const vx = ((e.clientX - rect.left) / rect.width) * W; // to viewBox units
      const d = Math.max(0, Math.min(maxD, ((vx - PAD.left) / (W - PAD.left - PAD.right)) * maxD));
      let nearest = profile[0];
      for (const p of profile) if (Math.abs(p[0] - d) < Math.abs(nearest[0] - d)) nearest = p;
      const px = x(nearest[0]);
      cursor.setAttribute("x1", px);
      cursor.setAttribute("x2", px);
      dot.setAttribute("cx", px);
      dot.setAttribute("cy", y(nearest[1]));
      cursor.setAttribute("visibility", "visible");
      dot.setAttribute("visibility", "visible");
      readout.textContent = `${nearest[0].toFixed(2)} mi · ${nearest[1]} ft`;
    });
    svg.addEventListener("mouseleave", () => {
      cursor.setAttribute("visibility", "hidden");
      dot.setAttribute("visibility", "hidden");
      readout.textContent = " ";
    });
    container.append(svg, readout);
  }

  window.RoggerElevation = { render };
})();
