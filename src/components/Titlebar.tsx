// The desktop shell drags the window from this strip and reports double-click
// zooms there. It holds no interactive controls: the repositories button and
// the repo selector moved into the toolbar row (aligned with the module nav,
// 2026-11-28), so the strip is a pure drag surface and the chrome-rect
// reporting loop is gone entirely.
export default function Titlebar() {
  return <div className="titlebar" />;
}
