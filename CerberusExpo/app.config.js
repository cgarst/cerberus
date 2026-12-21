/**
 * app.json, adjusted when scripts/scriptable/build.mjs exports the web UI as one
 * file: a single page with every route in its one bundle.
 */
module.exports = ({ config }) => {
  if (!process.env.CERBERUS_SHELL_BUILD) return config;
  return {
    ...config,
    web: { ...config.web, output: 'single' },
    plugins: config.plugins.map((plugin) =>
      plugin === 'expo-router' ? ['expo-router', { asyncRoutes: { web: false } }] : plugin
    ),
  };
};
