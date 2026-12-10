// What the page's modules read from the browser as they load, for running them under node (imported first).
(globalThis as any).location ??= { search: '?v=next', href: 'http://localhost/' };
