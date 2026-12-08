import base from './vite.config';

// The same dev server on another port, without hot reload: a review tab keeps the build it has while other
// sessions save files (every save otherwise reloads the page and rebuilds the city). Reload by hand to pick up edits.
export default { ...base, server: { ...base.server, port: 5191, hmr: false } };
