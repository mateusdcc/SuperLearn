(() => {
  if (window.parent === window) return;
  window.addEventListener("wheel", (event) => {
    if (event.ctrlKey || event.metaKey) return;
    const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
    if (!delta || Math.abs(delta) < Math.abs(event.deltaY)) return;
    for (let element = event.target; element instanceof Element; element = element.parentElement) {
      const maximum = element.scrollWidth - element.clientWidth;
      if (maximum <= 1) continue;
      const { direction, overflowX } = getComputedStyle(element);
      if (element !== document.scrollingElement && !/auto|scroll|overlay/.test(overflowX)) continue;
      const min = direction === "rtl" ? -maximum : 0;
      const max = direction === "rtl" ? 0 : maximum;
      if (delta > 0 ? element.scrollLeft < max - 1 : element.scrollLeft > min + 1) return;
    }
    window.parent.postMessage({ type: "superlearn:frame-scroll-edge", direction: Math.sign(delta) }, "*");
  }, { passive: true });
})();
