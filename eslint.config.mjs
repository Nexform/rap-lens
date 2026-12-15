import js from "@eslint/js";
import tseslint from "typescript-eslint";

// ARCHITECTURE.md section 7: core and server never touch an IDE, the disk or the network.
const noHostAccess = {
  "no-restricted-imports": [
    "error",
    {
      patterns: [
        {
          group: [
            "vscode",
            "vscode-languageclient*",
            "fs",
            "fs/*",
            "net",
            "http",
            "https",
            "dns",
            "child_process",
            "node:*",
          ],
          message: "This package must stay free of IDE, disk and network access.",
        },
      ],
    },
  ],
};

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "clients/eclipse/**"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // Numbers read well in messages, and `() => list.push(x)` is the short form the code uses throughout.
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true }],
      // A switch without `default` must name every case, so a new kind cannot be forgotten.
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true },
      ],
    },
  },
  // Scripts and this file are plain JavaScript without a TypeScript project.
  { files: ["**/*.mjs"], ...tseslint.configs.disableTypeChecked },
  { files: ["packages/core/src/**", "packages/server/src/**"], rules: noHostAccess },
  {
    files: ["scripts/**"],
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        Buffer: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
      },
    },
  },
);
