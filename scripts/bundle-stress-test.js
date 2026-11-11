const path = require('path');
const webpack = require('webpack');

const config = {
  mode: 'production',
  entry: path.resolve(__dirname, '../dist-stress-test/tests/remotion/stress/stress-test-harness.js'),
  output: {
    path: path.resolve(__dirname, '../dist-stress-test'),
    filename: 'bundle.js',
  },
  target: 'web',
  resolve: {
    extensions: ['.js', '.mjs'],
    fallback: {
      path: false,
      fs: false,
      crypto: false,
    },
  },
  plugins: [
    new webpack.DefinePlugin({
      'process.env.NODE_ENV': JSON.stringify('production'),
    }),
  ],
};

console.log('Bundling Stress Test Harness via Webpack...');
webpack(config, (err, stats) => {
  if (err) {
    console.error('Fatal Webpack Error:', err);
    process.exit(1);
  }
  if (stats.hasErrors()) {
    console.error('Webpack Compilation Errors:\n', stats.toString('errors-only'));
    process.exit(1);
  }
  console.log('✅ Webpack successfully built dist-stress-test/bundle.js');
});

