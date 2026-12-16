// typescript-eslint cannot load TypeScript 7 (the native compiler ships no
// classic JS API), so its parser packages get their own TypeScript 6 copy
// instead of the project's `typescript` peer. The project itself still
// type-checks with TypeScript 7.
const ESLINT_TYPESCRIPT = '6.0.3';

module.exports = {
  hooks: {
    readPackage(pkg) {
      if (pkg.name === 'typescript-eslint' || pkg.name.startsWith('@typescript-eslint/')) {
        if (pkg.peerDependencies?.typescript) {
          delete pkg.peerDependencies.typescript;
          pkg.dependencies = { ...pkg.dependencies, typescript: ESLINT_TYPESCRIPT };
        }
      }
      return pkg;
    },
  },
};
