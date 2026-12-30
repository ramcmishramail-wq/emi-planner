import { useEffect, useState } from 'react';

type Tools<T> = readonly [home: T, ...others: T[]];

function toolInAddress<T extends string>(tools: Tools<T>): T {
  const asked = new URLSearchParams(window.location.search).get('tool');
  return tools.find((tool) => tool === asked) ?? tools[0];
}

/**
 * The tool on screen. The page's address says which one it is, so every tool can be linked to, and
 * the browser's back button returns to the last one.
 */
export function useTool<T extends string>(tools: Tools<T>) {
  const [tool, setTool] = useState(() => toolInAddress(tools));

  useEffect(() => {
    const follow = (): void => setTool(toolInAddress(tools));
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, [tools]);

  /** Where a tool is. A shared plan that is in the address stays in it. */
  const addressOf = (next: T): string => {
    const address = new URL(window.location.href);
    if (next === tools[0]) address.searchParams.delete('tool');
    else address.searchParams.set('tool', next);
    return address.href;
  };
  const show = (next: T): void => {
    if (next === tool) return;
    window.history.pushState(null, '', addressOf(next));
    setTool(next);
  };
  return { tool, show, addressOf };
}
