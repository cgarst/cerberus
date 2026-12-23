/**
 * app.json, adjusted when scripts/scriptable/build.mjs exports the web UI as one
 * file: a single page with every route in its one bundle.
 */
module.exports = ({ config }) => {
  if (!process.env.CERBERUS_SHELL_BUILD) return config;
  return {
    ...config,
    // The app compares this with the PC service's version. A bare 1.0.0 would rank
    // above every alpha, and a local build (no release version) flags nothing.
    version: process.env.CERBERUS_VERSION || '0.0.0',
    web: { ...config.web, output: 'single' },
    plugins: config.plugins.map((plugin) =>
      plugin === 'expo-router' ? ['expo-router', { asyncRoutes: { web: false } }] : plugin
    ),
  };
};
