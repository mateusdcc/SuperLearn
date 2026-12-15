export function canScrollHorizontally(target: Element, boundary: Element | null, delta: number) {
  for (let element: Element | null = target; element; element = element.parentElement) {
    const maximum = element.scrollWidth - element.clientWidth;
    if (maximum > 1) {
      const style: CSSStyleDeclaration | undefined = element.ownerDocument.defaultView?.getComputedStyle(element);
      if (element === element.ownerDocument.scrollingElement || /auto|scroll|overlay/.test(style?.overflowX ?? "")) {
        const rtl = style?.direction === "rtl";
        const min = rtl ? -maximum : 0;
        const max = rtl ? 0 : maximum;
        if (delta > 0 ? element.scrollLeft < max - 1 : element.scrollLeft > min + 1) return true;
      }
    }
    if (element === boundary) break;
  }
  return false;
}

export function getHorizontalWheelDelta(event: WheelEvent) {
  if (event.ctrlKey || event.metaKey) return 0;
  const horizontal = event.deltaX || (event.shiftKey ? event.deltaY : 0);
  return Math.abs(horizontal) >= Math.abs(event.deltaY) ? horizontal : 0;
}
