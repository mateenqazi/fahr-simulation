import { RECIPES, type SurfaceName } from './recipes';

/** Calculates one surface after the other, away from the page. */
const page = self as unknown as { onmessage: (e: MessageEvent<SurfaceName>) => void; postMessage(answer: unknown, transfer: Transferable[]): void };
page.onmessage = ({ data: name }) => {
  const pixels = RECIPES[name]();
  page.postMessage({ name, pixels }, [pixels.color.buffer, pixels.shape.buffer]);
};
